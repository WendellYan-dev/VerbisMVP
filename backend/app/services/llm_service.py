import json
import logging
import re
import time
from typing import Any, TypeVar

import httpx
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from groq import Groq, NotFoundError
from pydantic import BaseModel

from app.config import settings

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

MAX_TENTATIVAS_GEMINI = 2
RETRY_DELAY_SECONDS = 1.5

GROQ_FALLBACK_MODELS: tuple[str, ...] = (
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
)
GROQ_IGNORED_MODEL_TERMS: tuple[str, ...] = (
    "whisper",
    "guard",
    "orpheus",
    "allam",
)


def obter_gemini_client(gemini_client: Any = None) -> Any:
    if gemini_client is not None:
        return gemini_client
    if not settings.GEMINI_API_KEY.strip():
        raise RuntimeError("GEMINI_API_KEY não configurada no arquivo .env.")
    return genai.Client(api_key=settings.GEMINI_API_KEY)


def obter_groq_client(groq_client: Any = None) -> Any:
    if groq_client is not None:
        return groq_client
    if not settings.GROQ_API_KEY.strip():
        raise RuntimeError("GROQ_API_KEY não configurada no arquivo .env.")
    return Groq(
        api_key=settings.GROQ_API_KEY,
        max_retries=0,
        timeout=30.0,
    )


def _modelo_groq_elegivel(modelo: str) -> bool:
    limpo = modelo.strip()
    if not limpo:
        return False
    baixo = limpo.lower()
    return not any(termo in baixo for termo in GROQ_IGNORED_MODEL_TERMS)


def listar_modelos_fallback_groq() -> list[str]:
    candidatos: list[str] = []
    for modelo in (settings.GROQ_LLM_MODEL, *GROQ_FALLBACK_MODELS):
        limpo = modelo.strip()
        if _modelo_groq_elegivel(limpo) and limpo not in candidatos:
            candidatos.append(limpo)
    return candidatos


def _obter_max_tokens_groq(modelo: str) -> int:
    if "qwen" in modelo.strip().lower():
        return 900
    return 8192


def _extrair_codigo_status(exc: Exception) -> int | None:
    for attr in ("code", "status_code"):
        valor = getattr(exc, attr, None)
        if isinstance(valor, int):
            return valor
    return None


def _eh_erro_503_ou_429(exc: Exception) -> bool:
    codigo = _extrair_codigo_status(exc)
    if codigo in {429, 503}:
        return True

    texto = str(exc).upper()
    marcadores = (
        "503",
        "429",
        "UNAVAILABLE",
        "RESOURCE_EXHAUSTED",
        "TOO MANY REQUESTS",
        "RATE LIMIT",
        "RATE_LIMIT",
    )
    return any(marcador in texto for marcador in marcadores)


def _eh_erro_indisponibilidade(exc: Exception) -> bool:
    if _eh_erro_503_ou_429(exc):
        return True

    codigo = _extrair_codigo_status(exc)
    if codigo in {500, 502, 503, 504, 429}:
        return True

    if isinstance(
        exc,
        (
            genai_errors.ServerError,
            httpx.HTTPError,
            TimeoutError,
            ConnectionError,
        ),
    ):
        return True

    texto = str(exc).upper()
    marcadores_indisponibilidade = (
        "OVERLOADED",
        "TIMEOUT",
        "TIMED OUT",
        "CONNECTION",
        "BAD GATEWAY",
        "GATEWAY TIMEOUT",
        "SERVER ERROR",
        "INDISPON",
    )
    return any(m in texto for m in marcadores_indisponibilidade)


def _extrair_resposta_gemini(response: Any, response_schema: type[T]) -> T:
    parsed = getattr(response, "parsed", None)
    if isinstance(parsed, response_schema):
        return parsed
    if isinstance(parsed, BaseModel):
        return response_schema.model_validate(parsed.model_dump())
    if isinstance(parsed, dict):
        return response_schema.model_validate(parsed)

    texto_json = getattr(response, "text", None)
    if isinstance(texto_json, str) and texto_json.strip():
        return response_schema.model_validate_json(texto_json)

    raise ValueError(
        f"Resposta inválida do modelo Gemini para o schema {response_schema.__name__}."
    )


def _extrair_json_limpo(texto: str) -> str:
    limpo = re.sub(
        r"<think>.*?</think>", "", texto, flags=re.DOTALL | re.IGNORECASE
    ).strip()
    limpo = re.sub(
        r"```(?:json)?\s*(.*?)\s*```",
        r"\1",
        limpo,
        flags=re.DOTALL | re.IGNORECASE,
    ).strip()

    inicio = limpo.find("{")
    fim = limpo.rfind("}")
    if inicio == -1 or fim == -1 or fim < inicio:
        raise ValueError(
            "Nenhum objeto JSON válido encontrado na resposta do fallback Groq."
        )

    return limpo[inicio : fim + 1]


