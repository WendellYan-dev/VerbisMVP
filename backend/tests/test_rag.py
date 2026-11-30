import json
import shutil
from pathlib import Path

from app.schemas import TranscricaoDiarizada
from app.scripts.ingestar_bases import ingestar_diretorio
from app.services.rag_service import buscar_evidencias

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
