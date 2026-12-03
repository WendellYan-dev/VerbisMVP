import json
import logging
import re
import unicodedata
from typing import Any

from pydantic import BaseModel

from app.schemas import (
    AnamneseEstruturada,
    SugestaoBloqueada,
    SugestaoClinica,
)
from app.services.llm_service import gerar_estruturado
from app.services.rag_service import normalizar_metadados_clinicos

logger = logging.getLogger(__name__)

MOTIVO_BLOQUEIO_SEM_LASTRO = (
    "BLOQUEADO PELO AGENTE 4: Sugestão sem lastro documental nas bases oficiais indexadas."
)

VALORES_PLACEHOLDER = {
    "",
    "-",
    "n/a",
    "na",
    "nenhum",
    "nenhuma",
    "nao informado",
    "nao informado na consulta",
    "nega",
    "nega alergias",
    "sem alergias",
    "sem alergias conhecidas",
}

STOPWORDS_PT = {
    "para",
    "com",
    "sem",
    "dos",
    "das",
    "que",
    "uma",
    "uns",
    "umas",
    "pelo",
    "pela",
    "pelos",
    "pelas",
    "como",
    "mais",
    "menos",
    "entre",
    "sobre",
    "apos",
    "ante",
    "ate",
    "deve",
    "pode",
    "paciente",
    "alergia",
    "alergico",
    "alergica",
    "reacao",
    "medicamento",
    "medicamentos",
}

CLASSES_ALERGIA_CRUZADA: dict[str, set[str]] = {
    "dipirona": {
        "dipirona",
        "metamizol",
        "novalgina",
        "dorflex",
        "neosaldina",
        "lisador",
        "buscopan composto",
    },
    "metamizol": {
        "dipirona",
        "metamizol",
        "novalgina",
    },
    "penicilina": {
        "penicilina",
        "benzilpenicilina",
        "amoxicilina",
        "ampicilina",
        "oxacilina",
        "piperacilina",
        "clavulanato",
    },
    "amoxicilina": {
        "amoxicilina",
        "penicilina",
        "ampicilina",
    },
    "ampicilina": {
        "ampicilina",
        "penicilina",
        "amoxicilina",
    },
    "aine": {
        "ibuprofeno",
        "diclofenaco",
        "naproxeno",
        "nimesulida",
        "cetoprofeno",
        "meloxicam",
        "piroxicam",
        "celecoxibe",
        "aas",
        "acido acetilsalicilico",
        "aspirina",
    },
    "antiinflamatorio": {
        "ibuprofeno",
        "diclofenaco",
        "naproxeno",
        "nimesulida",
        "cetoprofeno",
        "meloxicam",
        "piroxicam",
        "celecoxibe",
        "aas",
        "acido acetilsalicilico",
        "aspirina",
    },
    "aas": {
        "aas",
        "aspirina",
        "acido acetilsalicilico",
    },
    "aspirina": {
        "aas",
        "aspirina",
        "acido acetilsalicilico",
    },
    "acido acetilsalicilico": {
        "aas",
        "aspirina",
        "acido acetilsalicilico",
    },
    "ibuprofeno": {
        "ibuprofeno",
        "advil",
        "alivium",
    },
    "paracetamol": {
        "paracetamol",
        "acetaminofeno",
        "tylenol",
    },
    "sulfa": {
        "sulfa",
        "sulfametoxazol",
        "trimetoprima",
        "bactrim",
        "sulfadiazina",
        "sulfassalazina",
    },
    "sulfonamida": {
        "sulfa",
        "sulfametoxazol",
        "trimetoprima",
        "bactrim",
        "sulfadiazina",
        "sulfassalazina",
    },
    "iodo": {
        "iodo",
        "iodado",
        "contraste iodado",
        "iodopovidona",
    },
    "cefalosporina": {
        "cefalosporina",
        "cefalexina",
        "ceftriaxona",
        "cefadroxila",
        "cefuroxima",
        "cefepime",
        "cefazolina",
    },
}

