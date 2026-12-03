import csv
import io
import json
import re
import sqlite3
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

from pypdf import PdfReader

from app.services.rag_service import normalizar_metadados_clinicos

DATA_DIR = Path(__file__).resolve().parents[1] / "data"
DEFAULT_RAW_DIR = DATA_DIR / "raw"
DEFAULT_DB_PATH = DATA_DIR / "indice_clinico.db"

FONTES_PADRAO = ("PCDT", "SIGTAP", "TUSS", "ROI", "NICE")
EXTENSOES_SUPORTADAS = {".pdf", ".csv", ".json", ".txt", ".md", ".xlsx"}
PADRAO_CODIGO = re.compile(r"^[A-Za-z0-9][A-Za-z0-9.\-_/]{1,39}$")


def _ler_texto_resiliente(path: Path) -> str:
    raw_bytes = path.read_bytes()
    for encoding in ("utf-8-sig", "utf-8", "latin-1"):
        try:
            return raw_bytes.decode(encoding)
        except UnicodeDecodeError:
            continue
    return raw_bytes.decode("latin-1", errors="replace")


def _limpar_espacos(texto: str) -> str:
    return re.sub(r"\s+", " ", texto).strip()


def _quebrar_em_chunks(
    texto: str, tamanho: int = 800, overlap: int = 150
) -> list[str]:
    limpo = _limpar_espacos(texto)
    if not limpo:
        return []
    if len(limpo) <= tamanho:
        return [limpo]

    chunks: list[str] = []
    inicio = 0
    passo = max(1, tamanho - overlap)
    total = len(limpo)

    while inicio < total:
        fim = min(total, inicio + tamanho)
        trecho = limpo[inicio:fim].strip()
        if trecho:
            chunks.append(trecho)
        if fim >= total:
            break
        inicio += passo

    return chunks


def _parece_codigo(valor: str) -> bool:
    limpo = valor.strip()
    if not limpo or len(limpo) > 40:
        return False
    return bool(PADRAO_CODIGO.match(limpo)) and any(ch.isdigit() for ch in limpo)


def _extrair_pdf(path: Path) -> list[tuple[str, str]]:
    registros: list[tuple[str, str]] = []
    reader = PdfReader(str(path))
    for num_pagina, page in enumerate(reader.pages, start=1):
        texto = page.extract_text() or ""
        for chunk in _quebrar_em_chunks(texto, tamanho=800, overlap=150):
            registros.append((f"Página {num_pagina}", chunk))
    return registros


def _extrair_csv(path: Path) -> list[tuple[str, str]]:
    registros: list[tuple[str, str]] = []
    conteudo_texto = _ler_texto_resiliente(path)
    if not conteudo_texto.strip():
        return registros

    amostra = "\n".join(conteudo_texto.splitlines()[:20])
    delimitador = ";"
    try:
        dialect = csv.Sniffer().sniff(amostra, delimiters=";,")
        delimitador = dialect.delimiter
    except csv.Error:
        delimitador = ";"

    leitor = csv.reader(io.StringIO(conteudo_texto), delimiter=delimitador)
    cabecalho: list[str] | None = None

    for num_linha, linha in enumerate(leitor, start=1):
        valores = [_limpar_espacos(c) for c in linha]
        if not any(valores):
            continue

        if cabecalho is None:
            cabecalho = [
                col if col else f"Coluna_{idx + 1}"
                for idx, col in enumerate(valores)
            ]
            continue

        partes: list[str] = []
        for idx, valor in enumerate(valores):
            if not valor:
                continue
            nome_col = cabecalho[idx] if idx < len(cabecalho) else f"Coluna_{idx + 1}"
            partes.append(f"{nome_col}: {valor}")

        if not partes:
            continue

        primeiro_valor = next((v for v in valores if v), "")
        referencia = (
            primeiro_valor if _parece_codigo(primeiro_valor) else f"Linha {num_linha}"
        )
        registros.append((referencia, " | ".join(partes)))

    return registros


def _serializar_dict_legivel(item: dict[str, Any]) -> str:
    partes: list[str] = []
    for chave, valor in item.items():
        if valor is None:
            continue
        if isinstance(valor, (list, dict)):
            valor_str = json.dumps(valor, ensure_ascii=False)
        else:
            valor_str = _limpar_espacos(str(valor))
        if valor_str:
            partes.append(f"{chave}: {valor_str}")
    return " | ".join(partes)


def _inferir_referencia_dict(item: dict[str, Any], padrao: str) -> str:
    for chave in ("codigo_referencia", "codigo", "id", "referencia", "titulo", "nome"):
        valor = item.get(chave)
        if valor is not None and str(valor).strip():
            return _limpar_espacos(str(valor))[:80]
    return padrao