def _executar_fallback_groq(
    system_instruction: str,
    user_content: str,
    response_schema: type[T],
    temperature: float,
    groq_client: Any = None,
) -> T:
    client_groq = obter_groq_client(groq_client)
    schema_str = json.dumps(
        response_schema.model_json_schema(),
        ensure_ascii=False,
        separators=(",", ":"),
    )
    system_prompt = (
        f"{system_instruction}\n\n"
        "IMPORTANTE: Responda EXCLUSIVAMENTE com um único objeto JSON compacto em uma única linha "
        "(sem quebras de linha, sem espaços de indentação, sem markdown, sem blocos ```json, "
        "sem tags <think> e sem explicações antes ou depois), "
        "seguindo exatamente este JSON Schema:\n"
        + schema_str
    )

    modelos = listar_modelos_fallback_groq()
    if not modelos:
        raise RuntimeError(
            "Nenhum modelo elegível configurado para fallback na Groq."
        )

    ultimo_erro: Exception | None = None

    for idx, modelo in enumerate(modelos):
        try:
            kwargs_groq: dict[str, Any] = {
                "model": modelo,
                "temperature": temperature,
                "max_tokens": _obter_max_tokens_groq(modelo),
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_content},
                ],
            }
            if "gpt-oss" in modelo.strip().lower():
                kwargs_groq["reasoning_effort"] = "low"

            resposta = client_groq.chat.completions.create(**kwargs_groq)

            escolhas = getattr(resposta, "choices", None) or []
            if not escolhas:
                raise ValueError(
                    f"Resposta vazia do fallback Groq ({modelo}) para o schema {response_schema.__name__}."
                )

            conteudo = getattr(escolhas[0].message, "content", None)
            if not isinstance(conteudo, str) or not conteudo.strip():
                raise ValueError(
                    f"Conteúdo JSON inválido retornado pelo fallback Groq ({modelo}) para {response_schema.__name__}."
                )

            json_limpo = _extrair_json_limpo(conteudo)
            return response_schema.model_validate_json(json_limpo)
        except NotFoundError as exc_404:
            ultimo_erro = exc_404
            logger.warning(
                "Modelo Groq '%s' não encontrado (404) (%d/%d): %s",
                modelo,
                idx + 1,
                len(modelos),
                exc_404,
            )
        except Exception as exc:
            ultimo_erro = exc
            logger.warning(
                "Falha no modelo Groq '%s' (%d/%d): %s",
                modelo,
                idx + 1,
                len(modelos),
                exc,
            )

    assert ultimo_erro is not None
    raise ultimo_erro


def gerar_estruturado(
    system_instruction: str,
    user_content: str,
    response_schema: type[T],
    temperature: float = 0.0,
    gemini_client: Any = None,
    groq_client: Any = None,
) -> T:
    tem_gemini = gemini_client is not None or bool(
        settings.GEMINI_API_KEY.strip()
    )
    ultimo_erro_gemini: Exception | None = None

    if tem_gemini:
        client_gemini = obter_gemini_client(gemini_client)
        config = types.GenerateContentConfig(
            temperature=temperature,
            response_mime_type="application/json",
            response_schema=response_schema,
            system_instruction=system_instruction,
        )

        for tentativa in range(MAX_TENTATIVAS_GEMINI):
            try:
                response = client_gemini.models.generate_content(
                    model=settings.GEMINI_MODEL,
                    contents=user_content,
                    config=config,
                )
                return _extrair_resposta_gemini(response, response_schema)
            except Exception as exc:
                ultimo_erro_gemini = exc
                if not _eh_erro_indisponibilidade(exc):
                    raise

                if tentativa < MAX_TENTATIVAS_GEMINI - 1 and _eh_erro_503_ou_429(
                    exc
                ):
                    logger.warning(
                        "Gemini indisponível (tentativa %d/%d): %s. Nova tentativa em %.1fs...",
                        tentativa + 1,
                        MAX_TENTATIVAS_GEMINI,
                        exc,
                        RETRY_DELAY_SECONDS,
                    )
                    time.sleep(RETRY_DELAY_SECONDS)
                    continue

                logger.warning(
                    "Gemini indisponível após tentativa %d/%d (%s). Acionando fallback automático para Groq (%s).",
                    tentativa + 1,
                    MAX_TENTATIVAS_GEMINI,
                    exc,
                    settings.GROQ_LLM_MODEL,
                )
                break
    elif groq_client is None and not settings.GROQ_API_KEY.strip():
        raise RuntimeError(
            "GEMINI_API_KEY não configurada no arquivo .env."
        )

    try:
        return _executar_fallback_groq(
            system_instruction=system_instruction,
            user_content=user_content,
            response_schema=response_schema,
            temperature=temperature,
            groq_client=groq_client,
        )
    except Exception as exc_groq:
        if ultimo_erro_gemini is not None and isinstance(exc_groq, RuntimeError):
            raise exc_groq from ultimo_erro_gemini
        raise
