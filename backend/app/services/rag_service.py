import re
import sqlite3
from pathlib import Path

from pydantic import BaseModel

DEFAULT_DB_PATH = Path(__file__).resolve().parents[1] / "data" / "indice_clinico.db"
OPERADORES_FTS5 = {"AND", "OR", "NOT", "NEAR"}
PADRAO_PALAVRAS = re.compile(r"[A-Za-zÀ-ÖØ-öø-ÿ0-9]+")


class EvidenciaClinica(BaseModel):
    fonte: str
    arquivo: str
    referencia: str
    conteudo: str
    score: float


def _montar_query_fts5(termos: list[str]) -> str:
    tokens_unicos: list[str] = []
    vistos: set[str] = set()

    for termo in termos:
        if not termo:
            continue
        for palavra in PADRAO_PALAVRAS.findall(termo):
            if len(palavra) < 3:
                continue
            if palavra.upper() in OPERADORES_FTS5:
                continue
            chave = palavra.lower()
            if chave not in vistos:
                vistos.add(chave)
                tokens_unicos.append(f'"{palavra}"')

    return " OR ".join(tokens_unicos)


def buscar_evidencias(
    termos: list[str], limite: int = 8, db_path: Path | None = None
) -> list[EvidenciaClinica]:
    caminho_banco = Path(db_path) if db_path is not None else DEFAULT_DB_PATH
    if not caminho_banco.exists() or limite <= 0:
        return []

    query_fts = _montar_query_fts5(termos)
    if not query_fts:
        return []

    try:
        conn = sqlite3.connect(str(caminho_banco))
        try:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT fonte, arquivo, referencia, conteudo, bm25(documentos_fts) AS score
                FROM documentos_fts
                WHERE documentos_fts MATCH ?
                ORDER BY score ASC
                LIMIT ?;
                """,
                (query_fts, limite * 2),
            )
            linhas = cursor.fetchall()
        finally:
            conn.close()
    except sqlite3.Error:
        return []

    evidencias: list[EvidenciaClinica] = []
    vistos: set[tuple[str, str, str, str]] = set()

    for fonte, arquivo, referencia, conteudo, score in linhas:
        chave = (fonte, arquivo, referencia, conteudo)
        if chave in vistos:
            continue
        vistos.add(chave)
        evidencias.append(
            EvidenciaClinica(
                fonte=fonte,
                arquivo=arquivo,
                referencia=referencia,
                conteudo=conteudo,
                score=float(score),
            )
        )
        if len(evidencias) >= limite:
            break

    return evidencias