SYSTEM_INSTRUCTION_AGENTE4 = (
    "Você é um auditor clínico de conformidade e segurança do paciente (CFM nº 2.454/2026). "
    "Revise as sugestões pré-aprovadas comparando-as com a anamnese, alergias declaradas, "
    "evidências documentais (evidencias_rag) e transcrição da consulta. "
    "Sinalize em itens_reprovados APENAS sugestões que apresentem risco farmacológico real "
    "(como alergia cruzada não óbvia) ou divergência grave em relação aos trechos oficiais "
    "fornecidos. Se todas as sugestões estiverem conformes e seguras, retorne itens_reprovados: []."
)


class ItemReprovadoLLM(BaseModel):
    sugestao_id: str
    motivo: str


class AuditoriaSemanticaLLMOutput(BaseModel):
    itens_reprovados: list[ItemReprovadoLLM]


def _normalizar_texto(texto: str) -> str:
    decomposicao = unicodedata.normalize("NFKD", texto or "")
    sem_acentos = "".join(
        ch for ch in decomposicao if not unicodedata.combining(ch)
    )
    return re.sub(r"\s+", " ", sem_acentos.lower()).strip()


def _normalizar_alfanumerico(texto: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", _normalizar_texto(texto)).strip()


def _normalizar_codigo(texto: str) -> str:
    return re.sub(r"[^a-z0-9]", "", _normalizar_texto(texto))


def _normalizar_evidencias(
    evidencias_rag: list[dict[str, Any]],
) -> list[dict[str, str]]:
    normalizadas: list[dict[str, str]] = []
    for item in evidencias_rag:
        dados = item.model_dump() if isinstance(item, BaseModel) else item
        if not isinstance(dados, dict):
            continue

        fonte = str(dados.get("fonte", "") or "").strip()
        arquivo = str(dados.get("arquivo", "") or "").strip()
        referencia = str(dados.get("referencia", "") or "").strip()
        conteudo = str(dados.get("conteudo", "") or "").strip()
        if not any((fonte, arquivo, referencia, conteudo)):
            continue

        fonte_norm, ref_norm = normalizar_metadados_clinicos(
            fonte=fonte,
            arquivo=arquivo,
            referencia=referencia,
            conteudo=conteudo,
        )

        normalizadas.append(
            {
                "fonte": fonte,
                "fonte_norm": fonte_norm,
                "arquivo": arquivo,
                "referencia": referencia,
                "referencia_norm": ref_norm,
                "conteudo": conteudo,
            }
        )
    return normalizadas


def _contem_termo_palavra(texto_norm: str, termo_norm: str) -> bool:
    if not termo_norm or not texto_norm:
        return False
    padrao = rf"(?<![a-z0-9]){re.escape(termo_norm)}(?![a-z0-9])"
    return bool(re.search(padrao, texto_norm))


def _verificar_conflito_alergia(
    sugestao: SugestaoClinica, alergias: list[str]
) -> str | None:
    if not alergias:
        return None

    nome_norm = _normalizar_alfanumerico(sugestao.nome)
    if not nome_norm:
        return None

    for alergia_bruta in alergias:
        alergia_limpa = (alergia_bruta or "").strip()
        # Extrai a substância principal antes de eventuais parênteses de reação
        # (ex.: "Dipirona (placas avermelhadas e coceira)" -> "Dipirona")
        substancia_principal = alergia_limpa.split("(", 1)[0].strip() or alergia_limpa
        alergia_norm = _normalizar_alfanumerico(substancia_principal)
        if not alergia_norm or alergia_norm in VALORES_PLACEHOLDER:
            continue

        if len(alergia_norm) >= 3 and _contem_termo_palavra(
            nome_norm, alergia_norm
        ):
            return alergia_limpa

        termos_relacionados: set[str] = set()
        if alergia_norm in CLASSES_ALERGIA_CRUZADA:
            termos_relacionados.update(CLASSES_ALERGIA_CRUZADA[alergia_norm])

        tokens_alergia = [
            tok
            for tok in alergia_norm.split()
            if len(tok) >= 3 and tok not in STOPWORDS_PT
        ]
        for token in tokens_alergia:
            if _contem_termo_palavra(nome_norm, token):
                return alergia_limpa
            if token in CLASSES_ALERGIA_CRUZADA:
                termos_relacionados.update(CLASSES_ALERGIA_CRUZADA[token])

        for termo_cruzado in termos_relacionados:
            if _contem_termo_palavra(nome_norm, termo_cruzado):
                return alergia_limpa

    return None


def _trecho_possui_lastro(trecho_sugestao: str, texto_doc_norm: str) -> bool:
    trecho_norm = _normalizar_alfanumerico(trecho_sugestao)
    if len(trecho_norm) < 8:
        return False

    if trecho_norm in texto_doc_norm:
        return True

    tokens_sug = [
        tok
        for tok in trecho_norm.split()
        if len(tok) >= 4 and tok not in STOPWORDS_PT
    ]
    if len(tokens_sug) < 3:
        return False

    tokens_doc = set(texto_doc_norm.split())
    acertos = sum(1 for tok in tokens_sug if tok in tokens_doc)
    return (acertos / len(tokens_sug)) >= 0.75


def _sugestao_possui_lastro_rag(
    sugestao: SugestaoClinica, evidencias: list[dict[str, str]]
) -> bool:
    if not evidencias:
        return False

    codigo_norm = _normalizar_texto(sugestao.codigo_referencia)
    codigo_compacto = _normalizar_codigo(sugestao.codigo_referencia)
    codigos_numericos = [
        _normalizar_codigo(cod)
        for cod in re.findall(r"\d[\d.\-/]{4,}", codigo_norm)
    ]
    codigo_valido_texto = bool(
        codigo_norm and _normalizar_alfanumerico(codigo_norm) not in VALORES_PLACEHOLDER
    )

    for ev in evidencias:
        texto_bruto_doc = " ".join(
            [
                ev["fonte"],
                ev.get("fonte_norm", ""),
                ev["arquivo"],
                ev["referencia"],
                ev.get("referencia_norm", ""),
                ev["conteudo"],
            ]
        )
        texto_doc_norm = _normalizar_alfanumerico(texto_bruto_doc)
        texto_doc_compacto = _normalizar_codigo(texto_bruto_doc)

        if codigos_numericos:
            todos_codigos_existem = all(
                cod in texto_doc_compacto for cod in codigos_numericos
            )
            if not todos_codigos_existem:
                continue
            return True

        codigo_bate = False
        if codigo_valido_texto and len(codigo_compacto) >= 4:
            codigo_bate = (
                _normalizar_alfanumerico(codigo_norm) in texto_doc_norm
                or codigo_compacto in texto_doc_compacto
            )

        trecho_bate = _trecho_possui_lastro(
            sugestao.trecho_comprobatorio, texto_doc_norm
        )

        if codigo_bate or trecho_bate:
            return True

    return False


def _executar_auditoria_semantica(
    anamnese: AnamneseEstruturada,
    candidatas: list[SugestaoClinica],
    evidencias: list[dict[str, str]],
    transcricao_completa: str,
    gemini_client: Any = None,
    groq_client: Any = None,
) -> dict[str, str]:
    payload = {
        "anamnese": anamnese.model_dump(),
        "transcricao_completa": transcricao_completa,
        "evidencias_rag": evidencias,
        "sugestoes_candidatas": [s.model_dump() for s in candidatas],
    }

    try:
        resultado = gerar_estruturado(
            system_instruction=SYSTEM_INSTRUCTION_AGENTE4,
            user_content=json.dumps(payload, ensure_ascii=False),
            response_schema=AuditoriaSemanticaLLMOutput,
            temperature=0.0,
            gemini_client=gemini_client,
            groq_client=groq_client,
        )
    except Exception as exc:
        logger.warning(
            "Falha na auditoria semântica complementar do Agente 4 (mantendo camada determinística): %s",
            exc,
        )
        return {}

    reprovacoes: dict[str, str] = {}
    for item in resultado.itens_reprovados:
        sug_id = item.sugestao_id.strip()
        motivo = item.motivo.strip()
        if sug_id and motivo:
            if not motivo.upper().startswith("BLOQUEADO PELO AGENTE 4:"):
                motivo = f"BLOQUEADO PELO AGENTE 4: {motivo}"
            reprovacoes[sug_id] = motivo
    return reprovacoes


def auditar_sugestoes(
    anamnese: AnamneseEstruturada,
    sugestoes_brutas: list[SugestaoClinica],
    evidencias_rag: list[dict[str, Any]],
    transcricao_completa: str = "",
    gemini_client: Any = None,
    groq_client: Any = None,
) -> tuple[list[SugestaoClinica], list[SugestaoBloqueada]]:
    if not sugestoes_brutas:
        return [], []

    evidencias = _normalizar_evidencias(evidencias_rag)
    pre_aprovadas: list[SugestaoClinica] = []
    bloqueadas: list[SugestaoBloqueada] = []

    for sugestao in sugestoes_brutas:
        alergia_conflitante = _verificar_conflito_alergia(
            sugestao, anamnese.alergias
        )
        if alergia_conflitante is not None:
            bloqueadas.append(
                SugestaoBloqueada(
                    item_original=sugestao.nome,
                    tipo=sugestao.tipo,
                    motivo_bloqueio=(
                        f"BLOQUEADO PELO AGENTE 4: Conflito direto com alergia declarada ({alergia_conflitante})."
                    ),
                )
            )
            continue

        if not _sugestao_possui_lastro_rag(sugestao, evidencias):
            bloqueadas.append(
                SugestaoBloqueada(
                    item_original=sugestao.nome,
                    tipo=sugestao.tipo,
                    motivo_bloqueio=MOTIVO_BLOQUEIO_SEM_LASTRO,
                )
            )
            continue

        pre_aprovadas.append(sugestao)

    if pre_aprovadas and (gemini_client is not None or groq_client is not None):
        reprovacoes_llm = _executar_auditoria_semantica(
            anamnese=anamnese,
            candidatas=pre_aprovadas,
            evidencias=evidencias,
            transcricao_completa=transcricao_completa,
            gemini_client=gemini_client,
            groq_client=groq_client,
        )
        if reprovacoes_llm:
            filtradas: list[SugestaoClinica] = []
            for sug in pre_aprovadas:
                motivo_llm = reprovacoes_llm.get(sug.id)
                if motivo_llm:
                    bloqueadas.append(
                        SugestaoBloqueada(
                            item_original=sug.nome,
                            tipo=sug.tipo,
                            motivo_bloqueio=motivo_llm,
                        )
                    )
                else:
                    filtradas.append(sug)
            pre_aprovadas = filtradas

    aprovadas_finais: list[SugestaoClinica] = []
    for idx, sug in enumerate(pre_aprovadas, start=1):
        fonte_norm, codigo_norm = normalizar_metadados_clinicos(
            fonte=sug.fonte_diretriz,
            referencia=sug.codigo_referencia,
            conteudo=sug.trecho_comprobatorio,
        )
        aprovadas_finais.append(
            SugestaoClinica(
                id=f"sug-{idx}",
                tipo=sug.tipo,
                nome=sug.nome,
                justificativa=sug.justificativa,
                fonte_diretriz=fonte_norm,
                codigo_referencia=codigo_norm,
                trecho_comprobatorio=sug.trecho_comprobatorio,
                status_auditoria="VERIFICADO",
                aceito=sug.aceito,
            )
        )

    return aprovadas_finais, bloqueadas
