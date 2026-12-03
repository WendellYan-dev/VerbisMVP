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

FONTES_CODIGOS = ("SIGTAP", "TUSS", "ROI", "ROI_ANS", "NICE")

FALLBACK_CODIGO_POR_FONTE: dict[str, str] = {
    "PCDT": "Protocolo MS",
    "SIGTAP": "Tabela SUS",
    "TUSS": "Terminologia ANS",
    "ROI": "RN 465/2021",
    "NICE": "Diretriz NICE",
}

PADRAO_REF_SUJA = re.compile(
    r"(?:pagina\s*\d*|planilha|sheet\s*\d*|\blinha\s*\d+|anexo\s*i[\s_-]|"
    r"rol\s+de\s+procedimentos|mapeamento\s+(?:ativos|inativos)|"
    r"situacao\s+das\s+tabelas|\bregistro\s*\d+|\btrecho\s*\d+|"
    r"\.(?:xlsx|xls|csv|pdf|json|txt|md)\b)",
    flags=re.IGNORECASE,
)
PADRAO_CID10_ROTULADO = re.compile(
    r"(?:c[óo]digo\s+da\s+)?cid[-\s]*10\s*[:#-]?\s*([A-Z]\d{2}(?:\.\d{1,2})?)\b",
    flags=re.IGNORECASE,
)
PADRAO_CID10_GERAL = re.compile(r"\b([A-Z]\d{2}(?:\.\d{1,2})?)\b")
PADRAO_SIGTAP_ROTULADO = re.compile(
    r"(?:c[óo]digo\s+sigtap(?:\s+final)?|sigtap)\s*[:#-]?\s*(\d{2}\.\d{2}\.\d{2}\.\d{3}-\d|\d{9,10})\b",
    flags=re.IGNORECASE,
)
PADRAO_SIGTAP_CODIGO = re.compile(r"\b(\d{2}\.\d{2}\.\d{2}\.\d{3}-\d|\d{9,10})\b")
PADRAO_TUSS_ROTULADO = re.compile(
    r"(?:c[óo]digo\s+tuss|tuss)\s*[:#-]?\s*(\d{8})\b",
    flags=re.IGNORECASE,
)
PADRAO_TUSS_CODIGO = re.compile(r"\b(\d{8})\b")
PADRAO_DUT = re.compile(r"\bDUT\s*[:#-]?\s*(\d{1,4})\b", flags=re.IGNORECASE)
PADRAO_RN = re.compile(r"\bRN[\s_-]*(\d{2,4})[/\-](\d{4})\b", flags=re.IGNORECASE)
PADRAO_CATMAT = re.compile(r"\b(CATMAT\s*[:#-]?\s*\d{4,10})\b", flags=re.IGNORECASE)
PADRAO_PORTARIA = re.compile(
    r"\b(Portaria(?:\s+Conjunta)?(?:\s+[A-Z0-9/\-]+)?\s*(?:n[º°o\.]*)?\s*\d+(?:/\d{4})?)\b",
    flags=re.IGNORECASE,
)
PADRAO_NICE = re.compile(
    r"\b((?:NG|CG|TA|QS|PH|DG|MTG|IPG)\s*\d{1,4})\b",
    flags=re.IGNORECASE,
)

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


def _eh_referencia_suja(referencia: str) -> bool:
    limpa = (referencia or "").strip()
    if not limpa:
        return True
    sem_acento = _normalizar_sem_acento(limpa)
    return bool(PADRAO_REF_SUJA.search(sem_acento))


