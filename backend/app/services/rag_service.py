import re
import sqlite3
import unicodedata
from pathlib import Path
from typing import Literal

from pydantic import BaseModel

from app.schemas import ItemSugeridoAutocomplete

DEFAULT_DB_PATH = (
    Path(__file__).resolve().parents[1] / "data" / "indice_clinico.db"
)
OPERADORES_FTS5 = {"AND", "OR", "NOT", "NEAR"}
PADRAO_PALAVRAS = re.compile(r"[A-Za-zÀ-ÖØ-öø-ÿ0-9]+")

FONTES_CODIGOS = ("SIGTAP", "TUSS", "ROI_ANS", "NICE")

STOPWORDS_RAG = {
    "com",
    "sem",
    "para",
    "por",
    "pelo",
    "pela",
    "pelos",
    "pelas",
    "uma",
    "uns",
    "umas",
    "que",
    "qual",
    "quais",
    "dos",
    "das",
    "nos",
    "nas",
    "nao",
    "sim",
    "mas",
    "mais",
    "menos",
    "muito",
    "muita",
    "muitos",
    "muitas",
    "pouco",
    "pouca",
    "desde",
    "ontem",
    "hoje",
    "noite",
    "manha",
    "tarde",
    "dia",
    "dias",
    "hora",
    "horas",
    "semana",
    "semanas",
    "mes",
    "meses",
    "ano",
    "anos",
    "tempo",
    "vez",
    "vezes",
    "todo",
    "toda",
    "todos",
    "todas",
    "cada",
    "isso",
    "isto",
    "essa",
    "esse",
    "esta",
    "este",
    "estou",
    "sinto",
    "sentindo",
    "tenho",
    "tinha",
    "tomo",
    "tomando",
    "tomei",
    "faz",
    "fazer",
    "meio",
    "meia",
    "forte",
    "fraca",
    "leve",
    "moderada",
    "intensa",
    "informado",
    "informada",
    "consulta",
    "paciente",
    "medico",
    "doutor",
    "senhor",
    "senhora",
    "quando",
    "onde",
    "como",
    "porque",
    "entao",
    "aqui",
    "bem",
    "mal",
    "tipo",
    "coisa",
    "sobre",
    "apos",
    "antes",
    "depois",
    "durante",
    "relata",
    "refere",
    "nega",
    "uso",
    "diario",
    "diaria",
}

EXPANSAO_SEMANTICA_CLINICA: tuple[tuple[tuple[str, ...], tuple[str, ...]], ...] = (
    (
        (
            "dor no peito",
            "dor apertada",
            "aperto no peito",
            "peso no peito",
            "dor toracica",
            "toracica",
            "retroesternal",
            "precordial",
            "peito",
            "coronariana",
            "angina",
            "infarto",
        ),
        (
            "toracica",
            "coronariana",
            "coronarianas",
            "angina",
            "infarto",
            "eletrocardiograma",
            "40101010",
            "troponina",
            "40302571",
            "cardiovascular",
            "dislipidemia",
        ),
    ),
    (
        (
            "pressao alta",
            "pressao",
            "hipertensao",
            "hipertenso",
            "hipertensa",
            "losartana",
            "enalapril",
        ),
        (
            "hipertensao",
            "losartana",
            "enalapril",
            "anti-hipertensivo",
            "mapa",
            "cardiovascular",
            "creatinina",
            "eletrocardiograma",
        ),
    ),
    (
        (
            "febre",
            "dor no corpo",
            "corpo moido",
            "mialgia",
            "atras dos olhos",
            "retro-orbitaria",
            "dengue",
        ),
        (
            "dengue",
            "arbovirose",
            "hemograma",
            "plaquetas",
            "ns1",
            "dipirona",
            "paracetamol",
        ),
    ),
    (
        (
            "cigarro",
            "tabagismo",
            "fumante",
            "fuma",
            "fumo",
            "maco",
        ),
        (
            "tabagismo",
            "bupropiona",
            "nicotina",
            "espirometria",
            "radiografia",
            "pulmonar",
        ),
    ),
    (
        (
            "empanzinado",
            "queimacao",
            "azia",
            "estomago",
            "refluxo",
            "gastrite",
            "epigastrica",
            "indigestao",
        ),
        (
            "refluxo",
            "omeprazol",
        ),
    ),
    (
        (
            "falta de ar",
            "dispneia",
            "chiado",
            "asma",
            "cansaco",
        ),
        (
            "asma",
            "pulmonar",
            "espirometria",
            "radiografia",
            "torax",
        ),
    ),
    (
        (
            "colesterol",
            "triglicerideos",
            "dislipidemia",
        ),
        (
            "dislipidemia",
            "lipidograma",
            "colesterol",
            "sinvastatina",
            "atorvastatina",
            "cardiovascular",
        ),
    ),
    (
        (
            "diabetes",
            "diabetico",
            "diabetica",
            "glicemia",
            "acucar no sangue",
        ),
        (
            "diabete",
            "diabetes",
            "glicemia",
            "hemoglobina",
            "metformina",
            "insulina",
        ),
    ),
    (
        (
            "dipirona",
            "dor cronica",
            "analgesia",
        ),
        (
            "dipirona",
            "paracetamol",
            "omeprazol",
        ),
    ),
)


