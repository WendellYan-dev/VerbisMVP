from typing import Any

from pydantic import BaseModel

from app.schemas import SegmentoFala, TranscricaoDiarizada
from app.services.llm_service import gerar_estruturado, obter_groq_client

GROQ_STT_MODEL = "whisper-large-v3-turbo"
GROQ_STT_PROMPT = (
    "Consulta médica ambulatorial no Brasil. "
    "Termos clínicos, sintomas, medicamentos e alergias: "
    "Dipirona, Paracetamol, Losartana, Ibuprofeno, Amoxicilina, Omeprazol, "
    "dor torácica, hipertensão, eletrocardiograma, hemograma."
)

LIMITE_CARACTERES_DIARIZACAO = 3500
TAMANHO_BLOCO_DIARIZACAO = 3000

SYSTEM_INSTRUCTION_DIARIZACAO = (
    "Você é um especialista em transcrição médica clínica no Brasil. "
    "Receba o texto bruto de uma consulta médica ambulatorial e separe cada fala "
    "identificando corretamente o falante como 'MEDICO' (quem faz perguntas clínicas, "
    "conduz o exame ou orienta conduta) ou 'PACIENTE' (quem relata sintomas, queixas, "
    "histórico, medicamentos e alergias). "
    "Mantenha fidelidade literal às falas, sem inventar ou omitir informações clínicas."
)


# Frases que o Whisper costuma "alucinar" em trechos curtos de silêncio/ruído.
# Só são descartadas quando correspondem ao trecho inteiro (legenda ao vivo).
ALUCINACOES_SILENCIO_STT = {
    "legendas pela comunidade amara.org",
    "legendas pela comunidade amara org",
    "obrigado por assistir",
    "obrigada por assistir",
    "inscreva-se no canal",
    "tchau, tchau",
    "...",
}


class DiarizacaoLLMOutput(BaseModel):
    segmentos: list[SegmentoFala]


def _extrair_texto_resposta_stt(resposta_stt: Any) -> str:
    if isinstance(resposta_stt, str):
        return resposta_stt
    return getattr(resposta_stt, "text", "") or ""


def limpar_texto_tempo_real(texto: str) -> str:
    texto_limpo = " ".join((texto or "").split()).strip()
    if not texto_limpo:
        return ""
    chave = texto_limpo.lower().strip(" .!?")
    if chave in {item.strip(" .!?") for item in ALUCINACOES_SILENCIO_STT}:
        return ""
    if texto_limpo.lower() == GROQ_STT_PROMPT.lower():
        return ""
    return texto_limpo


def transcrever_audio(
    audio_bytes: bytes,
    filename: str,
    groq_client: Any = None,
) -> str:
    """Transcrição leve (Groq whisper-large-v3-turbo) para legendas ao vivo.

    Não executa diarização por LLM nem os 4 agentes clínicos: apenas devolve
    o texto limpo do trecho curto de áudio recebido.
    """
    if not audio_bytes:
        return ""

    client_groq = obter_groq_client(groq_client)
    resposta_stt = client_groq.audio.transcriptions.create(
        file=(filename, audio_bytes),
        model=GROQ_STT_MODEL,
        language="pt",
        prompt=GROQ_STT_PROMPT,
        response_format="text",
    )
    return limpar_texto_tempo_real(_extrair_texto_resposta_stt(resposta_stt))


def _encontrar_ponto_corte(janela: str, minimo: int) -> int:
    for separador in (". ", "? ", "! ", ".\n", "?\n", "!\n", "\n", ", ", " "):
        idx = janela.rfind(separador)
        if idx >= minimo:
            return idx + (1 if separador[0] in ".?!" else len(separador))
    return len(janela)


def _dividir_texto_em_blocos(
    texto_bruto: str,
    limite_ativacao: int = LIMITE_CARACTERES_DIARIZACAO,
    tamanho_alvo: int = TAMANHO_BLOCO_DIARIZACAO,
) -> list[str]:
    texto_limpo = texto_bruto.strip()
    if len(texto_limpo) <= limite_ativacao:
        return [texto_limpo]

    blocos: list[str] = []
    restante = texto_limpo
    minimo_corte = max(1, tamanho_alvo // 3)

    while len(restante) > tamanho_alvo:
        janela = restante[:tamanho_alvo]
        corte = _encontrar_ponto_corte(janela, minimo_corte)
        bloco = restante[:corte].strip()
        if bloco:
            blocos.append(bloco)
        restante = restante[corte:].strip()

    if restante:
        if (
            blocos
            and len(blocos[-1]) + 1 + len(restante) <= limite_ativacao
        ):
            blocos[-1] = f"{blocos[-1]} {restante}"
        else:
            blocos.append(restante)

    return blocos


def diarizar_texto_clinico(
    texto_bruto: str,
    gemini_client: Any = None,
    groq_client: Any = None,
) -> TranscricaoDiarizada:
    if not texto_bruto or not texto_bruto.strip():
        raise ValueError(
            "Transcrição vazia: não foi possível identificar fala no áudio."
        )

    blocos = _dividir_texto_em_blocos(texto_bruto)
    todos_segmentos: list[SegmentoFala] = []

    for bloco in blocos:
        diarizada_bloco = gerar_estruturado(
            system_instruction=SYSTEM_INSTRUCTION_DIARIZACAO,
            user_content=bloco,
            response_schema=DiarizacaoLLMOutput,
            temperature=0.0,
            gemini_client=gemini_client,
            groq_client=groq_client,
        )
        todos_segmentos.extend(diarizada_bloco.segmentos)

    transcricao_completa = "\n".join(
        f"[{seg.falante}]: {seg.texto}" for seg in todos_segmentos
    )

    return TranscricaoDiarizada(
        segmentos=todos_segmentos,
        transcricao_completa=transcricao_completa,
    )


def transcrever_e_diarizar_audio(
    audio_bytes: bytes,
    filename: str,
    groq_client: Any = None,
    gemini_client: Any = None,
) -> TranscricaoDiarizada:
    client_groq = obter_groq_client(groq_client)

    resposta_stt = client_groq.audio.transcriptions.create(
        file=(filename, audio_bytes),
        model=GROQ_STT_MODEL,
        language="pt",
        prompt=GROQ_STT_PROMPT,
        response_format="text",
    )

    if isinstance(resposta_stt, str):
        texto_bruto = resposta_stt
    else:
        texto_bruto = getattr(resposta_stt, "text", "") or ""

    return diarizar_texto_clinico(
        texto_bruto=texto_bruto,
        gemini_client=gemini_client,
        groq_client=client_groq,
    )
