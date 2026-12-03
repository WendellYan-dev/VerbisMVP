import json
import logging
import re
import threading
import time
from collections.abc import Callable, Iterable, Sequence
from functools import lru_cache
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
R = TypeVar("R")

MAX_TENTATIVAS_GEMINI = 2
RETRY_DELAY_SECONDS = 1.5

# Rodadas completas pela cadeia de modelos quando todos estão temporariamente
# ocupados (limite por minuto ou sobrecarga). Entre uma rodada e outra o serviço
# aguarda o primeiro modelo ser liberado, sem passar de LLM_ESPERA_MAXIMA_SEGUNDOS.
MAX_RODADAS_LLM = 3
# Modelo sobrecarregado (5xx/timeout) sai da cadeia por pouco tempo.
COOLDOWN_SOBRECARGA_SEGUNDOS = 20.0
# Modelo inexistente ou descontinuado (404) sai da cadeia por 1 hora.
COOLDOWN_MODELO_INEXISTENTE_SEGUNDOS = 3600.0
# Folga somada ao prazo informado pelo provedor em erros 429.
MARGEM_RETRY_SEGUNDOS = 1.0
COOLDOWN_MINIMO_SEGUNDOS = 2.0

GROQ_FALLBACK_MODELS: tuple[str, ...] = (
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
)
# Reservas acionadas só depois dos modelos principais dos dois provedores.
GROQ_RESERVA_MODELS: tuple[str, ...] = ("llama-3.3-70b-versatile",)
GEMINI_RESERVA_MODELS: tuple[str, ...] = (
    "gemini-3.6-flash",
    "gemini-3.5-flash-lite",
)
GROQ_IGNORED_MODEL_TERMS: tuple[str, ...] = (
    "whisper",
    "guard",
    "orpheus",
    "allam",
)

FALHA_COTA = "cota"
FALHA_REQUISICAO_GRANDE = "requisicao_grande"
FALHA_MODELO_INEXISTENTE = "modelo_inexistente"
FALHA_SOBRECARGA = "sobrecarga"
FALHA_DESCONHECIDA = "desconhecida"

MENSAGEM_IA_SOBRECARREGADA = (
    "Os serviços de IA (Groq e Gemini) estão com alta demanda ou atingiram o "
    "limite de uso neste momento."
)
MENSAGEM_IA_RESPOSTA_INVALIDA = (
    "Os modelos de IA não retornaram uma resposta válida para esta etapa."
)

_circuit_breaker_lock = threading.Lock()
_circuit_breaker_aberto_ate: dict[str, float] = {}


class ServicoIAIndisponivelError(RuntimeError):
    """Nenhum modelo da cadeia (Groq/Gemini) conseguiu atender dentro do prazo.

    `tentar_novamente_em` informa, quando conhecido, em quantos segundos o
    primeiro modelo da cadeia sai do cooldown.
    """

    def __init__(
        self,
        mensagem: str,
        tentar_novamente_em: float | None = None,
    ) -> None:
        super().__init__(mensagem)
        self.tentar_novamente_em = tentar_novamente_em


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


def modelo_em_espera(chave: str) -> bool:
    """Indica se o modelo (ex.: 'groq:openai/gpt-oss-120b') está em cooldown."""
    return _circuito_esta_aberto(chave)


def segundos_ate_liberacao(chaves: Iterable[str]) -> float | None:
    """Menor tempo, em segundos, até algum dos modelos informados sair do cooldown."""
    agora = time.monotonic()
    restantes: list[float] = []
    with _circuit_breaker_lock:
        for chave in chaves:
            expira_em = _circuit_breaker_aberto_ate.get(chave)
            if expira_em is not None and expira_em > agora:
                restantes.append(expira_em - agora)
    return min(restantes) if restantes else None


# "try again in 6m50.832s", "retry in 41.4s", "retryDelay: '41s'", "450ms", "1h2m3s"
_PADRAO_ESPERA_INFORMADA = re.compile(
    r"(?:retry[-_ ]?delay|retry[-_ ]after|retry in|try again in)[\"'\s:=]*"
    r"((?:\d+(?:\.\d+)?\s*(?:ms|h|m|s)\s*)+|\d+(?:\.\d+)?)",
    flags=re.IGNORECASE,
)
_PADRAO_COMPONENTE_DURACAO = re.compile(
    r"(\d+(?:\.\d+)?)\s*(ms|h|m|s)",
    flags=re.IGNORECASE,
)
_SEGUNDOS_POR_UNIDADE = {"ms": 0.001, "h": 3600.0, "m": 60.0, "s": 1.0}


