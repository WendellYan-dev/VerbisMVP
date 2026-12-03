import json
import logging
import re
import threading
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

_circuit_breaker_lock = threading.Lock()
_circuit_breaker_aberto_ate: dict[str, float] = {}


class _CircuitBreakerAbertoError(RuntimeError):
    """Indica que o provedor ou modelo está em cooldown por cota esgotada (429)."""

    def __init__(self, chave: str) -> None:
        self.chave = chave
        super().__init__(
            f"Circuit breaker aberto para '{chave}' (cota temporariamente suspensa)."
        )


def resetar_circuit_breaker() -> None:
    """Limpa todo o estado em memória do circuit breaker (isolamento em testes)."""
    with _circuit_breaker_lock:
        _circuit_breaker_aberto_ate.clear()


def _circuito_esta_aberto(chave: str) -> bool:
    agora = time.monotonic()
    with _circuit_breaker_lock:
        expira_em = _circuit_breaker_aberto_ate.get(chave)
        if expira_em is None:
            return False
        if agora < expira_em:
            return True
        _circuit_breaker_aberto_ate.pop(chave, None)
        return False


def _extrair_retry_delay_segundos(exc: Exception) -> float | None:
    texto = str(exc)

    match_min_seg = re.search(
        r"(\d+)\s*m\s*(\d+(?:\.\d+)?)\s*s",
        texto,
        flags=re.IGNORECASE,
    )
    if match_min_seg:
        return int(match_min_seg.group(1)) * 60 + float(match_min_seg.group(2))

    match_retry_delay = re.search(
        r"(?:retryDelay|retry_delay|retry[-_ ]after|retry in|try again in)[\"'\s:=]*(\d+(?:\.\d+)?)\s*s?",
        texto,
        flags=re.IGNORECASE,
    )
    if match_retry_delay:
        return float(match_retry_delay.group(1))

    return None


def _abrir_circuit_breaker(chave: str, exc: Exception) -> float:
    cooldown_base = max(0.0, float(settings.LLM_CIRCUIT_BREAKER_COOLDOWN_SEGUNDOS))
    retry_delay = _extrair_retry_delay_segundos(exc) or 0.0
    cooldown = max(cooldown_base, retry_delay)
    expira_em = time.monotonic() + cooldown

    with _circuit_breaker_lock:
        existente = _circuit_breaker_aberto_ate.get(chave, 0.0)
        _circuit_breaker_aberto_ate[chave] = max(existente, expira_em)

    logger.warning(
        "Circuit breaker ABERTO para '%s' por %.0fs após erro de cota (429): %s",
        chave,
        cooldown,
        exc,
    )
    return cooldown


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
    modelos_config = getattr(settings, "GROQ_FALLBACK_MODELS", GROQ_FALLBACK_MODELS)
    candidatos: list[str] = []
    for modelo in (settings.GROQ_LLM_MODEL, *modelos_config):
        limpo = str(modelo).strip()
        if _modelo_groq_elegivel(limpo) and limpo not in candidatos:
            candidatos.append(limpo)
    return candidatos


def _obter_max_tokens_groq(modelo: str) -> int:
    if "qwen" in modelo.strip().lower():
        return 4096
    return 8192


def _extrair_codigo_status(exc: Exception) -> int | None:
    for attr in ("code", "status_code"):
        valor = getattr(exc, attr, None)
        if isinstance(valor, int):
            return valor
    return None


def _eh_erro_cota_429(exc: Exception) -> bool:
    if _extrair_codigo_status(exc) == 429:
        return True

    texto = str(exc).upper()
    marcadores_cota = (
        "429",
        "RESOURCE_EXHAUSTED",
        "EXCEEDED YOUR CURRENT QUOTA",
        "RATE_LIMIT_EXCEEDED",
        "RATE LIMIT",
        "RATE_LIMIT",
        "TOO MANY REQUESTS",
    )
    return any(marcador in texto for marcador in marcadores_cota)


def _eh_erro_transitorio_retentavel(exc: Exception) -> bool:
    if _eh_erro_cota_429(exc):
        return False

    codigo = _extrair_codigo_status(exc)
    if codigo in {500, 502, 503, 504}:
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
    marcadores_transitorios = (
        "500",
        "502",
        "503",
        "504",
        "UNAVAILABLE",
        "OVERLOADED",
        "TIMEOUT",
        "TIMED OUT",
        "CONNECTION",
        "BAD GATEWAY",
        "GATEWAY TIMEOUT",
        "SERVER ERROR",
        "INDISPON",
    )
    return any(m in texto for m in marcadores_transitorios)


def _eh_erro_indisponibilidade(exc: Exception) -> bool:
    return _eh_erro_cota_429(exc) or _eh_erro_transitorio_retentavel(exc)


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
            "Nenhum objeto JSON válido encontrado na resposta do provedor Groq."
        )

    return limpo[inicio : fim + 1]