def normalizar_sigla_fonte(
    fonte: str | None = "",
    arquivo: str = "",
    referencia: str = "",
    conteudo: str = "",
) -> str:
    fonte_limpa = (fonte or "").strip()
    if _normalizar_sem_acento(fonte_limpa) == "decisao medica":
        return "Decisão Médica"

    prefixo_fonte = re.split(r"[—|]", fonte_limpa)[0].strip()
    candidatos = (prefixo_fonte, fonte_limpa, arquivo or "", referencia or "")

    for candidato in candidatos:
        upper = _normalizar_sem_acento(candidato).upper()
        if not upper:
            continue
        if "PCDT" in upper:
            return "PCDT"
        if "SIGTAP" in upper:
            return "SIGTAP"
        if "TUSS" in upper:
            return "TUSS"
        if any(
            termo in upper
            for termo in ("ROI_ANS", "ROL_ANS", "ROL", "ROI", "ANS")
        ):
            return "ROI"
        if "NICE" in upper:
            return "NICE"

    conteudo_upper = _normalizar_sem_acento(conteudo[:200]).upper()
    if "PCDT" in conteudo_upper:
        return "PCDT"
    if "SIGTAP" in conteudo_upper:
        return "SIGTAP"
    if "TUSS" in conteudo_upper:
        return "TUSS"
    if "DUT" in conteudo_upper or "ROL" in conteudo_upper:
        return "ROI"
    if "NICE" in conteudo_upper:
        return "NICE"

    return "PCDT"


def normalizar_codigo_referencia(
    sigla_fonte: str,
    referencia: str = "",
    conteudo: str = "",
    arquivo: str = "",
) -> str:
    ref = (referencia or "").strip()
    txt = (conteudo or "").strip()
    arq = (arquivo or "").strip()
    ref_suja = _eh_referencia_suja(ref)

    if sigla_fonte == "Decisão Médica":
        return ref if (ref and not ref_suja) else "Manual"

    if sigla_fonte == "SIGTAP":
        match_sigtap_txt = PADRAO_SIGTAP_ROTULADO.search(txt)
        if match_sigtap_txt:
            return match_sigtap_txt.group(1)
        if not ref_suja:
            match_sigtap_ref = PADRAO_SIGTAP_CODIGO.search(ref)
            if match_sigtap_ref:
                return match_sigtap_ref.group(1)
            match_tuss_ref = PADRAO_TUSS_CODIGO.search(ref)
            if match_tuss_ref:
                return match_tuss_ref.group(1)
        match_sigtap_geral = PADRAO_SIGTAP_CODIGO.search(txt)
        if match_sigtap_geral:
            return match_sigtap_geral.group(1)
        match_tuss_txt = PADRAO_TUSS_ROTULADO.search(txt) or PADRAO_TUSS_CODIGO.search(
            ref
        )
        if match_tuss_txt:
            return match_tuss_txt.group(1)
        return FALLBACK_CODIGO_POR_FONTE["SIGTAP"]

    if sigla_fonte == "TUSS":
        match_tuss_txt = PADRAO_TUSS_ROTULADO.search(txt)
        if match_tuss_txt:
            return match_tuss_txt.group(1)
        match_tuss_ref = PADRAO_TUSS_CODIGO.search(ref)
        if match_tuss_ref:
            return match_tuss_ref.group(1)
        match_tuss_geral = PADRAO_TUSS_CODIGO.search(txt)
        if match_tuss_geral:
            return match_tuss_geral.group(1)
        if not ref_suja and any(ch.isdigit() for ch in ref):
            return ref
        return FALLBACK_CODIGO_POR_FONTE["TUSS"]

    if sigla_fonte == "PCDT":
        if not ref_suja:
            match_cid_ref = PADRAO_CID10_ROTULADO.search(ref)
            if match_cid_ref:
                return f"CID-10: {match_cid_ref.group(1).upper()}"
            if re.fullmatch(r"[A-Z]\d{2}(?:\.\d{1,2})?", ref.upper()):
                return f"CID-10: {ref.upper()}"
            if any(ch.isdigit() for ch in ref):
                return ref

        match_cid_txt = PADRAO_CID10_ROTULADO.search(txt)
        if match_cid_txt:
            return f"CID-10: {match_cid_txt.group(1).upper()}"
        match_cid_geral = PADRAO_CID10_GERAL.search(txt)
        if match_cid_geral:
            return f"CID-10: {match_cid_geral.group(1).upper()}"
        match_catmat = PADRAO_CATMAT.search(txt)
        if match_catmat:
            return re.sub(r"\s+", " ", match_catmat.group(1)).strip()
        match_portaria = PADRAO_PORTARIA.search(txt)
        if match_portaria:
            return re.sub(r"\s+", " ", match_portaria.group(1)).strip()
        match_sigtap = PADRAO_SIGTAP_ROTULADO.search(txt)
        if match_sigtap:
            return f"SIGTAP {match_sigtap.group(1)}"
        return FALLBACK_CODIGO_POR_FONTE["PCDT"]

    if sigla_fonte == "ROI":
        match_dut = PADRAO_DUT.search(ref) or PADRAO_DUT.search(txt)
        if match_dut:
            return f"DUT {match_dut.group(1)}"
        if not ref_suja:
            match_tuss = PADRAO_TUSS_CODIGO.search(ref)
            if match_tuss:
                return match_tuss.group(1)
        match_tuss_txt = PADRAO_TUSS_ROTULADO.search(txt)
        if match_tuss_txt:
            return match_tuss_txt.group(1)
        match_rn = (
            PADRAO_RN.search(ref)
            or PADRAO_RN.search(txt)
            or PADRAO_RN.search(arq)
            or PADRAO_RN.search(referencia or "")
        )
        if match_rn:
            return f"RN {match_rn.group(1)}/{match_rn.group(2)}"
        return FALLBACK_CODIGO_POR_FONTE["ROI"]

    if sigla_fonte == "NICE":
        match_nice = PADRAO_NICE.search(ref) or PADRAO_NICE.search(txt)
        if match_nice:
            return re.sub(r"\s+", "", match_nice.group(1).upper())
        if not ref_suja and any(ch.isdigit() for ch in ref):
            return ref
        return FALLBACK_CODIGO_POR_FONTE["NICE"]

    return ref if (ref and not ref_suja) else FALLBACK_CODIGO_POR_FONTE.get(
        sigla_fonte, "Referência Clínica"
    )


