import json
from typing import Any

from pydantic import BaseModel

from app.schemas import AnamneseEstruturada, SugestaoClinica
from app.services.llm_service import gerar_estruturado

SYSTEM_INSTRUCTION_AGENTE3 = (
    "Você é um assistente clínico brasileiro estritamente baseado em evidências documentais. "
    "Analise a anamnese estruturada do paciente e os trechos oficiais fornecidos em evidencias_rag "
    "(PCDT, SIGTAP, TUSS, Rol ANS, NICE). "
    "Sempre que houver respaldo nos trechos recuperados, proponha de forma equilibrada TANTO "
    "exames diagnósticos complementares (tipo='EXAME') QUANTO condutas terapêuticas/medicamentosas "
    "(tipo='MEDICAMENTO') e orientações clínicas (tipo='ORIENTACAO') citados nas evidências e "
    "pertinentes ao quadro clínico do paciente. "
    "REGRA ABSOLUTA DE LASTRO DOCUMENTAL: você SÓ PODE sugerir itens explicitamente fundamentados "
    "nos trechos fornecidos em evidencias_rag. Preencha obrigatoriamente fonte_diretriz, "
    "codigo_referencia (copiando o código TUSS/SIGTAP/CID-10 ou a referência exata do registro) "
    "e trecho_comprobatorio (copiando fielmente o trecho literal do campo conteudo da evidência). "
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

        normalizadas.append(
            {
                "fonte": fonte,
                "arquivo": arquivo,
                "referencia": referencia,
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
        sugestoes_limpas.append(
            SugestaoClinica(
                id=sug.id.strip() or f"sug-{idx}",
                tipo=sug.tipo,
                nome=nome,
                justificativa=sug.justificativa.strip(),
                fonte_diretriz=sug.fonte_diretriz.strip(),
                codigo_referencia=sug.codigo_referencia.strip(),
                trecho_comprobatorio=sug.trecho_comprobatorio.strip(),
                status_auditoria="VERIFICADO",
                aceito=sug.aceito,
            )
        )

    return sugestoes_limpas
