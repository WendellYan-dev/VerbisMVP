import asyncio
import math
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import ConsultaDB
from app.schemas import (
    AnamneseEstruturada,
    AprovacaoMedicaRequest,
    ConsultaProcessadaResponse,
    ConsultaResumoItem,
    ConsultasPaginadasResponse,
    DocumentoPaciente,
    DocumentoPacientePublicoResponse,
    ItemSugeridoAutocomplete,
    PerguntaSugerida,
    ProcessarSimulacaoRequest,
    ReavaliarLacunasRequest,
    SimulacaoResumo,
    SugestaoBloqueada,
    SugestaoClinica,
    TranscricaoDiarizada,
    TranscricaoTempoRealResponse,
    normalizar_cpf,
    validar_e_normalizar_cpf,
)
from app.services.orquestrador_service import (
    CasoSimuladoNaoEncontradoError,
    ResultadoPipelineClinico,
    complementar_consulta_audio,
    listar_simulacoes,
    processar_consulta_audio,
    processar_consulta_simulacao,
    reavaliar_consulta_com_respostas,
)
from app.services.rag_service import sugerir_itens_autocomplete
from app.services.transcricao_service import transcrever_audio

router = APIRouter(prefix="/api/consultas", tags=["Consultas"])
rag_router = APIRouter(prefix="/api/rag", tags=["RAG"])


def _garantir_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _combinar_itens_unicos(itens_primarios: list[str], itens_manuais: list[str]) -> list[str]:
    combinados: list[str] = []
    vistos: set[str] = set()
    for item in [*itens_primarios, *itens_manuais]:
        limpo = (item or "").strip()
        if not limpo:
            continue
        chave = limpo.lower()
        if chave not in vistos:
            vistos.add(chave)
            combinados.append(limpo)
    return combinados


def _consulta_db_para_resumo(consulta: ConsultaDB) -> ConsultaResumoItem:
    anamnese_dict = (
        consulta.anamnese_json if isinstance(consulta.anamnese_json, dict) else {}
    )
    queixa = str(anamnese_dict.get("queixa_principal") or "").strip()
    return ConsultaResumoItem(
        uuid=consulta.uuid,
        paciente_nome=consulta.paciente_nome,
        paciente_cpf=consulta.paciente_cpf,
        status=consulta.status,
        queixa_principal=queixa,
        criado_em=_garantir_utc(consulta.criado_em),
        acessibilidade_libras=bool(consulta.acessibilidade_libras),
    )


def _consulta_db_para_response(consulta: ConsultaDB) -> ConsultaProcessadaResponse:
    return ConsultaProcessadaResponse(
        uuid=consulta.uuid,
        status=consulta.status,
        paciente_nome=consulta.paciente_nome,
        paciente_cpf=consulta.paciente_cpf,
        paciente_whatsapp=consulta.paciente_whatsapp,
        consentimento_lgpd=consulta.consentimento_lgpd,
        acessibilidade_libras=bool(consulta.acessibilidade_libras),
        criado_em=_garantir_utc(consulta.criado_em),
        expira_em=_garantir_utc(consulta.expira_em),
        transcricao=TranscricaoDiarizada.model_validate(consulta.transcricao_json),
        anamnese=AnamneseEstruturada.model_validate(consulta.anamnese_json),
        perguntas_sugeridas=[
            PerguntaSugerida.model_validate(item)
            for item in consulta.perguntas_sugeridas_json
        ],
        sugestoes_aprovadas=[
            SugestaoClinica.model_validate(item)
            for item in consulta.sugestoes_aprovadas_json
        ],
        sugestoes_bloqueadas=[
            SugestaoBloqueada.model_validate(item)
            for item in consulta.sugestoes_bloqueadas_json
        ],
        documento_paciente=DocumentoPaciente.model_validate(
            consulta.documento_paciente_json
        ),
    )


def _persistir_consulta(
    db: Session,
    paciente_nome: str,
    paciente_whatsapp: str,
    consentimento_lgpd: bool,
    resultado: ResultadoPipelineClinico,
    paciente_cpf: str | None = None,
    acessibilidade_libras: bool = False,
) -> ConsultaDB:
    agora = datetime.now(timezone.utc)
    expira_em = agora + timedelta(days=7)

    consulta = ConsultaDB(
        uuid=str(uuid4()),
        status="AGUARDANDO_REVISAO",
        paciente_nome=paciente_nome.strip(),
        paciente_cpf=paciente_cpf,
        paciente_whatsapp=paciente_whatsapp.strip(),
        consentimento_lgpd=consentimento_lgpd,
        acessibilidade_libras=bool(acessibilidade_libras),
        criado_em=agora,
        expira_em=expira_em,
        transcricao_json=resultado.transcricao.model_dump(),
        anamnese_json=resultado.anamnese.model_dump(),
        perguntas_sugeridas_json=[
            item.model_dump() for item in resultado.perguntas_sugeridas
        ],
        sugestoes_aprovadas_json=[
            item.model_copy(update={"aceito": False}).model_dump()
            for item in resultado.sugestoes_aprovadas
        ],
        sugestoes_bloqueadas_json=[
            item.model_dump() for item in resultado.sugestoes_bloqueadas
        ],
        documento_paciente_json=resultado.documento_paciente.model_dump(),
    )

    db.add(consulta)
    db.commit()
    db.refresh(consulta)
    return consulta