def _extrair_json(path: Path) -> list[tuple[str, str]]:
    registros: list[tuple[str, str]] = []
    dados = json.loads(_ler_texto_resiliente(path))

    if isinstance(dados, list):
        for idx, item in enumerate(dados, start=1):
            if isinstance(item, dict):
                conteudo = _serializar_dict_legivel(item)
                referencia = _inferir_referencia_dict(item, f"Registro {idx}")
            else:
                conteudo = _limpar_espacos(str(item))
                referencia = f"Registro {idx}"
            if conteudo:
                registros.append((referencia, conteudo))
    elif isinstance(dados, dict):
        for chave, valor in dados.items():
            if isinstance(valor, list):
                for idx, item in enumerate(valor, start=1):
                    if isinstance(item, dict):
                        conteudo = _serializar_dict_legivel(item)
                        referencia = _inferir_referencia_dict(
                            item, f"{chave} #{idx}"
                        )
                    else:
                        conteudo = _limpar_espacos(str(item))
                        referencia = f"{chave} #{idx}"
                    if conteudo:
                        registros.append((referencia, conteudo))
            elif isinstance(valor, dict):
                conteudo = _serializar_dict_legivel(valor)
                if conteudo:
                    registros.append((str(chave), conteudo))
            else:
                conteudo = _limpar_espacos(f"{chave}: {valor}")
                if conteudo:
                    registros.append((str(chave), conteudo))

    return registros


def _extrair_texto_plano(path: Path) -> list[tuple[str, str]]:
    registros: list[tuple[str, str]] = []
    texto = _ler_texto_resiliente(path)
    for idx, chunk in enumerate(
        _quebrar_em_chunks(texto, tamanho=800, overlap=150), start=1
    ):
        registros.append((f"Trecho {idx}", chunk))
    return registros


def _col_ref_para_indice(ref: str) -> int:
    letras = "".join(ch for ch in ref if ch.isalpha()).upper()
    indice = 0
    for ch in letras:
        indice = indice * 26 + (ord(ch) - ord("A") + 1)
    return max(0, indice - 1)


def _extrair_xlsx(path: Path) -> list[tuple[str, str]]:
    registros: list[tuple[str, str]] = []
    ns_main = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    ns_rel = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"

    with zipfile.ZipFile(path, "r") as zf:
        nomes = set(zf.namelist())

        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in nomes:
            root_ss = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root_ss.findall(f"{ns_main}si"):
                textos = [t.text or "" for t in si.iter(f"{ns_main}t")]
                shared_strings.append("".join(textos))

        rels_map: dict[str, str] = {}
        if "xl/_rels/workbook.xml.rels" in nomes:
            root_rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
            for rel in root_rels:
                rel_id = rel.attrib.get("Id")
                target = rel.attrib.get("Target")
                if rel_id and target:
                    target_norm = target.lstrip("/")
                    if not target_norm.startswith("xl/"):
                        target_norm = f"xl/{target_norm}"
                    rels_map[rel_id] = target_norm

        sheets: list[tuple[str, str]] = []
        if "xl/workbook.xml" in nomes:
            root_wb = ET.fromstring(zf.read("xl/workbook.xml"))
            for sheet in root_wb.iter(f"{ns_main}sheet"):
                nome_aba = sheet.attrib.get("name", "Planilha")
                rid = sheet.attrib.get(f"{ns_rel}id", "")
                alvo = rels_map.get(rid)
                if alvo and alvo in nomes:
                    sheets.append((nome_aba, alvo))

        if not sheets:
            for nome in sorted(nomes):
                if nome.startswith("xl/worksheets/sheet") and nome.endswith(".xml"):
                    sheets.append((Path(nome).stem, nome))

        for nome_aba, sheet_path in sheets:
            root_sheet = ET.fromstring(zf.read(sheet_path))
            cabecalho: list[str] | None = None

            for row_num, row in enumerate(root_sheet.iter(f"{ns_main}row"), start=1):
                celulas: dict[int, str] = {}
                max_col = -1

                for cell in row.findall(f"{ns_main}c"):
                    ref = cell.attrib.get("r", "")
                    col_idx = _col_ref_para_indice(ref) if ref else max_col + 1
                    cell_type = cell.attrib.get("t", "")

                    valor = ""
                    if cell_type == "s":
                        v_el = cell.find(f"{ns_main}v")
                        if v_el is not None and v_el.text and v_el.text.isdigit():
                            idx_ss = int(v_el.text)
                            if 0 <= idx_ss < len(shared_strings):
                                valor = shared_strings[idx_ss]
                    elif cell_type == "inlineStr":
                        textos = [t.text or "" for t in cell.iter(f"{ns_main}t")]
                        valor = "".join(textos)
                    else:
                        v_el = cell.find(f"{ns_main}v")
                        if v_el is not None and v_el.text is not None:
                            valor = v_el.text

                    valor_limpo = _limpar_espacos(valor)
                    if valor_limpo:
                        celulas[col_idx] = valor_limpo
                        if col_idx > max_col:
                            max_col = col_idx

                if not celulas:
                    continue

                if cabecalho is None:
                    if len(celulas) >= 2:
                        cabecalho = [
                            celulas.get(i, f"Coluna_{i + 1}")
                            for i in range(max_col + 1)
                        ]
                    continue

                partes: list[str] = []
                for idx in sorted(celulas.keys()):
                    nome_col = (
                        cabecalho[idx]
                        if idx < len(cabecalho) and cabecalho[idx]
                        else f"Coluna_{idx + 1}"
                    )
                    partes.append(f"{nome_col}: {celulas[idx]}")

                if not partes:
                    continue

                primeiro_valor = celulas[min(celulas.keys())]
                if _parece_codigo(primeiro_valor):
                    referencia = f"{nome_aba} - {primeiro_valor}"
                else:
                    referencia = f"{nome_aba} - Linha {row_num}"
                registros.append((referencia, " | ".join(partes)))

    return registros


