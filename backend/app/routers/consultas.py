from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import ConsultaDB
from app.schemas import (
    AnamneseEstruturada,
    AprovacaoMedicaRequest,
    ConsultaProcessadaResponse,
    DocumentoPaciente,
    DocumentoPacientePublicoResponse,
    PerguntaSugerida,
    ProcessarSimulacaoRequest,
    SimulacaoResumo,
    SugestaoBloqueada,
    SugestaoClinica,
    TranscricaoDiarizada,
)
from app.services.orquestrador_service import (
    CasoSimuladoNaoEncontradoError,
    ResultadoPipelineClinico,
    listar_simulacoes,
    processar_consulta_audio,
    processar_consulta_simulacao,
)

router = APIRouter(prefix="/api/consultas", tags=["Consultas"])


def _garantir_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _consulta_db_para_response(consulta: ConsultaDB) -> ConsultaProcessadaResponse:
    return ConsultaProcessadaResponse(
        uuid=consulta.uuid,
        status=consulta.status,
        paciente_nome=consulta.paciente_nome,
        paciente_whatsapp=consulta.paciente_whatsapp,
        consentimento_lgpd=consulta.consentimento_lgpd,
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
) -> ConsultaDB:
    agora = datetime.now(timezone.utc)
    expira_em = agora + timedelta(days=7)

    consulta = ConsultaDB(
        uuid=str(uuid4()),
        status="AGUARDANDO_REVISAO",
        paciente_nome=paciente_nome.strip(),
        paciente_whatsapp=paciente_whatsapp.strip(),
        consentimento_lgpd=consentimento_lgpd,
        criado_em=agora,
        expira_em=expira_em,
        transcricao_json=resultado.transcricao.model_dump(),
        anamnese_json=resultado.anamnese.model_dump(),
        perguntas_sugeridas_json=[
            item.model_dump() for item in resultado.perguntas_sugeridas
        ],
        sugestoes_aprovadas_json=[
            item.model_dump() for item in resultado.sugestoes_aprovadas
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


@router.get("/simulacoes", response_model=list[SimulacaoResumo])
def obter_simulacoes() -> list[SimulacaoResumo]:
    return listar_simulacoes()


@router.post(
    "/processar-audio",
    response_model=ConsultaProcessadaResponse,
    status_code=status.HTTP_201_CREATED,
)
async def processar_audio(
    paciente_nome: str = Form(...),
    paciente_whatsapp: str = Form(...),
    consentimento_lgpd: bool = Form(...),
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
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    consulta = _persistir_consulta(
        db=db,
        paciente_nome=paciente_nome,
        paciente_whatsapp=paciente_whatsapp,
        consentimento_lgpd=consentimento_lgpd,
        resultado=resultado,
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
        paciente_whatsapp=payload.paciente_whatsapp,
        consentimento_lgpd=payload.consentimento_lgpd,
        resultado=resultado,
    )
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
        criado_em=criado_em,
        expira_em=expira_em_final,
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

    consulta.anamnese_json = payload.anamnese.model_dump()
    consulta.sugestoes_aprovadas_json = [
        item.model_dump() for item in payload.sugestoes_aprovadas
    ]
    consulta.documento_paciente_json = payload.documento_paciente.model_dump()
    consulta.status = "APROVADA"
    consulta.expira_em = datetime.now(timezone.utc) + timedelta(days=7)

    db.commit()
    db.refresh(consulta)
    return _consulta_db_para_response(consulta)
