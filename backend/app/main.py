import logging
import math
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

import app.models  # noqa: F401 - garante registro das tabelas no Base.metadata
from app.config import settings
from app.database import engine, init_db
from app.routers.consultas import rag_router, router as consultas_router
from app.services.llm_service import (
    MENSAGEM_IA_SOBRECARREGADA,
    ServicoIAIndisponivelError,
)

logger = logging.getLogger(__name__)

MENSAGEM_ERRO_INESPERADO = (
    "Erro interno inesperado ao processar a solicitação. Tente novamente; se o "
    "problema continuar, verifique o terminal do backend."
)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    if settings.AMBIENTE.strip().lower() != "local" and engine.dialect.name == "sqlite":
        logger.warning(
            "AMBIENTE=%s usando SQLite: os dados somem a cada novo deploy. "
            "Defina DATABASE_URL com o PostgreSQL (Neon/Supabase).",
            settings.AMBIENTE,
        )
    logger.info(
        "Verbis API pronta (banco: %s; CORS: %s)",
        engine.dialect.name,
        ", ".join(settings.origens_cors),
    )
    yield


def montar_mensagem_servico_ia(exc: ServicoIAIndisponivelError) -> str:
    """Mensagem amigável para o médico, com a estimativa de nova tentativa."""
    base = str(exc).strip() or MENSAGEM_IA_SOBRECARREGADA
    espera = exc.tentar_novamente_em
    if espera is None:
        return f"{base} Tente novamente em instantes."
    if espera <= 90:
        segundos = max(5, math.ceil(espera / 5) * 5)
        return f"{base} Aguarde cerca de {segundos} segundos e tente novamente."
    if espera <= 3600:
        minutos = math.ceil(espera / 60)
        unidade = "minuto" if minutos == 1 else "minutos"
        return f"{base} Tente novamente em cerca de {minutos} {unidade}."
    return (
        f"{base} O limite de uso do provedor foi atingido; tente novamente mais tarde."
    )


app = FastAPI(title="Verbis API", version="0.1.0", lifespan=lifespan)


# Registrado antes do CORSMiddleware para ficar por dentro dele: assim até um
# erro inesperado chega ao navegador como JSON com cabeçalhos CORS, em vez de
# um 500 em texto puro que o frontend só enxerga como "Failed to fetch".
@app.middleware("http")
async def converter_erros_inesperados_em_json(
    request: Request,
    call_next: Callable[[Request], Awaitable[Response]],
) -> Response:
    try:
        return await call_next(request)
    except Exception:  # noqa: BLE001 - última barreira antes do servidor ASGI
        logger.exception(
            "Erro não tratado em %s %s", request.method, request.url.path
        )
        return JSONResponse(
            status_code=500,
            content={"detail": MENSAGEM_ERRO_INESPERADO},
        )


# FRONTEND_URL + ALLOWED_ORIGINS (vírgula, sem barra final) + frontend local
allowed_origins = settings.origens_cors

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(ServicoIAIndisponivelError)
async def servico_ia_indisponivel_handler(
    _request: Request,
    exc: ServicoIAIndisponivelError,
) -> JSONResponse:
    """Cadeia Groq/Gemini esgotada vira 503 com orientação, nunca 500."""
    cabecalhos: dict[str, str] = {}
    if exc.tentar_novamente_em is not None:
        cabecalhos["Retry-After"] = str(max(1, math.ceil(exc.tentar_novamente_em)))
    logger.warning("Serviço de IA indisponível: %s", exc)
    return JSONResponse(
        status_code=503,
        content={"detail": montar_mensagem_servico_ia(exc)},
        headers=cabecalhos,
    )


app.include_router(consultas_router)
app.include_router(rag_router)


@app.get("/health")
def health_check(response: Response) -> dict[str, str]:
    """Status da API e do banco transacional (SQLite local ou PostgreSQL)."""
    resultado = {
        "status": "ok",
        "ambiente": settings.AMBIENTE,
        "banco": "conectado",
        "banco_tipo": engine.dialect.name,
    }
    try:
        with engine.connect() as conexao:
            conexao.execute(text("SELECT 1"))
    except Exception:  # noqa: BLE001 - qualquer falha de conexão derruba o health
        logger.exception("Health check: banco de dados indisponível")
        response.status_code = 503
        resultado["status"] = "degradado"
        resultado["banco"] = "indisponivel"
    return resultado