@router.get("", response_model=ConsultasPaginadasResponse)
def listar_consultas(
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=10, ge=1, le=100),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> ConsultasPaginadasResponse:
    query = db.query(ConsultaDB)

    if q is not None and q.strip():
        termo = q.strip()
        digitos = normalizar_cpf(termo)
        tem_letras = any(ch.isalpha() for ch in termo)
        if digitos and not tem_letras:
            query = query.filter(
                or_(
                    ConsultaDB.paciente_nome.ilike(f"%{termo}%"),
                    ConsultaDB.paciente_cpf.like(f"%{digitos}%"),
                )
            )
        else:
            query = query.filter(ConsultaDB.paciente_nome.ilike(f"%{termo}%"))

    total = query.count()
    total_pages = math.ceil(total / per_page) if total > 0 else 0
    offset = (page - 1) * per_page

    consultas = (
        query.order_by(ConsultaDB.criado_em.desc(), ConsultaDB.id.desc())
        .offset(offset)
        .limit(per_page)
        .all()
    )

    return ConsultasPaginadasResponse(
        items=[_consulta_db_para_resumo(c) for c in consultas],
        total=total,
        page=page,
        per_page=per_page,
        total_pages=total_pages,
    )


@router.get("/buscar", response_model=list[ConsultaResumoItem])
def buscar_consultas_paciente(
    cpf: str | None = Query(default=None),
    nome: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[ConsultaResumoItem]:
    cpf_limpo = normalizar_cpf(cpf) if cpf is not None else None
    nome_limpo = nome.strip() if nome is not None and nome.strip() else None

    if not cpf_limpo and not nome_limpo:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Informe 'cpf' ou 'nome' para buscar consultas do paciente.",
        )

    query = db.query(ConsultaDB)
    if cpf_limpo:
        if len(cpf_limpo) == 11:
            query = query.filter(ConsultaDB.paciente_cpf == cpf_limpo)
        else:
            query = query.filter(ConsultaDB.paciente_cpf.like(f"%{cpf_limpo}%"))

    if nome_limpo:
        query = query.filter(ConsultaDB.paciente_nome.ilike(f"%{nome_limpo}%"))

    consultas = (
        query.order_by(ConsultaDB.criado_em.desc(), ConsultaDB.id.desc()).all()
    )
    return [_consulta_db_para_resumo(c) for c in consultas]


@router.get("/simulacoes", response_model=list[SimulacaoResumo])
def obter_simulacoes() -> list[SimulacaoResumo]:
    return listar_simulacoes()


@router.post(
    "/transcrever-tempo-real",
    response_model=TranscricaoTempoRealResponse,
)
async def transcrever_tempo_real(
    audio: UploadFile = File(...),
) -> TranscricaoTempoRealResponse:
    # Rota estática declarada antes das rotas dinâmicas /{consulta_uuid}.
    # Transcrição leve para legendas ao vivo (sem diarização nem agentes).
    audio_bytes = await audio.read()
    if not audio_bytes:
        return TranscricaoTempoRealResponse(texto="")

    filename = audio.filename or "trecho-ao-vivo.webm"
    try:
        texto = await asyncio.to_thread(transcrever_audio, audio_bytes, filename)
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except Exception as exc:  # noqa: BLE001 - falha do provedor STT
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Falha ao transcrever o trecho de áudio ao vivo.",
        ) from exc

    return TranscricaoTempoRealResponse(texto=(texto or "").strip())