def _executar_cascata_groq(
    system_instruction: str,
    user_content: str,
    response_schema: type[T],
    temperature: float,
    groq_client: Any = None,
) -> T:
    if _circuito_esta_aberto("groq"):
        raise _CircuitBreakerAbertoError("groq")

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
            "Nenhum modelo elegível configurado para execução na Groq."
        )

    ultimo_erro: Exception | None = None
    modelos_pulados = 0
    total_erros_429 = 0

    for idx, modelo in enumerate(modelos):
        chave_modelo = f"groq:{modelo}"
        if _circuito_esta_aberto(chave_modelo):
            modelos_pulados += 1
            continue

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
                    f"Resposta vazia do modelo Groq ({modelo}) para o schema {response_schema.__name__}."
                )

            conteudo = getattr(escolhas[0].message, "content", None)
            if not isinstance(conteudo, str) or not conteudo.strip():
                raise ValueError(
                    f"Conteúdo JSON inválido retornado pelo modelo Groq ({modelo}) para {response_schema.__name__}."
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
            if _eh_erro_cota_429(exc):
                total_erros_429 += 1
                _abrir_circuit_breaker(chave_modelo, exc)
            else:
                logger.warning(
                    "Falha no modelo Groq '%s' (%d/%d): %s",
                    modelo,
                    idx + 1,
                    len(modelos),
                    exc,
                )

    if ultimo_erro is None:
        raise _CircuitBreakerAbertoError("groq")

    if total_erros_429 + modelos_pulados == len(modelos) and total_erros_429 > 0:
        _abrir_circuit_breaker("groq", ultimo_erro)

    raise ultimo_erro


def _executar_gemini(
    system_instruction: str,
    user_content: str,
    response_schema: type[T],
    temperature: float,
    gemini_client: Any = None,
) -> T:
    if _circuito_esta_aberto("gemini"):
        raise _CircuitBreakerAbertoError("gemini")

    client_gemini = obter_gemini_client(gemini_client)
    config = types.GenerateContentConfig(
        temperature=temperature,
        response_mime_type="application/json",
        response_schema=response_schema,
        system_instruction=system_instruction,
    )

    ultimo_erro: Exception | None = None
    for tentativa in range(MAX_TENTATIVAS_GEMINI):
        try:
            response = client_gemini.models.generate_content(
                model=settings.GEMINI_MODEL,
                contents=user_content,
                config=config,
            )
            return _extrair_resposta_gemini(response, response_schema)
        except Exception as exc:
            ultimo_erro = exc
            if _eh_erro_cota_429(exc):
                _abrir_circuit_breaker("gemini", exc)
                raise

            if (
                tentativa < MAX_TENTATIVAS_GEMINI - 1
                and _eh_erro_transitorio_retentavel(exc)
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

            raise

    assert ultimo_erro is not None
    raise ultimo_erro


def _resolver_ordem_provedores(
    gemini_client: Any,
    groq_client: Any,
) -> list[str]:
    primario = (getattr(settings, "LLM_PRIMARY_PROVIDER", "groq") or "groq").strip().lower()
    if primario not in {"groq", "gemini"}:
        primario = "groq"

    if groq_client is not None and gemini_client is None:
        return ["groq"]
    if gemini_client is not None and groq_client is None:
        return ["gemini"]

    sequencia = ("groq", "gemini") if primario == "groq" else ("gemini", "groq")

    if groq_client is not None and gemini_client is not None:
        return list(sequencia)

    disponiveis = {
        "groq": bool(settings.GROQ_API_KEY.strip()),
        "gemini": bool(settings.GEMINI_API_KEY.strip()),
    }
    ordem = [p for p in sequencia if disponiveis[p]]
    if not ordem:
        raise RuntimeError(
            "Nenhuma chave de LLM configurada (GROQ_API_KEY ou GEMINI_API_KEY) no arquivo .env."
        )
    return ordem


def gerar_estruturado(
    system_instruction: str,
    user_content: str,
    response_schema: type[T],
    temperature: float = 0.0,
    gemini_client: Any = None,
    groq_client: Any = None,
) -> T:
    ordem = _resolver_ordem_provedores(
        gemini_client=gemini_client,
        groq_client=groq_client,
    )
    ultimo_erro: Exception | None = None

    for idx, provedor in enumerate(ordem):
        tem_proximo = idx < len(ordem) - 1
        try:
            if provedor == "groq":
                return _executar_cascata_groq(
                    system_instruction=system_instruction,
                    user_content=user_content,
                    response_schema=response_schema,
                    temperature=temperature,
                    groq_client=groq_client,
                )
            return _executar_gemini(
                system_instruction=system_instruction,
                user_content=user_content,
                response_schema=response_schema,
                temperature=temperature,
                gemini_client=gemini_client,
            )
        except _CircuitBreakerAbertoError as exc_cb:
            ultimo_erro = exc_cb
            if tem_proximo:
                continue
            raise
        except Exception as exc:
            ultimo_erro = exc
            if provedor == "gemini" and not _eh_erro_indisponibilidade(exc):
                raise
            if tem_proximo:
                proximo = ordem[idx + 1]
                logger.warning(
                    "Provedor '%s' falhou (%s). Acionando fallback automático para '%s'.",
                    provedor,
                    exc,
                    proximo,
                )
                continue
            raise

    assert ultimo_erro is not None
    raise ultimo_erro
