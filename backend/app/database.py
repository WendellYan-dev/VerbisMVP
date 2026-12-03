from collections.abc import Generator
from typing import Any

from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.orm import Session, declarative_base, sessionmaker

from app.config import settings


def normalizar_database_url(url: str) -> str:
    """Fixa o driver psycopg2 nas URLs do PostgreSQL sem driver explícito.

    Aceita o prefixo legado "postgres://" (Neon, Supabase, Render, Heroku).
    Sem o "+psycopg2", versões novas do SQLAlchemy escolhem o driver psycopg 3,
    que não está no requirements.txt. Um driver já informado na URL é mantido.
    """
    limpa = (url or "").strip()
    for prefixo in ("postgres://", "postgresql://"):
        if limpa.startswith(prefixo):
            return "postgresql+psycopg2://" + limpa[len(prefixo) :]
    return limpa


def montar_argumentos_engine(url: str) -> dict[str, Any]:
    """check_same_thread só existe no SQLite (uso entre threads do FastAPI).

    No PostgreSQL, pool_pre_ping testa a conexão antes de usá-la: Neon e
    Supabase encerram conexões ociosas e o primeiro acesso falharia.
    """
    if url.startswith("sqlite"):
        return {"connect_args": {"check_same_thread": False}}
    return {"pool_pre_ping": True}


DATABASE_URL = normalizar_database_url(settings.DATABASE_URL)

engine = create_engine(DATABASE_URL, **montar_argumentos_engine(DATABASE_URL))

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def _migrar_colunas_consultas(target_engine: Engine) -> None:
    """Adiciona, de forma idempotente, colunas criadas depois da tabela original.

    Usa sqlalchemy.inspect (e não PRAGMA) para funcionar em SQLite e PostgreSQL.
    """
    inspetor = inspect(target_engine)
    if not inspetor.has_table("consultas"):
        return

    colunas = {coluna["name"] for coluna in inspetor.get_columns("consultas")}
    indices = {indice["name"] for indice in inspetor.get_indexes("consultas")}

    with target_engine.begin() as conn:
        if "paciente_cpf" not in colunas:
            conn.execute(
                text("ALTER TABLE consultas ADD COLUMN paciente_cpf VARCHAR(11)")
            )
        if "acessibilidade_libras" not in colunas:
            conn.execute(
                text(
                    "ALTER TABLE consultas ADD COLUMN acessibilidade_libras "
                    "BOOLEAN NOT NULL DEFAULT FALSE"
                )
            )
        if "ix_consultas_paciente_cpf" not in indices:
            conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_consultas_paciente_cpf "
                    "ON consultas (paciente_cpf)"
                )
            )


def init_db(bind_engine: Engine | None = None) -> None:
    import app.models  # noqa: F401

    target_engine = bind_engine or engine
    Base.metadata.create_all(bind=target_engine)
    _migrar_colunas_consultas(target_engine)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
