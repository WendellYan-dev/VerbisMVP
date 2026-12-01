import asyncio
import json
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from app.agents.agente1_extrator import NAO_INFORMADO, extrair_anamnese
from app.agents.agente2_lacunas import analisar_lacunas
from app.agents.agente3_sugestor import sugerir_condutas
from app.agents.agente4_auditor import auditar_sugestoes
from app.schemas import (
    AnamneseEstruturada,
    DocumentoPaciente,
    PerguntaSugerida,
    SimulacaoResumo,
    SugestaoBloqueada,
    SugestaoClinica,
    TranscricaoDiarizada,
)
from app.services.rag_service import buscar_evidencias
from app.services.transcricao_service import transcrever_e_diarizar_audio

CONSULTAS_SIMULADAS_PATH = (
    Path(__file__).resolve().parents[1] / "data" / "consultas_simuladas.json"
)


class CasoSimuladoNaoEncontradoError(ValueError):
    """Exceção lançada quando um caso_id de simulação não é encontrado."""


class ResultadoPipelineClinico(BaseModel):
    transcricao: TranscricaoDiarizada
    anamnese: AnamneseEstruturada
    perguntas_sugeridas: list[PerguntaSugerida]
    sugestoes_aprovadas: list[SugestaoClinica]
    sugestoes_bloqueadas: list[SugestaoBloqueada]
    documento_paciente: DocumentoPaciente


def _carregar_dados_simulacoes(
    caminho_json: Path | None = None,
) -> list[dict[str, Any]]:
    caminho = caminho_json or CONSULTAS_SIMULADAS_PATH
    if not caminho.exists():
        return []
    dados = json.loads(caminho.read_text(encoding="utf-8"))
    if not isinstance(dados, list):
        return []
    return dados


def listar_simulacoes(
    caminho_json: Path | None = None,
) -> list[SimulacaoResumo]:
    casos = _carregar_dados_simulacoes(caminho_json=caminho_json)
    return [
        SimulacaoResumo(
            id=caso["id"],
            titulo=caso["titulo"],
            descricao=caso["descricao"],
            paciente_exemplo=caso["paciente_exemplo"],
        )
        for caso in casos
    ]


def carregar_caso_simulado(
    caso_id: str, caminho_json: Path | None = None
) -> dict[str, Any]:
    for caso in _carregar_dados_simulacoes(caminho_json=caminho_json):
        if caso.get("id") == caso_id:
            return caso
    raise CasoSimuladoNaoEncontradoError(
        f"Caso de simulação '{caso_id}' não encontrado."
    )


def _extrair_termos_busca_rag(anamnese: AnamneseEstruturada) -> list[str]:
    termos: list[str] = []
    ignorar = {"", NAO_INFORMADO.lower()}

    if anamnese.queixa_principal.strip().lower() not in ignorar:
        termos.append(anamnese.queixa_principal.strip())

    for sintoma in anamnese.sintomas:
        nome = sintoma.nome.strip()
        if nome and nome.lower() not in ignorar:
            termos.append(nome)

    if anamnese.antecedentes.strip().lower() not in ignorar:
        termos.append(anamnese.antecedentes.strip())

    return termos


