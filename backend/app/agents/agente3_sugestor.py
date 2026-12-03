import json
from typing import Any

from pydantic import BaseModel

from app.schemas import AnamneseEstruturada, SugestaoClinica
from app.services.llm_service import gerar_estruturado
from app.services.rag_service import normalizar_metadados_clinicos

SYSTEM_INSTRUCTION_AGENTE3 = (
    "Você é um assistente clínico brasileiro estritamente baseado em evidências documentais. "
    "Analise a anamnese estruturada do paciente e os trechos oficiais fornecidos em evidencias_rag "
    "(PCDT, SIGTAP, TUSS, ROI, NICE). "
    "Sempre que houver respaldo nos trechos recuperados, proponha de forma equilibrada TANTO "
    "exames diagnósticos complementares (tipo='EXAME') QUANTO condutas terapêuticas/medicamentosas "
    "(tipo='MEDICAMENTO') e orientações clínicas (tipo='ORIENTACAO') citados nas evidências e "
    "pertinentes ao quadro clínico do paciente. "
    "REGRA ABSOLUTA DE LASTRO DOCUMENTAL: você SÓ PODE sugerir itens explicitamente fundamentados "
    "nos trechos fornecidos em evidencias_rag. Preencha obrigatoriamente fonte_diretriz usando "
    "EXCLUSIVAMENTE a sigla oficial ('PCDT', 'SIGTAP', 'TUSS', 'ROI' ou 'NICE', nunca nomes de "
    "arquivos .xlsx/.pdf/.csv), codigo_referencia com o código médico oficial da evidência "
    "(TUSS, SIGTAP, CID-10, DUT ou RN 465/2021 — nunca número de linha ou página de planilha) "
    "e trecho_comprobatorio (copiando fielmente o trecho literal do campo conteudo da evidência). "
    "DETALHAMENTO CLÍNICO OBRIGATÓRIO DE justificativa E POSOLOGIA LASTREADA: "
    "1) Redija justificativa clínica completa e estruturada (2 a 4 frases) correlacionando "
    "explicitamente os achados do paciente (queixa principal, tempo de evolução, comorbidades, "
    "fatores de risco e alergias declaradas) com a diretriz ou procedimento recuperado em evidencias_rag. "
    "2) Para sugestões do tipo 'MEDICAMENTO' ou 'ORIENTACAO', inclua posologia, dose, via de "
    "administração, duração do tratamento ou protocolo de execução SEMPRE que essas informações "
    "constarem nos trechos recuperados de evidencias_rag. "
    "3) Se o trecho recuperado citar apenas o fármaco ou procedimento sem detalhar posologia "
    "numérica, explicite a indicação clínica documentada no trecho e registre literalmente: "
    "'Posologia e esquema terapêutico a serem definidos pelo médico conforme protocolo clínico' — "
    "NUNCA invente miligramagens, intervalos ou doses ausentes da base. "
    "É terminantemente proibido inventar códigos SIGTAP/TUSS, diretrizes ou medicamentos fora do "
    "contexto enviado. Se nenhuma evidência fornecida for aplicável ao quadro, retorne sugestoes: []. "
    "Preencha id sequencialmente ('sug-1', 'sug-2', ...), status_auditoria='VERIFICADO' e aceito=true."
)


class SugestoesLLMOutput(BaseModel):
    sugestoes: list[SugestaoClinica]


def _normalizar_evidencias_rag(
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
                "fonte": fonte_norm,
                "arquivo": arquivo,
                "referencia": ref_norm,
                "conteudo": conteudo,
            }
        )
    return normalizadas


def sugerir_condutas(
    anamnese: AnamneseEstruturada,
    evidencias_rag: list[dict[str, Any]],
    gemini_client: Any = None,
    groq_client: Any = None,
) -> list[SugestaoClinica]:
    evidencias_normalizadas = _normalizar_evidencias_rag(evidencias_rag)
    if not evidencias_normalizadas:
        return []

    payload = {
        "anamnese": anamnese.model_dump(),
        "evidencias_rag": evidencias_normalizadas,
    }
    conteudo_usuario = json.dumps(payload, ensure_ascii=False)

    resultado = gerar_estruturado(
        system_instruction=SYSTEM_INSTRUCTION_AGENTE3,
        user_content=conteudo_usuario,
        response_schema=SugestoesLLMOutput,
        temperature=0.1,
        gemini_client=gemini_client,
        groq_client=groq_client,
    )

    sugestoes_limpas: list[SugestaoClinica] = []
    for idx, sug in enumerate(resultado.sugestoes, start=1):
        nome = sug.nome.strip()
        if not nome:
            continue
        fonte_norm, codigo_norm = normalizar_metadados_clinicos(
            fonte=sug.fonte_diretriz,
            referencia=sug.codigo_referencia,
            conteudo=sug.trecho_comprobatorio,
        )
        sugestoes_limpas.append(
            SugestaoClinica(
                id=sug.id.strip() or f"sug-{idx}",
                tipo=sug.tipo,
                nome=nome,
                justificativa=sug.justificativa.strip(),
                fonte_diretriz=fonte_norm,
                codigo_referencia=codigo_norm,
                trecho_comprobatorio=sug.trecho_comprobatorio.strip(),
                status_auditoria="VERIFICADO",
                aceito=sug.aceito,
            )
        )

    return sugestoes_limpas