def _converter_duracao_em_segundos(texto: str) -> float | None:
    componentes = _PADRAO_COMPONENTE_DURACAO.findall(texto)
    if not componentes:
        try:
            return float(texto.strip())
        except ValueError:
            return None
    return sum(
        float(valor) * _SEGUNDOS_POR_UNIDADE[unidade.lower()]
        for valor, unidade in componentes
    )


def _extrair_retry_after_header(exc: Exception) -> float | None:
    resposta = getattr(exc, "response", None)
    cabecalhos = getattr(resposta, "headers", None)
    if cabecalhos is None:
        return None
    try:
        valor = cabecalhos.get("retry-after")
    except Exception:  # noqa: BLE001 - cabeçalhos em formato inesperado
        return None
    if valor is None:
        return None
    try:
        return max(0.0, float(str(valor).strip()))
    except ValueError:
        return None


def _extrair_retry_delay_segundos(exc: Exception) -> float | None:
    """Prazo de nova tentativa informado pelo provedor (mensagem ou Retry-After)."""
    candidatos: list[float] = []
    match = _PADRAO_ESPERA_INFORMADA.search(str(exc))
    if match:
        segundos = _converter_duracao_em_segundos(match.group(1))
        if segundos is not None:
            candidatos.append(segundos)
    cabecalho = _extrair_retry_after_header(exc)
    if cabecalho is not None:
        candidatos.append(cabecalho)
    return max(candidatos) if candidatos else None


def _calcular_cooldown_cota(exc: Exception) -> float:
    """Usa o prazo informado pelo provedor; sem prazo, aplica o cooldown padrão.

    Limites por minuto (TPM/RPM) liberam em segundos: travar o modelo pelo
    cooldown padrão (300 s) deixava a cadeia inteira parada sem necessidade.
    Limites diários (TPD/RPD) informam prazos longos e continuam respeitados.
    """
    retry_delay = _extrair_retry_delay_segundos(exc)
    if retry_delay is not None:
        return retry_delay + MARGEM_RETRY_SEGUNDOS
    return float(settings.LLM_CIRCUIT_BREAKER_COOLDOWN_SEGUNDOS)