class EvidenciaClinica(BaseModel):
    fonte: str
    arquivo: str
    referencia: str
    conteudo: str
    score: float


def _normalizar_sem_acento(texto: str) -> str:
    decomposicao = unicodedata.normalize("NFKD", texto or "")
    sem_acentos = "".join(
        ch for ch in decomposicao if not unicodedata.combining(ch)
    )
    return re.sub(r"\s+", " ", sem_acentos.lower()).strip()


def resolver_caminho_indice(db_path: Path | None = None) -> Path:
    if db_path is not None:
        return Path(db_path)

    candidatos = (
        DEFAULT_DB_PATH,
        Path.cwd() / "backend" / "app" / "data" / "indice_clinico.db",
        Path.cwd() / "app" / "data" / "indice_clinico.db",
    )
    for caminho in candidatos:
        if caminho.exists():
            return caminho.resolve()
    return DEFAULT_DB_PATH


def expandir_termos_clinicos(termos: list[str]) -> list[str]:
    texto_combinado = _normalizar_sem_acento(" ".join(t for t in termos if t))
    expandidos: list[str] = list(termos)

    if not texto_combinado:
        return expandidos

    for gatilhos, termos_tecnicos in EXPANSAO_SEMANTICA_CLINICA:
        if any(gatilho in texto_combinado for gatilho in gatilhos):
            expandidos.extend(termos_tecnicos)

    return expandidos


def _montar_query_fts5(termos: list[str]) -> str:
    termos_expandidos = expandir_termos_clinicos(termos)
    tokens_unicos: list[str] = []
    vistos: set[str] = set()

    for termo in termos_expandidos:
        if not termo:
            continue
        for palavra in PADRAO_PALAVRAS.findall(termo):
            if len(palavra) < 3:
                continue
            if palavra.upper() in OPERADORES_FTS5:
                continue
            chave = _normalizar_sem_acento(palavra)
            if len(chave) < 3 or chave in STOPWORDS_RAG:
                continue
            if chave not in vistos:
                vistos.add(chave)
                tokens_unicos.append(f'"{palavra}"')
                if chave != palavra.lower():
                    tokens_unicos.append(f'"{chave}"')

    return " OR ".join(tokens_unicos)


def _extrair_chave_diversidade(fonte: str, conteudo: str) -> str | None:
    if fonte == "PCDT":
        match = re.search(r"Diretriz:\s*([^|]+)", conteudo)
        if match:
            return _normalizar_sem_acento(match.group(1))
        match_nome = re.search(r"Nome:\s*([^|]+)", conteudo)
        if match_nome:
            return _normalizar_sem_acento(match_nome.group(1))
    else:
        match_sub = re.search(r"SUBGRUPO:\s*([^|]+)", conteudo)
        if match_sub:
            return _normalizar_sem_acento(match_sub.group(1))
        match_proc = re.search(
            r"(?:Termo TUSS|PROCEDIMENTO):\s*([^|]+)", conteudo
        )
        if match_proc:
            return _normalizar_sem_acento(match_proc.group(1))[:40]
    return None


