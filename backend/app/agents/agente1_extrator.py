from typing import Any

from google import genai
from google.genai import types

from app.config import settings
from app.schemas import AnamneseEstruturada, TranscricaoDiarizada

GEMINI_MODEL = "gemini-2.5-flash"
NAO_INFORMADO = "Não informado na consulta"
VALORES_VAZIOS = {"", "null", "none", "n/a", "na", "-"}

SYSTEM_INSTRUCTION_AGENTE1 = (
    "Você é um escriba médico rigoroso e fiel. Extraia EXCLUSIVAMENTE fatos "
    "explicitamente ditos na transcrição diarizada da consulta. Descarte conversas "
    "sociais irrelevantes (clima, cumprimentos genéricos, trânsito). É terminantemente "
    "proibido inferir, deduzir ou inventar informações clínicas não mencionadas. "
    "Se um campo textual (hda, antecedentes, medicamentos_em_uso, habitos) não tiver "
    "sido abordado na consulta, preencha exatamente com 'Não informado na consulta'. "
    "Se nenhuma alergia foi citada, retorne alergias: []. "
    "Se nenhum sintoma específico foi detalhado, retorne sintomas: []."
)


def _obter_gemini_client(gemini_client: Any = None) -> Any:
    if gemini_client is not None:
        return gemini_client
    if not settings.GEMINI_API_KEY.strip():
        raise RuntimeError(
            "GEMINI_API_KEY não configurada no arquivo .env."
        )
    return genai.Client(api_key=settings.GEMINI_API_KEY)


def _extrair_anamnese_resposta(response: Any) -> AnamneseEstruturada:
    parsed = getattr(response, "parsed", None)
    if isinstance(parsed, AnamneseEstruturada):
        return parsed
    if isinstance(parsed, dict):
        return AnamneseEstruturada.model_validate(parsed)

    texto_json = getattr(response, "text", None)
    if isinstance(texto_json, str) and texto_json.strip():
        return AnamneseEstruturada.model_validate_json(texto_json)

    raise ValueError(
        "Resposta inválida do modelo Gemini ao extrair a anamnese."
    )


def _normalizar_campo_texto(valor: str | None) -> str:
    if valor is None:
        return NAO_INFORMADO
    limpo = valor.strip()
    if limpo.lower() in VALORES_VAZIOS:
        return NAO_INFORMADO
    return limpo


def extrair_anamnese(
    transcricao: TranscricaoDiarizada, gemini_client: Any = None
) -> AnamneseEstruturada:
    client = _obter_gemini_client(gemini_client)

    config = types.GenerateContentConfig(
        temperature=0.0,
        response_mime_type="application/json",
        response_schema=AnamneseEstruturada,
        system_instruction=SYSTEM_INSTRUCTION_AGENTE1,
    )

    conteudo = transcricao.transcricao_completa.strip() or "\n".join(
        f"[{seg.falante}]: {seg.texto}" for seg in transcricao.segmentos
    )

    response = client.models.generate_content(
        model=GEMINI_MODEL,
        contents=conteudo,
        config=config,
    )

    bruta = _extrair_anamnese_resposta(response)

    alergias_limpas = [
        item.strip()
        for item in bruta.alergias
        if item and item.strip().lower() not in VALORES_VAZIOS
    ]

    return AnamneseEstruturada(
        queixa_principal=_normalizar_campo_texto(bruta.queixa_principal),
        hda=_normalizar_campo_texto(bruta.hda),
        sintomas=bruta.sintomas,
        antecedentes=_normalizar_campo_texto(bruta.antecedentes),
        medicamentos_em_uso=_normalizar_campo_texto(bruta.medicamentos_em_uso),
        alergias=alergias_limpas,
        habitos=_normalizar_campo_texto(bruta.habitos),
    )