def normalizar_metadados_clinicos(
    fonte: str | None,
    arquivo: str = "",
    referencia: str = "",
    conteudo: str = "",
) -> tuple[str, str]:
    sigla = normalizar_sigla_fonte(
        fonte=fonte,
        arquivo=arquivo,
        referencia=referencia,
        conteudo=conteudo,
    )
    # Permite extrair RN 465/2021 inclusive quando o nome do arquivo vier embutido em `fonte`
    arquivo_efetivo = arquivo or (fonte or "")
    codigo = normalizar_codigo_referencia(
        sigla_fonte=sigla,
        referencia=referencia,
        conteudo=conteudo,
        arquivo=arquivo_efetivo,
    )
    return sigla, codigo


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
        if fonte in {"SIGTAP", "TUSS"} and (
            referencia.startswith(("Situação das tabelas", "TUSS 22 "))
            or conteudo.startswith(("Situação das tabelas", "TUSS 22 "))
        ):
            continue

        fonte_norm, ref_norm = normalizar_metadados_clinicos(
            fonte=fonte,
            arquivo=arquivo,
            referencia=referencia,
            conteudo=conteudo,
        )

        chave_dedup = (ref_norm, conteudo)
        if chave_dedup in vistos_conteudo:
            continue

        evidencia = EvidenciaClinica(
            fonte=fonte_norm,
            arquivo=arquivo,
            referencia=ref_norm,
            conteudo=conteudo,
            score=float(score),
        )

        chave_grupo = _extrair_chave_diversidade(fonte_norm, conteudo)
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
    if re.search(r"Medicamento:\s*[^|\n]+", conteudo or "", flags=re.IGNORECASE):
        return "MEDICAMENTO"
    texto_norm = _normalizar_sem_acento(f"{nome} {conteudo}")
    for palavra in PALAVRAS_MEDICAMENTO_AUTOCOMPLETE:
        if re.search(rf"\b{re.escape(palavra)}\b", texto_norm):
            return "MEDICAMENTO"
    return "EXAME"