def _consultar_por_fontes(
    cursor: sqlite3.Cursor,
    query_fts: str,
    fontes: tuple[str, ...],
    cota: int,
    vistos_conteudo: set[tuple[str, str]],
    max_por_grupo: int = 2,
) -> list[EvidenciaClinica]:
    if cota <= 0 or not fontes:
        return []

    placeholders = ", ".join("?" for _ in fontes)
    sql = f"""
        SELECT fonte, arquivo, referencia, conteudo, bm25(documentos_fts) AS score
        FROM documentos_fts
        WHERE documentos_fts MATCH ?
          AND fonte IN ({placeholders})
        ORDER BY score ASC
        LIMIT ?;
    """
    limite_bruto = max(cota * 15, 60)
    linhas = cursor.execute(sql, (query_fts, *fontes, limite_bruto)).fetchall()

    selecionadas: list[EvidenciaClinica] = []
    reserva: list[EvidenciaClinica] = []
    contagem_grupo: dict[str, int] = {}

    for fonte, arquivo, referencia, conteudo, score in linhas:
        # Ignora linhas de metadado puro ("Situação das tabelas" / "TUSS 22")
        if fonte in {"SIGTAP", "TUSS"} and referencia.startswith(
            ("Situação das tabelas", "TUSS 22 ")
        ):
            continue

        chave_dedup = (referencia, conteudo)
        if chave_dedup in vistos_conteudo:
            continue

        evidencia = EvidenciaClinica(
            fonte=fonte,
            arquivo=arquivo,
            referencia=referencia,
            conteudo=conteudo,
            score=float(score),
        )

        chave_grupo = _extrair_chave_diversidade(fonte, conteudo)
        if chave_grupo and contagem_grupo.get(chave_grupo, 0) >= max_por_grupo:
            reserva.append(evidencia)
            continue

        vistos_conteudo.add(chave_dedup)
        if chave_grupo:
            contagem_grupo[chave_grupo] = contagem_grupo.get(chave_grupo, 0) + 1
        selecionadas.append(evidencia)

        if len(selecionadas) >= cota:
            break

    if len(selecionadas) < cota:
        for ev in reserva:
            chave_dedup = (ev.referencia, ev.conteudo)
            if chave_dedup in vistos_conteudo:
                continue
            vistos_conteudo.add(chave_dedup)
            selecionadas.append(ev)
            if len(selecionadas) >= cota:
                break

    return selecionadas