def _extrair_registros_arquivo(path: Path) -> list[tuple[str, str]]:
    ext = path.suffix.lower()
    if ext == ".pdf":
        return _extrair_pdf(path)
    if ext == ".csv":
        return _extrair_csv(path)
    if ext == ".json":
        return _extrair_json(path)
    if ext in {".txt", ".md"}:
        return _extrair_texto_plano(path)
    if ext == ".xlsx":
        return _extrair_xlsx(path)
    return []


def ingestar_diretorio(raw_dir: Path, db_path: Path) -> dict[str, Any]:
    raw_dir = Path(raw_dir)
    db_path = Path(db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)

    por_fonte: dict[str, dict[str, int]] = {
        fonte: {"arquivos": 0, "chunks": 0} for fonte in FONTES_PADRAO
    }
    arquivos_processados = 0
    chunks_indexados = 0

    conn = sqlite3.connect(str(db_path))
    try:
        cursor = conn.cursor()
        cursor.execute("DROP TABLE IF EXISTS documentos_fts;")
        cursor.execute(
            """
            CREATE VIRTUAL TABLE documentos_fts USING fts5(
                fonte,
                arquivo,
                referencia,
                conteudo,
                tokenize='unicode61 remove_diacritics 2'
            );
            """
        )

        if raw_dir.exists():
            arquivos = sorted(p for p in raw_dir.rglob("*") if p.is_file())
            for arquivo_path in arquivos:
                rel_path = arquivo_path.relative_to(raw_dir)
                if any(parte.startswith(".") for parte in rel_path.parts):
                    continue
                if arquivo_path.name == ".gitkeep":
                    continue
                if arquivo_path.suffix.lower() not in EXTENSOES_SUPORTADAS:
                    continue

                fonte_bruta = (
                    rel_path.parts[0].upper()
                    if len(rel_path.parts) > 1
                    else "GERAL"
                )
                fonte_norm_arquivo, _ = normalizar_metadados_clinicos(
                    fonte=fonte_bruta,
                    arquivo=arquivo_path.name,
                )
                if fonte_norm_arquivo not in por_fonte:
                    por_fonte[fonte_norm_arquivo] = {"arquivos": 0, "chunks": 0}

                registros = _extrair_registros_arquivo(arquivo_path)
                if registros:
                    linhas_para_inserir: list[tuple[str, str, str, str]] = []
                    for referencia_bruta, conteudo in registros:
                        fonte_norm, ref_norm = normalizar_metadados_clinicos(
                            fonte=fonte_bruta,
                            arquivo=arquivo_path.name,
                            referencia=referencia_bruta,
                            conteudo=conteudo,
                        )
                        linhas_para_inserir.append(
                            (fonte_norm, arquivo_path.name, ref_norm, conteudo)
                        )
                    cursor.executemany(
                        """
                        INSERT INTO documentos_fts (fonte, arquivo, referencia, conteudo)
                        VALUES (?, ?, ?, ?);
                        """,
                        linhas_para_inserir,
                    )

                arquivos_processados += 1
                qtd_chunks = len(registros)
                chunks_indexados += qtd_chunks
                por_fonte[fonte_norm_arquivo]["arquivos"] += 1
                por_fonte[fonte_norm_arquivo]["chunks"] += qtd_chunks

        conn.commit()
    finally:
        conn.close()

    return {
        "arquivos_processados": arquivos_processados,
        "chunks_indexados": chunks_indexados,
        "por_fonte": por_fonte,
    }


if __name__ == "__main__":
    resumo = ingestar_diretorio(DEFAULT_RAW_DIR, DEFAULT_DB_PATH)
    print("=== Ingestão de Bases Clínicas (SQLite FTS5) ===")
    print(f"Diretório origem : {DEFAULT_RAW_DIR}")
    print(f"Banco gerado     : {DEFAULT_DB_PATH}")
    print(f"Total arquivos   : {resumo['arquivos_processados']}")
    print(f"Total chunks     : {resumo['chunks_indexados']}")
    print("--- Detalhamento por fonte ---")
    for fonte, stats in resumo["por_fonte"].items():
        print(
            f"  {fonte:<8} -> {stats['arquivos']} arquivo(s), {stats['chunks']} chunk(s)"
        )