def _abrir_circuit_breaker(
    chave: str,
    exc: Exception,
    cooldown: float | None = None,
    motivo: str = "limite de uso (429)",
) -> float:
    if cooldown is None:
        cooldown = _calcular_cooldown_cota(exc)
    cooldown = max(COOLDOWN_MINIMO_SEGUNDOS, float(cooldown))
    expira_em = time.monotonic() + cooldown

    with _circuit_breaker_lock:
        existente = _circuit_breaker_aberto_ate.get(chave, 0.0)
        _circuit_breaker_aberto_ate[chave] = max(existente, expira_em)

    logger.warning(
        "Circuit breaker ABERTO para '%s' por %.0fs (%s): %s",
        chave,
        cooldown,
        motivo,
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


def listar_modelos_reserva_groq() -> list[str]:
    """Modelos Groq acionados só depois das cadeias principais dos dois provedores."""
    principais = set(listar_modelos_fallback_groq())
    modelos_config = getattr(settings, "GROQ_RESERVA_MODELS", GROQ_RESERVA_MODELS)
    candidatos: list[str] = []
    for modelo in modelos_config:
        limpo = str(modelo).strip()
        if (
            _modelo_groq_elegivel(limpo)
            and limpo not in principais
            and limpo not in candidatos
        ):
            candidatos.append(limpo)
    return candidatos


def listar_modelos_gemini() -> list[str]:
    """Modelo Gemini principal (GEMINI_MODEL) seguido dos modelos de reserva."""
    reservas = getattr(settings, "GEMINI_FALLBACK_MODELS", GEMINI_RESERVA_MODELS)
    candidatos: list[str] = []
    for modelo in (settings.GEMINI_MODEL, *reservas):
        limpo = str(modelo).strip()
        if limpo and limpo not in candidatos:
            candidatos.append(limpo)
    return candidatos


def _obter_max_tokens_groq(modelo: str) -> int:
    if "qwen" in modelo.strip().lower():
        return 4096
    return 8192


def extrair_codigo_status(exc: Exception) -> int | None:
    for attr in ("code", "status_code"):
        valor = getattr(exc, attr, None)
        if isinstance(valor, int):
            return valor
    return None


def _eh_requisicao_grande_demais(exc: Exception) -> bool:
    """413 da Groq: a requisição sozinha passa do limite por minuto do modelo.

    Repetir no mesmo modelo nunca funciona, mas requisições menores continuam
    cabendo nele: o certo é pular para o próximo modelo sem abrir cooldown.
    """
    if extrair_codigo_status(exc) == 413:
        return True
    texto = str(exc).upper()
    marcadores = (
        "REQUEST TOO LARGE",
        "REDUCE YOUR MESSAGE SIZE",
        "REQUEST ENTITY TOO LARGE",
        "PAYLOAD TOO LARGE",
    )
    return any(marcador in texto for marcador in marcadores)


def _eh_modelo_inexistente(exc: Exception) -> bool:
    if isinstance(exc, NotFoundError) or extrair_codigo_status(exc) == 404:
        return True
    if isinstance(exc, ValueError):
        return False
    texto = str(exc).upper()
    if "MODEL_NOT_FOUND" in texto or "MODEL NOT FOUND" in texto:
        return True
    marcadores = ("DOES NOT EXIST", "DECOMMISSIONED", "IS NOT FOUND")
    return "MODEL" in texto and any(marcador in texto for marcador in marcadores)


def _eh_erro_cota_429(exc: Exception) -> bool:
    if isinstance(exc, ValueError):
        # JSON/validação inválidos nunca são cota, mesmo citando números como 429
        return False
    if extrair_codigo_status(exc) == 429:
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
    if isinstance(exc, ValueError):
        return False
    if (
        _eh_erro_cota_429(exc)
        or _eh_requisicao_grande_demais(exc)
        or _eh_modelo_inexistente(exc)
    ):
        return False

    codigo = extrair_codigo_status(exc)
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


def registrar_falha_modelo(chave: str, exc: Exception) -> str:
    """Classifica a falha de um modelo e ajusta o circuit breaker conforme o tipo.

    - 413 (requisição maior que o limite por minuto): pula o modelo nesta
      chamada, sem cooldown.
    - 404: modelo inexistente/descontinuado, fora da cadeia por 1 hora.
    - 429: cooldown pelo prazo informado pelo provedor.
    - 5xx/timeout: cooldown curto para não insistir num modelo sobrecarregado.
    """
    if _eh_requisicao_grande_demais(exc):
        logger.warning(
            "'%s' recusou a requisição por exceder o limite por minuto do modelo; "
            "seguindo para o próximo modelo da cadeia: %s",
            chave,
            exc,
        )
        return FALHA_REQUISICAO_GRANDE
    if _eh_modelo_inexistente(exc):
        _abrir_circuit_breaker(
            chave,
            exc,
            cooldown=COOLDOWN_MODELO_INEXISTENTE_SEGUNDOS,
            motivo="modelo inexistente ou descontinuado (404)",
        )
        return FALHA_MODELO_INEXISTENTE
    if _eh_erro_cota_429(exc):
        _abrir_circuit_breaker(chave, exc)
        return FALHA_COTA
    if _eh_erro_transitorio_retentavel(exc):
        _abrir_circuit_breaker(
            chave,
            exc,
            cooldown=COOLDOWN_SOBRECARGA_SEGUNDOS,
            motivo="sobrecarga ou instabilidade temporária",
        )
        return FALHA_SOBRECARGA
    logger.warning(
        "Falha em '%s' (resposta inválida ou erro de requisição): %s",
        chave,
        exc,
    )
    return FALHA_DESCONHECIDA


def executar_em_cascata(
    opcoes: Sequence[tuple[str, Callable[[], R]]],
    *,
    espera_maxima_segundos: float | None = None,
    mensagem_indisponivel: str = MENSAGEM_IA_SOBRECARREGADA,
    mensagem_resposta_invalida: str = MENSAGEM_IA_RESPOSTA_INVALIDA,
    propagar_falhas_desconhecidas: bool = False,
) -> R:
    """Executa as opções (chave do modelo, chamada) em ordem até uma responder.

    Pula modelos em cooldown e os que não servem para esta requisição (413/404).
    Se todos falharem por limite de uso ou sobrecarga, aguarda o primeiro
    modelo ser liberado e faz nova rodada, sem passar de `espera_maxima_segundos`
    (padrão: LLM_ESPERA_MAXIMA_SEGUNDOS). Esgotadas as alternativas, lança
    ServicoIAIndisponivelError, que a API devolve como HTTP 503.
    """
    if not opcoes:
        raise RuntimeError("Nenhum modelo de IA configurado para esta etapa.")

    orcamento = (
        float(getattr(settings, "LLM_ESPERA_MAXIMA_SEGUNDOS", 40))
        if espera_maxima_segundos is None
        else float(espera_maxima_segundos)
    )
    prazo = time.monotonic() + max(0.0, orcamento)
    descartados: set[str] = set()
    ultimo_erro: Exception | None = None
    houve_indisponibilidade = False

    for rodada in range(1, MAX_RODADAS_LLM + 1):
        for chave, executar in opcoes:
            if chave in descartados:
                continue
            if _circuito_esta_aberto(chave):
                houve_indisponibilidade = True
                continue
            try:
                resultado = executar()
            except Exception as exc:
                ultimo_erro = exc
                tipo_falha = registrar_falha_modelo(chave, exc)
                if (
                    tipo_falha == FALHA_DESCONHECIDA
                    and propagar_falhas_desconhecidas
                ):
                    raise
                if tipo_falha in (FALHA_REQUISICAO_GRANDE, FALHA_MODELO_INEXISTENTE):
                    descartados.add(chave)
                if tipo_falha in (FALHA_COTA, FALHA_SOBRECARGA, FALHA_REQUISICAO_GRANDE):
                    houve_indisponibilidade = True
                continue

            if rodada > 1:
                logger.info(
                    "'%s' respondeu na rodada %d/%d da cadeia de IA.",
                    chave,
                    rodada,
                    MAX_RODADAS_LLM,
                )
            return resultado

        chaves_ativas = [chave for chave, _ in opcoes if chave not in descartados]
        espera = segundos_ate_liberacao(chaves_ativas)
        restante = prazo - time.monotonic()
        if espera is None or rodada >= MAX_RODADAS_LLM or espera > restante:
            break
        logger.warning(
            "Todos os modelos de IA estão ocupados; nova rodada em %.1fs (%d/%d).",
            espera,
            rodada + 1,
            MAX_RODADAS_LLM,
        )
        time.sleep(espera + 0.05)

    chaves_ativas = [chave for chave, _ in opcoes if chave not in descartados]
    tentar_novamente_em = segundos_ate_liberacao(chaves_ativas)
    mensagem = (
        mensagem_indisponivel if houve_indisponibilidade else mensagem_resposta_invalida
    )
    logger.error("%s Último erro registrado: %s", mensagem, ultimo_erro)
    raise ServicoIAIndisponivelError(
        mensagem, tentar_novamente_em=tentar_novamente_em
    ) from ultimo_erro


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


_CHAVES_MAPA_DE_SCHEMAS = frozenset(
    {"properties", "$defs", "definitions", "patternProperties"}
)


def _compactar_schema(no: Any) -> Any:
    """Remove ruído do JSON Schema do Pydantic sem perder restrições nem descrições.

    Tira 'title' (repete o nome do campo) e 'default: null', e reescreve
    anyOf[X, null] como type [X, "null"]. No schema da anamnese isso corta
    cerca de metade dos tokens enviados à Groq, aliviando o limite por minuto.
    """
    if isinstance(no, list):
        return [_compactar_schema(item) for item in no]
    if not isinstance(no, dict):
        return no

    compacto: dict[str, Any] = {}
    for chave, valor in no.items():
        if chave == "title" and isinstance(valor, str):
            continue
        if chave == "default" and valor is None:
            continue
        if chave in _CHAVES_MAPA_DE_SCHEMAS and isinstance(valor, dict):
            compacto[chave] = {
                nome: _compactar_schema(subschema) for nome, subschema in valor.items()
            }
        else:
            compacto[chave] = _compactar_schema(valor)

    variantes = compacto.get("anyOf")
    if (
        isinstance(variantes, list)
        and len(variantes) == 2
        and {"type": "null"} in variantes
    ):
        outra = variantes[0] if variantes[1] == {"type": "null"} else variantes[1]
        if (
            isinstance(outra, dict)
            and set(outra) == {"type"}
            and isinstance(outra["type"], str)
        ):
            del compacto["anyOf"]
            compacto["type"] = [outra["type"], "null"]
    return compacto


@lru_cache(maxsize=64)
def _schema_compacto_json(response_schema: type[BaseModel]) -> str:
    return json.dumps(
        _compactar_schema(response_schema.model_json_schema()),
        ensure_ascii=False,
        separators=(",", ":"),
    )


def _montar_prompt_sistema_groq(
    system_instruction: str,
    response_schema: type[BaseModel],
) -> str:
    return (
        f"{system_instruction}\n\n"
        "IMPORTANTE: Responda EXCLUSIVAMENTE com um único objeto JSON compacto em uma única linha "
        "(sem quebras de linha, sem espaços de indentação, sem markdown, sem blocos ```json, "
        "sem tags <think> e sem explicações antes ou depois), "
        "seguindo exatamente este JSON Schema:\n"
        + _schema_compacto_json(response_schema)
    )


def _criar_chamada_groq(
    client_groq: Any,
    modelo: str,
    system_prompt: str,
    user_content: str,
    response_schema: type[T],
    temperature: float,
) -> Callable[[], T]:
    def _executar() -> T:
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

    return _executar


def _criar_chamada_gemini(
    obter_cliente: Callable[[], Any],
    modelo: str,
    config: Any,
    user_content: str,
    response_schema: type[T],
) -> Callable[[], T]:
    def _executar() -> T:
        cliente = obter_cliente()
        for tentativa in range(MAX_TENTATIVAS_GEMINI):
            try:
                response = cliente.models.generate_content(
                    model=modelo,
                    contents=user_content,
                    config=config,
                )
                return _extrair_resposta_gemini(response, response_schema)
            except Exception as exc:
                if (
                    tentativa < MAX_TENTATIVAS_GEMINI - 1
                    and _eh_erro_transitorio_retentavel(exc)
                ):
                    logger.warning(
                        "Gemini '%s' indisponível (tentativa %d/%d): %s. Nova tentativa em %.1fs...",
                        modelo,
                        tentativa + 1,
                        MAX_TENTATIVAS_GEMINI,
                        exc,
                        RETRY_DELAY_SECONDS,
                    )
                    time.sleep(RETRY_DELAY_SECONDS)
                    continue
                raise
        raise AssertionError("inalcançável: o laço sempre retorna ou relança")

    return _executar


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
    espera_maxima_segundos: float | None = None,
) -> T:
    """Gera saída estruturada percorrendo a cadeia de modelos Groq/Gemini.

    Ordem: modelos principais do provedor primário, modelo principal do outro
    provedor e, por último, os modelos de reserva (Gemini e depois Groq).
    """
    ordem = _resolver_ordem_provedores(
        gemini_client=gemini_client,
        groq_client=groq_client,
    )

    principais: dict[str, list[tuple[str, Callable[[], T]]]] = {
        "groq": [],
        "gemini": [],
    }
    reservas: dict[str, list[tuple[str, Callable[[], T]]]] = {
        "groq": [],
        "gemini": [],
    }

    if "groq" in ordem:
        client_groq = obter_groq_client(groq_client)
        system_prompt_groq = _montar_prompt_sistema_groq(
            system_instruction, response_schema
        )

        def _opcao_groq(modelo: str) -> tuple[str, Callable[[], T]]:
            return (
                f"groq:{modelo}",
                _criar_chamada_groq(
                    client_groq,
                    modelo,
                    system_prompt_groq,
                    user_content,
                    response_schema,
                    temperature,
                ),
            )

        principais["groq"] = [_opcao_groq(m) for m in listar_modelos_fallback_groq()]
        reservas["groq"] = [_opcao_groq(m) for m in listar_modelos_reserva_groq()]

    if "gemini" in ordem:
        config_gemini = types.GenerateContentConfig(
            temperature=temperature,
            response_mime_type="application/json",
            response_schema=response_schema,
            system_instruction=system_instruction,
        )
        cliente_gemini_cache: list[Any] = []

        def _obter_cliente_gemini() -> Any:
            if not cliente_gemini_cache:
                cliente_gemini_cache.append(obter_gemini_client(gemini_client))
            return cliente_gemini_cache[0]

        opcoes_gemini = [
            (
                f"gemini:{modelo}",
                _criar_chamada_gemini(
                    _obter_cliente_gemini,
                    modelo,
                    config_gemini,
                    user_content,
                    response_schema,
                ),
            )
            for modelo in listar_modelos_gemini()
        ]
        principais["gemini"] = opcoes_gemini[:1]
        reservas["gemini"] = opcoes_gemini[1:]

    opcoes: list[tuple[str, Callable[[], T]]] = []
    for provedor in ordem:
        opcoes.extend(principais[provedor])
    for provedor in ("gemini", "groq"):
        if provedor in ordem:
            opcoes.extend(reservas[provedor])

    return executar_em_cascata(
        opcoes,
        espera_maxima_segundos=espera_maxima_segundos,
    )