def buscar_evidencias(
    termos: list[str], limite: int = 8, db_path: Path | None = None
) -> list[EvidenciaClinica]:
    caminho_banco = resolver_caminho_indice(db_path)
    if not caminho_banco.exists() or limite <= 0:
        return []

    query_fts = _montar_query_fts5(termos)
    if not query_fts:
        return []

    cota_pcdt = min(max(4, limite // 2), limite)
    cota_codigos = max(0, limite - cota_pcdt)

    try:
        conn = sqlite3.connect(str(caminho_banco))
        try:
            cursor = conn.cursor()
            vistos_conteudo: set[tuple[str, str]] = set()

            evidencias_pcdt = _consultar_por_fontes(
                cursor=cursor,
                query_fts=query_fts,
                fontes=("PCDT",),
                cota=cota_pcdt,
                vistos_conteudo=vistos_conteudo,
                max_por_grupo=1,
            )

            cota_codigos_efetiva = limite - len(evidencias_pcdt)
            evidencias_codigos = _consultar_por_fontes(
                cursor=cursor,
                query_fts=query_fts,
                fontes=FONTES_CODIGOS,
                cota=max(cota_codigos, cota_codigos_efetiva),
                vistos_conteudo=vistos_conteudo,
                max_por_grupo=1,
            )

            evidencias = evidencias_pcdt + evidencias_codigos

            # Se sobrou espaço (ex.: base de teste contendo apenas PCDT), completa com PCDT
            if len(evidencias) < limite:
                extras_pcdt = _consultar_por_fontes(
                    cursor=cursor,
                    query_fts=query_fts,
                    fontes=("PCDT",),
                    cota=limite - len(evidencias),
                    vistos_conteudo=vistos_conteudo,
                    max_por_grupo=limite,
                )
                evidencias.extend(extras_pcdt)
        finally:
            conn.close()
    except sqlite3.Error:
        return []

    return evidencias[:limite]


PALAVRAS_MEDICAMENTO_AUTOCOMPLETE = (
    "mg",
    "mcg",
    "comprimido",
    "capsula",
    "gotas",
    "solucao",
    "suspensao",
    "ampola",
    "dipirona",
    "paracetamol",
    "losartana",
    "enalapril",
    "omeprazol",
    "metformina",
    "insulina",
    "sinvastatina",
    "atorvastatina",
    "bupropiona",
    "nicotina",
    "amoxicilina",
    "ibuprofeno",
    "clopidogrel",
    "analgesia",
    "medicamento",
    "farmaco",
    "anti-hipertensivo",
)


def _inferir_tipo_item_autocomplete(
    nome: str, conteudo: str
) -> Literal["EXAME", "MEDICAMENTO"]:
    texto_norm = _normalizar_sem_acento(f"{nome} {conteudo}")
    for palavra in PALAVRAS_MEDICAMENTO_AUTOCOMPLETE:
        if re.search(rf"\b{re.escape(palavra)}\b", texto_norm):
            return "MEDICAMENTO"
    return "EXAME"


def _extrair_nome_limpo_autocomplete(evidencia: EvidenciaClinica) -> str:
    conteudo = (evidencia.conteudo or "").strip()
    padroes = (
        r"Termo TUSS:\s*([^|\n]+)",
        r"PROCEDIMENTO:\s*([^|\n]+)",
        r"Nome:\s*([^|\n]+)",
        r"Diretriz:\s*([^|\n]+)",
    )
    for padrao in padroes:
        match = re.search(padrao, conteudo, flags=re.IGNORECASE)
        if match:
            candidato = re.sub(r"\s+", " ", match.group(1)).strip(" -|.;:")
            if candidato:
                return candidato[:120]

    primeira_parte = re.split(r"[|\n.]", conteudo)[0].strip()
    primeira_parte = re.sub(r"\s+", " ", primeira_parte)
    if len(primeira_parte) > 100:
        primeira_parte = primeira_parte[:100].rsplit(" ", 1)[0].strip()
    return primeira_parte or evidencia.referencia


def _buscar_evidencias_por_prefixo(
    termo: str, limite: int, db_path: Path | None = None
) -> list[EvidenciaClinica]:
    caminho_banco = resolver_caminho_indice(db_path)
    if not caminho_banco.exists() or limite <= 0:
        return []

    palavras = [
        p
        for p in PADRAO_PALAVRAS.findall(termo)
        if len(p) >= 2 and p.upper() not in OPERADORES_FTS5
    ]
    if not palavras:
        return []

    tokens_prefixo: list[str] = []
    vistos: set[str] = set()
    for palavra in palavras:
        norm = _normalizar_sem_acento(palavra)
        if not norm or norm in vistos:
            continue
        vistos.add(norm)
        tokens_prefixo.append(f'"{palavra}"*')
        if norm != palavra.lower():
            tokens_prefixo.append(f'"{norm}"*')

    if not tokens_prefixo:
        return []

    query_fts = " OR ".join(tokens_prefixo)
    sql = """
        SELECT fonte, arquivo, referencia, conteudo, bm25(documentos_fts) AS score
        FROM documentos_fts
        WHERE documentos_fts MATCH ?
        ORDER BY score ASC
        LIMIT ?;
    """
    try:
        conn = sqlite3.connect(str(caminho_banco))
        try:
            linhas = conn.execute(sql, (query_fts, max(limite * 4, 20))).fetchall()
        finally:
            conn.close()
    except sqlite3.Error:
        return []

    resultados: list[EvidenciaClinica] = []
    for fonte, arquivo, referencia, conteudo, score in linhas:
        if fonte in {"SIGTAP", "TUSS"} and referencia.startswith(
            ("Situação das tabelas", "TUSS 22 ")
        ):
            continue
        resultados.append(
            EvidenciaClinica(
                fonte=fonte,
                arquivo=arquivo,
                referencia=referencia,
                conteudo=conteudo,
                score=float(score),
            )
        )
        if len(resultados) >= limite:
            break
    return resultados


def sugerir_itens_autocomplete(
    termo: str, limite: int = 6, db_path: Path | None = None
) -> list[ItemSugeridoAutocomplete]:
    termo_limpo = (termo or "").strip()
    if len(termo_limpo) < 2 or limite <= 0:
        return []

    evidencias = buscar_evidencias(
        [termo_limpo], limite=max(limite * 2, 12), db_path=db_path
    )

    # Complementa com busca por prefixo FTS5 (ex.: "eletro" -> "eletrocardiograma")
    if len(evidencias) < limite:
        extras_prefixo = _buscar_evidencias_por_prefixo(
            termo_limpo, limite=max(limite * 2, 12), db_path=db_path
        )
        chaves_existentes = {(ev.referencia, ev.conteudo) for ev in evidencias}
        for ev in extras_prefixo:
            if (ev.referencia, ev.conteudo) not in chaves_existentes:
                evidencias.append(ev)
                chaves_existentes.add((ev.referencia, ev.conteudo))

    itens: list[ItemSugeridoAutocomplete] = []
    vistos: set[tuple[str, str]] = set()

    for ev in evidencias:
        nome = _extrair_nome_limpo_autocomplete(ev)
        if not nome:
            continue
        chave = (_normalizar_sem_acento(nome), (ev.referencia or "").strip().lower())
        if chave in vistos:
            continue
        vistos.add(chave)

        fonte_diretriz = f"{ev.fonte} — {ev.arquivo}" if ev.arquivo else ev.fonte
        itens.append(
            ItemSugeridoAutocomplete(
                nome=nome,
                tipo=_inferir_tipo_item_autocomplete(nome, ev.conteudo),
                fonte_diretriz=fonte_diretriz,
                codigo_referencia=ev.referencia,
            )
        )
        if len(itens) >= limite:
            break

    return itens
