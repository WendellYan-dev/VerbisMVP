"""Configuração de produção (Task 30): PostgreSQL, CORS e migração idempotente."""

from pathlib import Path

import pytest
from sqlalchemy import create_engine, inspect, text

from app.config import Settings, normalizar_origem, separar_origens
from app.database import (
    init_db,
    montar_argumentos_engine,
    normalizar_database_url,
)


@pytest.mark.parametrize(
    ("url", "esperada"),
    [
        (
            "postgres://usuario:senha@ep-verbis.us-east-1.aws.neon.tech/verbis?sslmode=require",
            "postgresql+psycopg2://usuario:senha@ep-verbis.us-east-1.aws.neon.tech/verbis?sslmode=require",
        ),
        (
            "  postgresql://postgres:senha@db.exemplo.supabase.co:5432/postgres  ",
            "postgresql+psycopg2://postgres:senha@db.exemplo.supabase.co:5432/postgres",
        ),
        (
            "postgresql+psycopg://u:s@host/verbis",
            "postgresql+psycopg://u:s@host/verbis",
        ),
        ("sqlite:///./verbis.db", "sqlite:///./verbis.db"),
    ],
)
def test_database_url_usa_psycopg2_e_aceita_prefixo_legado(
    url: str, esperada: str
) -> None:
    assert normalizar_database_url(url) == esperada


def test_check_same_thread_somente_no_sqlite() -> None:
    assert montar_argumentos_engine("sqlite:///./verbis.db") == {
        "connect_args": {"check_same_thread": False}
    }
    assert montar_argumentos_engine("postgresql://u:s@host/verbis") == {
        "pool_pre_ping": True
    }


def test_allowed_origins_por_virgula_sem_espacos_nem_barra_final() -> None:
    config = Settings(
        FRONTEND_URL="http://localhost:5173",
        ALLOWED_ORIGINS=(
            " https://verbis.vercel.app/ ,https://verbis-git-main.vercel.app,, "
            "http://localhost:5173/ "
        ),
    )

    assert config.origens_cors == [
        "http://localhost:5173",
        "https://verbis.vercel.app",
        "https://verbis-git-main.vercel.app",
        "http://127.0.0.1:5173",
    ]


def test_allowed_origins_aceita_lista_json_e_valor_entre_aspas() -> None:
    assert separar_origens('["https://verbis.vercel.app/", "https://app.exemplo.com"]') == [
        "https://verbis.vercel.app",
        "https://app.exemplo.com",
    ]
    assert normalizar_origem(' "https://verbis.vercel.app/" ') == "https://verbis.vercel.app"
    assert separar_origens("") == []


def test_init_db_migra_tabela_antiga_via_inspect_de_forma_idempotente(
    tmp_path: Path,
) -> None:
    engine_legado = create_engine(f"sqlite:///{tmp_path / 'legado.db'}")
    try:
        with engine_legado.begin() as conn:
            conn.execute(
                text(
                    """
                    CREATE TABLE consultas (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        uuid VARCHAR NOT NULL UNIQUE,
                        status VARCHAR NOT NULL,
                        paciente_nome VARCHAR NOT NULL,
                        paciente_whatsapp VARCHAR NOT NULL,
                        consentimento_lgpd BOOLEAN NOT NULL,
                        criado_em DATETIME,
                        expira_em DATETIME,
                        transcricao_json JSON NOT NULL,
                        anamnese_json JSON NOT NULL,
                        perguntas_sugeridas_json JSON NOT NULL,
                        sugestoes_aprovadas_json JSON NOT NULL,
                        sugestoes_bloqueadas_json JSON NOT NULL,
                        documento_paciente_json JSON NOT NULL
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    INSERT INTO consultas (
                        uuid, status, paciente_nome, paciente_whatsapp, consentimento_lgpd,
                        transcricao_json, anamnese_json, perguntas_sugeridas_json,
                        sugestoes_aprovadas_json, sugestoes_bloqueadas_json, documento_paciente_json
                    ) VALUES (
                        'uuid-legado', 'APROVADA', 'Paciente Antigo', '5579999999999', 1,
                        '{}', '{}', '[]', '[]', '[]', '{}'
                    )
                    """
                )
            )

        init_db(engine_legado)
        init_db(engine_legado)

        inspetor = inspect(engine_legado)
        colunas = {c["name"] for c in inspetor.get_columns("consultas")}
        indices = {i["name"] for i in inspetor.get_indexes("consultas")}
        assert {"paciente_cpf", "acessibilidade_libras"} <= colunas
        assert "ix_consultas_paciente_cpf" in indices

        with engine_legado.connect() as conn:
            registro = conn.execute(
                text(
                    "SELECT paciente_cpf, acessibilidade_libras FROM consultas "
                    "WHERE uuid = 'uuid-legado'"
                )
            ).one()
        assert registro[0] is None
        assert registro[1] == 0
    finally:
        engine_legado.dispose()
