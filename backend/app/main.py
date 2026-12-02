from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

import app.models  # noqa: F401 - garante registro das tabelas no Base.metadata
from app.config import settings
from app.database import Base, engine
from app.routers.consultas import rag_router, router as consultas_router


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(title="Verbis API", version="0.1.0", lifespan=lifespan)

allowed_origins = list(
    dict.fromkeys(
        [
            settings.FRONTEND_URL,
            "http://localhost:5173",
            "http://127.0.0.1:5173",
        ]
    )
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.include_router(consultas_router)
app.include_router(rag_router)


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok", "ambiente": settings.AMBIENTE}