def _montar_documento_paciente_rascunho(
    anamnese: AnamneseEstruturada,
    sugestoes_aprovadas: list[SugestaoClinica],
) -> DocumentoPaciente:
    partes_resumo: list[str] = []
    if anamnese.queixa_principal and anamnese.queixa_principal != NAO_INFORMADO:
        partes_resumo.append(f"Motivo do atendimento: {anamnese.queixa_principal}.")
    if anamnese.hda and anamnese.hda != NAO_INFORMADO:
        partes_resumo.append(anamnese.hda)
    if anamnese.alergias:
        alergias_txt = ", ".join(anamnese.alergias)
        partes_resumo.append(f"Alergias registradas: {alergias_txt}.")

    resumo_clinico = (
        " ".join(partes_resumo).strip()
        or "Atendimento ambulatorial registrado para revisão médica."
    )

    exames_solicitados = [
        sug.nome for sug in sugestoes_aprovadas if sug.tipo == "EXAME"
    ]
    prescricao_aprovada = [
        sug.nome for sug in sugestoes_aprovadas if sug.tipo == "MEDICAMENTO"
    ]

    orientacoes_lista = [
        f"{sug.nome}: {sug.justificativa}" if sug.justificativa else sug.nome
        for sug in sugestoes_aprovadas
        if sug.tipo == "ORIENTACAO"
    ]
    if orientacoes_lista:
        orientacoes_paciente = " ".join(orientacoes_lista)
    else:
        orientacoes_paciente = (
            "Siga as orientações médicas definidas em consulta, realize os exames "
            "solicitados e procure atendimento imediato em caso de piora dos sintomas."
        )

    return DocumentoPaciente(
        resumo_clinico=resumo_clinico,
        orientacoes_paciente=orientacoes_paciente,
        exames_solicitados=exames_solicitados,
        prescricao_aprovada=prescricao_aprovada,
    )


async def executar_pipeline_clinico(
    transcricao: TranscricaoDiarizada,
    gemini_client: Any = None,
    groq_client: Any = None,
    db_path: Path | None = None,
) -> ResultadoPipelineClinico:
    anamnese = await asyncio.to_thread(
        extrair_anamnese,
        transcricao,
        gemini_client=gemini_client,
        groq_client=groq_client,
    )

    termos_rag = _extrair_termos_busca_rag(anamnese)
    evidencias_obj = await asyncio.to_thread(
        buscar_evidencias, termos_rag, 8, db_path
    )
    evidencias_rag = [
        ev.model_dump() if isinstance(ev, BaseModel) else ev
        for ev in evidencias_obj
    ]

    perguntas_sugeridas, sugestoes_brutas = await asyncio.gather(
        asyncio.to_thread(
            analisar_lacunas,
            anamnese,
            gemini_client=gemini_client,
            groq_client=groq_client,
        ),
        asyncio.to_thread(
            sugerir_condutas,
            anamnese,
            evidencias_rag,
            gemini_client=gemini_client,
            groq_client=groq_client,
        ),
    )

    sugestoes_aprovadas, sugestoes_bloqueadas = await asyncio.to_thread(
        auditar_sugestoes,
        anamnese,
        sugestoes_brutas,
        evidencias_rag,
        transcricao_completa=transcricao.transcricao_completa,
        gemini_client=gemini_client,
        groq_client=groq_client,
    )

    documento_paciente = _montar_documento_paciente_rascunho(
        anamnese=anamnese,
        sugestoes_aprovadas=sugestoes_aprovadas,
    )

    return ResultadoPipelineClinico(
        transcricao=transcricao,
        anamnese=anamnese,
        perguntas_sugeridas=perguntas_sugeridas,
        sugestoes_aprovadas=sugestoes_aprovadas,
        sugestoes_bloqueadas=sugestoes_bloqueadas,
        documento_paciente=documento_paciente,
    )


async def processar_consulta_audio(
    audio_bytes: bytes,
    filename: str,
    gemini_client: Any = None,
    groq_client: Any = None,
    db_path: Path | None = None,
) -> ResultadoPipelineClinico:
    transcricao = await asyncio.to_thread(
        transcrever_e_diarizar_audio,
        audio_bytes,
        filename,
        groq_client=groq_client,
        gemini_client=gemini_client,
    )
    return await executar_pipeline_clinico(
        transcricao=transcricao,
        gemini_client=gemini_client,
        groq_client=groq_client,
        db_path=db_path,
    )


async def processar_consulta_simulacao(
    caso_id: str,
    gemini_client: Any = None,
    groq_client: Any = None,
    db_path: Path | None = None,
) -> ResultadoPipelineClinico:
    caso = carregar_caso_simulado(caso_id)
    transcricao = TranscricaoDiarizada.model_validate(caso["transcricao"])
    return await executar_pipeline_clinico(
        transcricao=transcricao,
        gemini_client=gemini_client,
        groq_client=groq_client,
        db_path=db_path,
    )
