from typing import Any

from app.schemas import AnamneseEstruturada, TranscricaoDiarizada
from app.services.llm_service import gerar_estruturado

NAO_INFORMADO = "Não informado na consulta"
VALORES_VAZIOS = {"", "null", "none", "n/a", "na", "-"}

SYSTEM_INSTRUCTION_AGENTE1 = (
    "Você é um escriba médico rigoroso e fiel. Extraia EXCLUSIVAMENTE fatos "
    "explicitamente ditos na transcrição diarizada da consulta. Descarte conversas "
    "sociais irrelevantes (clima, cumprimentos genéricos, trânsito). É terminantemente "
    "proibido inferir, deduzir ou inventar informações clínicas não mencionadas. "
    "Normalização clínica: corrija erros fonéticos evidentes gerados pela transcrição "
    "de áudio para a grafia médica e farmacológica correta em português "
    "(exemplos: 'de pirona' ou 'di pirona' -> 'Dipirona'; 'panzimado' -> 'empanzinado'; "
    "'máximo de cigarro' ou 'máximo e meio' -> 'maço de cigarro' / 'maço e meio'), "
    "mantendo estritamente apenas fatos explicitamente mencionados na conversa, "
    "sem jamais inferir ou inventar informações. "
    "Se um campo textual (hda, antecedentes, medicamentos_em_uso, habitos) não tiver "
    "sido abordado na consulta, preencha exatamente com 'Não informado na consulta'. "
    "Se nenhuma alergia foi citada, retorne alergias: []. "
    "Se nenhum sintoma específico foi detalhado, retorne sintomas: []."
)


def _normalizar_campo_texto(valor: str | None) -> str:
    if valor is None:
        return NAO_INFORMADO
    limpo = valor.strip()
    if limpo.lower() in VALORES_VAZIOS:
        return NAO_INFORMADO
    return limpo


def extrair_anamnese(
    transcricao: TranscricaoDiarizada,
    gemini_client: Any = None,
    groq_client: Any = None,
) -> AnamneseEstruturada:
    conteudo = transcricao.transcricao_completa.strip() or "\n".join(
        f"[{seg.falante}]: {seg.texto}" for seg in transcricao.segmentos
    )

    bruta = gerar_estruturado(
        system_instruction=SYSTEM_INSTRUCTION_AGENTE1,
        user_content=conteudo,
        response_schema=AnamneseEstruturada,
        temperature=0.0,
        gemini_client=gemini_client,
        groq_client=groq_client,
    )

    alergias_limpas = [
        item.strip()
        for item in bruta.alergias
        if item and item.strip().lower() not in VALORES_VAZIOS
    ]

    return AnamneseEstruturada(
        queixa_principal=_normalizar_campo_texto(bruta.queixa_principal),
        hda=_normalizar_campo_texto(bruta.hda),
        sintomas=bruta.sintomas,
        antecedentes=_normalizar_campo_texto(bruta.antecedentes),
        medicamentos_em_uso=_normalizar_campo_texto(bruta.medicamentos_em_uso),
        alergias=alergias_limpas,
        habitos=_normalizar_campo_texto(bruta.habitos),
    )
