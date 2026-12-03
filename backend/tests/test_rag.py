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
    normalizar_metadados_clinicos,
    sugerir_itens_autocomplete,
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


def test_normalizar_metadados_clinicos_todas_fontes() -> None:
    # 1. ROI_ANS com linha de Excel sem DUT -> ("ROI", "RN 465/2021")
    fonte_roi, cod_roi = normalizar_metadados_clinicos(
        fonte="ROI_ANS — anexo_i_rol_2021rn_465-2021_rn683-2026 (1).xlsx",
        referencia="Anexo I_Rol de Procedimentos - Linha 66",
        conteudo="PROCEDIMENTO: ACONSELHAMENTO GENÉTICO | AMB: AMB | SUBGRUPO: CONSULTAS",
    )
    assert (fonte_roi, cod_roi) == ("ROI", "RN 465/2021")

    # 2. ROI_ANS com DUT -> ("ROI", "DUT 64")
    fonte_roi_dut, cod_roi_dut = normalizar_metadados_clinicos(
        fonte="ROI_ANS",
        arquivo="anexo_i_rol_2021rn_465-2021_rn683-2026 (1).xlsx",
        referencia="Anexo I_Rol de Procedimentos - Linha 7",
        conteudo="PROCEDIMENTO: HOSPITAL-DIA PSIQUIÁTRICO | DUT: 64 | HCO: HCO",
    )
    assert (fonte_roi_dut, cod_roi_dut) == ("ROI", "DUT 64")

    # 3. PCDT com Página/Linha e CID-10 C82.0 -> ("PCDT", "CID-10: C82.0")
    fonte_pcdt, cod_pcdt = normalizar_metadados_clinicos(
        fonte="PCDT — Medicamentos_CID_PCDT_Atual_26_10_2026.xlsx",
        referencia="Página1 - Linha 4491",
        conteudo=(
            "Formato: PCDT | Diretriz: Linfoma Folicular | Código da CID-10: C82.0 | "
            "Medicamento: Rituximabe 500 mg"
        ),
    )
    assert (fonte_pcdt, cod_pcdt) == ("PCDT", "CID-10: C82.0")

    # 4. PCDT sem código numérico -> ("PCDT", "Protocolo MS")
    fonte_pcdt_fb, cod_pcdt_fb = normalizar_metadados_clinicos(
        fonte="PCDT",
        arquivo="PCDT.xlsx",
        referencia="PCDT - Linha 2",
        conteudo="Nome: Acidentes Escorpiônicos | Status: Conitec | Tipo: PCDT",
    )
    assert (fonte_pcdt_fb, cod_pcdt_fb) == ("PCDT", "Protocolo MS")

    # 5. SIGTAP código direto -> ("SIGTAP", "202031209")
    fonte_sigtap, cod_sigtap = normalizar_metadados_clinicos(
        fonte="SIGTAP",
        referencia="202031209",
    )
    assert (fonte_sigtap, cod_sigtap) == ("SIGTAP", "202031209")

    # 6. SIGTAP planilha de mapeamento -> extrai Código Sigtap Final
    fonte_sigtap_map, cod_sigtap_map = normalizar_metadados_clinicos(
        fonte="SIGTAP",
        arquivo="MAPEAMENTO TUSS x SIGTAP  2017 04.xlsx",
        referencia="Mapeamento ativos - 10101012",
        conteudo=(
            "Código TUSS: 10101012 | Termo TUSS: Consulta em consultório | "
            "Código Sigtap Final: 0301010013 | Procedimento Sigtap Final: CONSULTA"
        ),
    )
    assert (fonte_sigtap_map, cod_sigtap_map) == ("SIGTAP", "0301010013")

    # 7. TUSS código direto -> ("TUSS", "40101010")
    fonte_tuss, cod_tuss = normalizar_metadados_clinicos(
        fonte="TUSS",
        referencia="40101010",
    )
    assert (fonte_tuss, cod_tuss) == ("TUSS", "40101010")


def test_autocomplete_retorna_sigla_limpa_e_nome_medicamento(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "indice_autocomplete.db"
    conn = sqlite3.connect(str(db_path))
    try:
        conn.execute(
            "CREATE VIRTUAL TABLE documentos_fts USING fts5(fonte, arquivo, referencia, conteudo);"
        )
        conn.execute(
            "INSERT INTO documentos_fts VALUES (?, ?, ?, ?)",
            (
                "PCDT",
                "Medicamentos_CID_PCDT_Atual_26_10_2026.xlsx",
                "Página1 - Linha 4491",
                (
                    "Formato: PCDT | Diretriz: Linfoma Folicular | "
                    "Código da CID-10: C82.0 | Medicamento: Rituximabe solução injetável 500 mg"
                ),
            ),
        )
        conn.execute(
            "INSERT INTO documentos_fts VALUES (?, ?, ?, ?)",
            (
                "ROI_ANS",
                "anexo_i_rol_2021rn_465-2021_rn683-2026 (1).xlsx",
                "Anexo I_Rol de Procedimentos - Linha 66",
                "PROCEDIMENTO: ELETROCARDIOGRAMA CONVENCIONAL DE 12 DERIVAÇÕES | AMB: AMB",
            ),
        )
        conn.commit()
    finally:
        conn.close()

    meds = sugerir_itens_autocomplete(
        "rituximabe", limite=5, tipo="MEDICAMENTO", db_path=db_path
    )
    assert len(meds) == 1
    assert meds[0].nome == "Rituximabe solução injetável 500 mg"
    assert meds[0].tipo == "MEDICAMENTO"
    assert meds[0].fonte_diretriz == "PCDT"
    assert meds[0].codigo_referencia == "CID-10: C82.0"

    exames = sugerir_itens_autocomplete(
        "eletrocardiograma", limite=5, tipo="EXAME", db_path=db_path
    )
    assert len(exames) == 1
    assert exames[0].fonte_diretriz == "ROI"
    assert exames[0].codigo_referencia == "RN 465/2021"

