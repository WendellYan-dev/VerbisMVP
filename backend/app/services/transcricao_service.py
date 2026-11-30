from typing import Any

from google import genai
from google.genai import types
from groq import Groq

from app.config import settings
from app.schemas import TranscricaoDiarizada

GROQ_STT_MODEL = "whisper-large-v3-turbo"
GROQ_STT_PROMPT = (
    "Consulta médica ambulatorial no Brasil. "
    "Termos clínicos, sintomas, medicamentos, alergias e exames."
)
GEMINI_MODEL = "gemini-2.5-flash"

SYSTEM_INSTRUCTION_DIARIZACAO = (
    "Você é um especialista em transcrição médica clínica no Brasil. "
    "Receba o texto bruto de uma consulta médica ambulatorial e separe cada fala "
    "identificando corretamente o falante como 'MEDICO' (quem faz perguntas clínicas, "
    "conduz o exame ou orienta conduta) ou 'PACIENTE' (quem relata sintomas, queixas, "
    "histórico, medicamentos e alergias). "
    "Mantenha fidelidade literal às falas, sem inventar ou omitir informações clínicas."
)


def _obter_gemini_client(gemini_client: Any = None) -> Any:
    if gemini_client is not None:
        return gemini_client
    if not settings.GEMINI_API_KEY.strip():
        raise RuntimeError(
            "GEMINI_API_KEY não configurada no arquivo .env."
        )
    return genai.Client(api_key=settings.GEMINI_API_KEY)


def _obter_groq_client(groq_client: Any = None) -> Any:
    if groq_client is not None:
        return groq_client
    if not settings.GROQ_API_KEY.strip():
        raise RuntimeError(
            "GROQ_API_KEY não configurada no arquivo .env."
        )
    return Groq(api_key=settings.GROQ_API_KEY)


def _extrair_transcricao_resposta(response: Any) -> TranscricaoDiarizada:
    parsed = getattr(response, "parsed", None)
    if isinstance(parsed, TranscricaoDiarizada):
        return parsed
    if isinstance(parsed, dict):
        return TranscricaoDiarizada.model_validate(parsed)

    texto_json = getattr(response, "text", None)
    if isinstance(texto_json, str) and texto_json.strip():
        return TranscricaoDiarizada.model_validate_json(texto_json)

    raise ValueError(
        "Resposta inválida do modelo Gemini ao diarizar a transcrição."
    )


def diarizar_texto_clinico(
    texto_bruto: str, gemini_client: Any = None
) -> TranscricaoDiarizada:
    if not texto_bruto or not texto_bruto.strip():
        raise ValueError(
            "Transcrição vazia: não foi possível identificar fala no áudio."
        )

    client = _obter_gemini_client(gemini_client)
    config = types.GenerateContentConfig(
        temperature=0.0,
        response_mime_type="application/json",
        response_schema=TranscricaoDiarizada,
        system_instruction=SYSTEM_INSTRUCTION_DIARIZACAO,
    )

    response = client.models.generate_content(
        model=GEMINI_MODEL,
        contents=texto_bruto.strip(),
        config=config,
    )

    diarizada = _extrair_transcricao_resposta(response)
    transcricao_completa = "\n".join(
        f"[{seg.falante}]: {seg.texto}" for seg in diarizada.segmentos
    )

    return TranscricaoDiarizada(
        segmentos=diarizada.segmentos,
        transcricao_completa=transcricao_completa,
    )


def transcrever_e_diarizar_audio(
    audio_bytes: bytes,
    filename: str,
    groq_client: Any = None,
    gemini_client: Any = None,
) -> TranscricaoDiarizada:
    client_groq = _obter_groq_client(groq_client)
    client_gemini = _obter_gemini_client(gemini_client)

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
        gemini_client=client_gemini,
    )