def _extrair_nome_limpo_autocomplete(
    evidencia: EvidenciaClinica,
    tipo_preferido: Literal["EXAME", "MEDICAMENTO"] | None = None,
) -> str:
    conteudo = (evidencia.conteudo or "").strip()
    if tipo_preferido == "EXAME":
        padroes = (
            r"Termo TUSS:\s*([^|\n]+)",
            r"Procedimento Sigtap Final:\s*([^|\n]+)",
            r"PROCEDIMENTO:\s*([^|\n]+)",
            r"Nome:\s*([^|\n]+)",
            r"Diretriz:\s*([^|\n]+)",
            r"Medicamento:\s*([^|\n]+)",
        )
    else:
        padroes = (
            r"Medicamento:\s*([^|\n]+)",
            r"Termo TUSS:\s*([^|\n]+)",
            r"Procedimento Sigtap Final:\s*([^|\n]+)",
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
            linhas = conn.execute(sql, (query_fts, max(limite * 4, 24))).fetchall()
        finally:
            conn.close()
    except sqlite3.Error:
        return []

    resultados: list[EvidenciaClinica] = []
    for fonte, arquivo, referencia, conteudo, score in linhas:
        if fonte in {"SIGTAP", "TUSS"} and (
            referencia.startswith(("Situação das tabelas", "TUSS 22 "))
            or conteudo.startswith(("Situação das tabelas", "TUSS 22 "))
        ):
            continue
        fonte_norm, ref_norm = normalizar_metadados_clinicos(
            fonte=fonte,
            arquivo=arquivo,
            referencia=referencia,
            conteudo=conteudo,
        )
        resultados.append(
            EvidenciaClinica(
                fonte=fonte_norm,
                arquivo=arquivo,
                referencia=ref_norm,
                conteudo=conteudo,
                score=float(score),
            )
        )
        if len(resultados) >= limite:
            break
    return resultados


def sugerir_itens_autocomplete(
    termo: str,
    limite: int = 6,
    tipo: Literal["EXAME", "MEDICAMENTO"] | None = None,
    db_path: Path | None = None,
) -> list[ItemSugeridoAutocomplete]:
    termo_limpo = (termo or "").strip()
    if len(termo_limpo) < 2 or limite <= 0:
        return []

    cota_busca = max(limite * 4, 20)
    evidencias = buscar_evidencias(
        [termo_limpo], limite=cota_busca, db_path=db_path
    )

    # Complementa com busca por prefixo FTS5 (ex.: "eletro" -> "eletrocardiograma")
    if len(evidencias) < cota_busca:
        extras_prefixo = _buscar_evidencias_por_prefixo(
            termo_limpo, limite=cota_busca, db_path=db_path
        )
        chaves_existentes = {(ev.referencia, ev.conteudo) for ev in evidencias}
        for ev in extras_prefixo:
            if (ev.referencia, ev.conteudo) not in chaves_existentes:
                evidencias.append(ev)
                chaves_existentes.add((ev.referencia, ev.conteudo))

    itens_prioritarios: list[ItemSugeridoAutocomplete] = []
    itens_secundarios: list[ItemSugeridoAutocomplete] = []
    vistos: set[tuple[str, str, str]] = set()

    for ev in evidencias:
        sigla_fonte, codigo_ref = normalizar_metadados_clinicos(
            fonte=ev.fonte,
            arquivo=ev.arquivo,
            referencia=ev.referencia,
            conteudo=ev.conteudo,
        )
        nome = _extrair_nome_limpo_autocomplete(ev, tipo_preferido=tipo)
        if not nome:
            continue

        item_tipo = _inferir_tipo_item_autocomplete(nome, ev.conteudo)
        chave = (
            _normalizar_sem_acento(nome),
            sigla_fonte,
            codigo_ref.strip().lower(),
        )
        if chave in vistos:
            continue
        vistos.add(chave)

        sugestao = ItemSugeridoAutocomplete(
            nome=nome,
            tipo=item_tipo,
            fonte_diretriz=sigla_fonte,
            codigo_referencia=codigo_ref,
        )

        if tipo is None or item_tipo == tipo:
            itens_prioritarios.append(sugestao)
        else:
            itens_secundarios.append(sugestao)

    combinados = (
        itens_prioritarios if (tipo and itens_prioritarios) else itens_prioritarios + itens_secundarios
    )
    return combinados[:limite]
