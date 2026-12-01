import json
import shutil
import sqlite3
from pathlib import Path

from app.schemas import TranscricaoDiarizada
from app.scripts.ingestar_bases import ingestar_diretorio
from app.services.rag_service import (
    _montar_query_fts5,
    buscar_evidencias,
    expandir_termos_clinicos,
)

TESTS_DIR = Path(__file__).resolve().parent
FIXTURE_PROTOCOLO = TESTS_DIR / "fixtures" / "protocolo_teste.json"
CONSULTAS_SIMULADAS_PATH = (
    TESTS_DIR.parent / "app" / "data" / "consultas_simuladas.json"
)


def test_ingestao_e_busca_fts5(tmp_path: Path) -> None:
    raw_dir = tmp_path / "raw"
    pcdt_dir = raw_dir / "pcdt"
    pcdt_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy(FIXTURE_PROTOCOLO, pcdt_dir / "protocolo_teste.json")

    db_path = tmp_path / "indice_teste.db"
    resumo = ingestar_diretorio(raw_dir=raw_dir, db_path=db_path)

    assert resumo["arquivos_processados"] == 1
    assert resumo["chunks_indexados"] == 3
    assert resumo["por_fonte"]["PCDT"]["arquivos"] == 1
    assert resumo["por_fonte"]["PCDT"]["chunks"] == 3

    evidencias = buscar_evidencias(
        ["dor torácica", "eletrocardiograma"], limite=5, db_path=db_path
    )

    assert len(evidencias) >= 1
    assert evidencias[0].fonte == "PCDT"
    assert evidencias[0].arquivo == "protocolo_teste.json"
    assert "02.11.02.003-6" in evidencias[0].conteudo


def test_busca_banco_inexistente_retorna_vazio(tmp_path: Path) -> None:
    resultado = buscar_evidencias(
        ["febre"], db_path=tmp_path / "nao_existe.db"
    )
    assert resultado == []


def test_consultas_simuladas_json_valido() -> None:
    assert CONSULTAS_SIMULADAS_PATH.exists()

    casos = json.loads(CONSULTAS_SIMULADAS_PATH.read_text(encoding="utf-8"))
    assert isinstance(casos, list)
    assert len(casos) == 3

    ids_esperados = {
        "caso_1_dor_toracica",
        "caso_2_hipertensao",
        "caso_3_dengue",
    }
    ids_encontrados = set()

    for caso in casos:
        assert "id" in caso and isinstance(caso["id"], str) and caso["id"]
        assert "titulo" in caso and isinstance(caso["titulo"], str) and caso["titulo"]
        assert (
            "descricao" in caso
            and isinstance(caso["descricao"], str)
            and caso["descricao"]
        )
        assert (
            "paciente_exemplo" in caso
            and isinstance(caso["paciente_exemplo"], str)
            and caso["paciente_exemplo"]
        )
        assert "transcricao" in caso

        transcricao = TranscricaoDiarizada.model_validate(caso["transcricao"])
        assert len(transcricao.segmentos) >= 4
        assert "[MEDICO]:" in transcricao.transcricao_completa
        assert "[PACIENTE]:" in transcricao.transcricao_completa

        ids_encontrados.add(caso["id"])

    assert ids_encontrados == ids_esperados


def test_busca_balanceada_por_fonte_e_expansao_semantica(tmp_path: Path) -> None:
    expandidos = expandir_termos_clinicos(["dor apertada no peito"])
    assert "toracica" in expandidos
    assert "coronariana" in expandidos
    assert "eletrocardiograma" in expandidos
    assert "troponina" in expandidos

    query = _montar_query_fts5(["Estou com dor no peito desde ontem à noite"])
    assert " OR " in query
    assert '"desde"' not in query
    assert '"ontem"' not in query

    db_path = tmp_path / "indice_balanceado.db"
    conn = sqlite3.connect(str(db_path))
    try:
        conn.execute(
            "CREATE VIRTUAL TABLE documentos_fts USING fts5(fonte, arquivo, referencia, conteudo);"
        )
        # 20 linhas de SIGTAP para simular volume desproporcional
        for idx in range(1, 21):
            conn.execute(
                "INSERT INTO documentos_fts VALUES (?, ?, ?, ?)",
                (
                    "SIGTAP",
                    "sigtap.xlsx",
                    f"Mapeamento ativos - 4010{idx:04d}",
                    f"Código TUSS: 4010{idx:04d} | Termo TUSS: Eletrocardiograma e troponina exame {idx}",
                ),
            )
        # 4 linhas de PCDT
        for idx in range(1, 5):
            conn.execute(
                "INSERT INTO documentos_fts VALUES (?, ?, ?, ?)",
                (
                    "PCDT",
                    "pcdt.xlsx",
                    f"Linha {idx}",
                    f"Formato: PCDT | Diretriz: Síndrome Coronariana {idx} | Conduta toracica e cardiovascular",
                ),
            )
        conn.commit()
    finally:
        conn.close()

    evidencias = buscar_evidencias(
        ["dor no peito"], limite=8, db_path=db_path
    )
    assert len(evidencias) == 8
    fontes_pcdt = [ev for ev in evidencias if ev.fonte == "PCDT"]
    fontes_codigos = [ev for ev in evidencias if ev.fonte != "PCDT"]
    assert len(fontes_pcdt) == 4
    assert len(fontes_codigos) == 4