@router.post(
    "/processar-audio",
    response_model=ConsultaProcessadaResponse,
    status_code=status.HTTP_201_CREATED,
)
async def processar_audio(
    paciente_nome: str = Form(...),
    paciente_whatsapp: str = Form(...),
    consentimento_lgpd: bool = Form(...),
    paciente_cpf: str | None = Form(default=None),
    acessibilidade_libras: bool = Form(False),
    transcricao_libras_paciente: Optional[str] = Form(None),
    audio: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> ConsultaProcessadaResponse:
    if not consentimento_lgpd:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Consentimento LGPD do paciente é obrigatório para processar a consulta.",
        )

    if not paciente_nome.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nome do paciente é obrigatório.",
        )

    try:
        cpf_normalizado = validar_e_normalizar_cpf(paciente_cpf)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    audio_bytes = await audio.read()
    if not audio_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Arquivo de áudio vazio.",
        )

    filename = audio.filename or "consulta.webm"
    try:
        resultado = await processar_consulta_audio(
            audio_bytes=audio_bytes,
            filename=filename,
            transcricao_libras_paciente=transcricao_libras_paciente,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    consulta = _persistir_consulta(
        db=db,
        paciente_nome=paciente_nome,
        paciente_cpf=cpf_normalizado,
        paciente_whatsapp=paciente_whatsapp,
        consentimento_lgpd=consentimento_lgpd,
        resultado=resultado,
        acessibilidade_libras=acessibilidade_libras,
    )
    return _consulta_db_para_response(consulta)


@router.post(
    "/processar-simulacao",
    response_model=ConsultaProcessadaResponse,
    status_code=status.HTTP_201_CREATED,
)
async def processar_simulacao(
    payload: ProcessarSimulacaoRequest,
    db: Session = Depends(get_db),
) -> ConsultaProcessadaResponse:
    if not payload.consentimento_lgpd:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Consentimento LGPD do paciente é obrigatório para processar a consulta.",
        )

    if not payload.paciente_nome.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nome do paciente é obrigatório.",
        )

    try:
        resultado = await processar_consulta_simulacao(caso_id=payload.caso_id)
    except CasoSimuladoNaoEncontradoError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc

    consulta = _persistir_consulta(
        db=db,
        paciente_nome=payload.paciente_nome,
        paciente_cpf=payload.paciente_cpf,
        paciente_whatsapp=payload.paciente_whatsapp,
        consentimento_lgpd=payload.consentimento_lgpd,
        resultado=resultado,
        acessibilidade_libras=payload.acessibilidade_libras,
    )
    return _consulta_db_para_response(consulta)


@router.post(
    "/{consulta_uuid}/complementar-audio",
    response_model=ConsultaProcessadaResponse,
)
async def complementar_audio(
    consulta_uuid: str,
    audio: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> ConsultaProcessadaResponse:
    consulta = (
        db.query(ConsultaDB).filter(ConsultaDB.uuid == consulta_uuid).first()
    )
    if consulta is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Consulta não encontrada.",
        )

    audio_bytes = await audio.read()
    if not audio_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Arquivo de áudio complementar vazio.",
        )

    transcricao_anterior = TranscricaoDiarizada.model_validate(
        consulta.transcricao_json
    )
    filename = audio.filename or "complemento.webm"
    try:
        resultado = await complementar_consulta_audio(
            transcricao_anterior=transcricao_anterior,
            audio_bytes=audio_bytes,
            filename=filename,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    consulta.transcricao_json = resultado.transcricao.model_dump()
    consulta.anamnese_json = resultado.anamnese.model_dump()
    consulta.perguntas_sugeridas_json = [
        item.model_dump() for item in resultado.perguntas_sugeridas
    ]
    consulta.sugestoes_aprovadas_json = [
        item.model_copy(update={"aceito": False}).model_dump()
        for item in resultado.sugestoes_aprovadas
    ]
    consulta.sugestoes_bloqueadas_json = [
        item.model_dump() for item in resultado.sugestoes_bloqueadas
    ]
    consulta.documento_paciente_json = resultado.documento_paciente.model_dump()
    consulta.status = "AGUARDANDO_REVISAO"

    db.commit()
    db.refresh(consulta)
    return _consulta_db_para_response(consulta)


@router.patch(
    "/{consulta_uuid}/rascunho",
    response_model=ConsultaProcessadaResponse,
)
def salvar_rascunho_consulta(
    consulta_uuid: str,
    payload: AprovacaoMedicaRequest,
    db: Session = Depends(get_db),
) -> ConsultaProcessadaResponse:
    consulta = (
        db.query(ConsultaDB).filter(ConsultaDB.uuid == consulta_uuid).first()
    )
    if consulta is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Consulta não encontrada.",
        )

    consulta.anamnese_json = payload.anamnese.model_dump()
    consulta.sugestoes_aprovadas_json = [
        item.model_dump() for item in payload.sugestoes_aprovadas
    ]
    consulta.documento_paciente_json = payload.documento_paciente.model_dump()
    consulta.status = "AGUARDANDO_REVISAO"

    db.commit()
    db.refresh(consulta)
    return _consulta_db_para_response(consulta)


