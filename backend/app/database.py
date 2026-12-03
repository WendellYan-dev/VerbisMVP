from collections.abc import Generator

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.orm import Session, declarative_base, sessionmaker

from app.config import settings

connect_args = (
    {"check_same_thread": False}
    if settings.DATABASE_URL.startswith("sqlite")
    else {}
)

engine = create_engine(settings.DATABASE_URL, connect_args=connect_args)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def init_db(bind_engine: Engine | None = None) -> None:
    import app.models  # noqa: F401

    target_engine = bind_engine or engine
    Base.metadata.create_all(bind=target_engine)

    if target_engine.dialect.name == "sqlite":
        with target_engine.begin() as conn:
            colunas = {
                row[1]
                for row in conn.execute(text("PRAGMA table_info(consultas)")).fetchall()
            }
            if colunas and "paciente_cpf" not in colunas:
                conn.execute(
                    text("ALTER TABLE consultas ADD COLUMN paciente_cpf VARCHAR(11)")
                )
            if colunas and "acessibilidade_libras" not in colunas:
                conn.execute(
                    text(
                        "ALTER TABLE consultas ADD COLUMN acessibilidade_libras "
                        "BOOLEAN NOT NULL DEFAULT 0"
                    )
                )
            if colunas:
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_consultas_paciente_cpf "
                        "ON consultas (paciente_cpf)"
                    )
                )


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