@router.get(
    "/{consulta_uuid}/documento-paciente",
    response_model=DocumentoPacientePublicoResponse,
)
def obter_documento_paciente(
    consulta_uuid: str,
    db: Session = Depends(get_db),
) -> DocumentoPacientePublicoResponse:
    consulta = (
        db.query(ConsultaDB).filter(ConsultaDB.uuid == consulta_uuid).first()
    )
    if consulta is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Consulta não encontrada.",
        )

    if consulta.status != "APROVADA":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Documento ainda não aprovado pelo médico responsável.",
        )

    agora = datetime.now(timezone.utc)
    expira_em = _garantir_utc(consulta.expira_em)
    if expira_em is not None and expira_em < agora:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="Este documento clínico expirou após o prazo de 7 dias.",
        )

    criado_em = _garantir_utc(consulta.criado_em) or agora
    expira_em_final = expira_em or (criado_em + timedelta(days=7))

    return DocumentoPacientePublicoResponse(
        uuid=consulta.uuid,
        status="APROVADA",
        paciente_nome=consulta.paciente_nome,
        paciente_cpf=consulta.paciente_cpf,
        acessibilidade_libras=bool(consulta.acessibilidade_libras),
        criado_em=criado_em,
        expira_em=expira_em_final,
        anamnese=(
            AnamneseEstruturada.model_validate(consulta.anamnese_json)
            if isinstance(consulta.anamnese_json, dict)
            else None
        ),
        documento_paciente=DocumentoPaciente.model_validate(
            consulta.documento_paciente_json
        ),
    )


@router.get("/{consulta_uuid}", response_model=ConsultaProcessadaResponse)
def obter_consulta(
    consulta_uuid: str,
    db: Session = Depends(get_db),
) -> ConsultaProcessadaResponse:
    consulta = (
        db.query(ConsultaDB).filter(ConsultaDB.uuid == consulta_uuid).first()
    )
    if consulta is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Consulta não encontrada.",
        )
    return _consulta_db_para_response(consulta)


@router.put(
    "/{consulta_uuid}/aprovar",
    response_model=ConsultaProcessadaResponse,
)
def aprovar_consulta(
    consulta_uuid: str,
    payload: AprovacaoMedicaRequest,
    db: Session = Depends(get_db),
) -> ConsultaProcessadaResponse:
    consulta = (
        db.query(ConsultaDB).filter(ConsultaDB.uuid == consulta_uuid).first()
    )
    if consulta is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Consulta não encontrada.",
        )

    sugestoes_aceitas = [
        item for item in payload.sugestoes_aprovadas if item.aceito
    ]

    exames_aceitos = [
        item.nome for item in sugestoes_aceitas if item.tipo == "EXAME"
    ]
    medicamentos_aceitos = [
        item.nome for item in sugestoes_aceitas if item.tipo == "MEDICAMENTO"
    ]

    documento_sincronizado = DocumentoPaciente(
        resumo_clinico=payload.documento_paciente.resumo_clinico,
        orientacoes_paciente=payload.documento_paciente.orientacoes_paciente,
        exames_solicitados=_combinar_itens_unicos(
            exames_aceitos, payload.documento_paciente.exames_solicitados
        ),
        prescricao_aprovada=_combinar_itens_unicos(
            medicamentos_aceitos, payload.documento_paciente.prescricao_aprovada
        ),
    )

    consulta.anamnese_json = payload.anamnese.model_dump()
    consulta.sugestoes_aprovadas_json = [
        item.model_dump() for item in sugestoes_aceitas
    ]
    consulta.documento_paciente_json = documento_sincronizado.model_dump()
    consulta.status = "APROVADA"
    consulta.expira_em = datetime.now(timezone.utc) + timedelta(days=7)

    db.commit()
    db.refresh(consulta)
    return _consulta_db_para_response(consulta)


@router.post(
    "/{consulta_uuid}/reavaliar-lacunas",
    response_model=ConsultaProcessadaResponse,
    status_code=status.HTTP_200_OK,
)
async def reavaliar_lacunas(
    consulta_uuid: str,
    payload: ReavaliarLacunasRequest,
    db: Session = Depends(get_db),
) -> ConsultaProcessadaResponse:
    return await reavaliar_consulta_com_respostas(
        consulta_uuid=consulta_uuid,
        payload=payload,
        db=db,
    )


@rag_router.get(
    "/sugerir-itens",
    response_model=list[ItemSugeridoAutocomplete],
)
def sugerir_itens_rag(
    q: str = Query(default=""),
    limite: int = Query(default=6, ge=1, le=20),
    tipo: Literal["EXAME", "MEDICAMENTO"] | None = Query(default=None),
) -> list[ItemSugeridoAutocomplete]:
    return sugerir_itens_autocomplete(termo=q, limite=limite, tipo=tipo)
