from typing import Any

from pydantic import BaseModel

from app.schemas import AnamneseEstruturada, PerguntaSugerida
from app.services.llm_service import gerar_estruturado

MAX_PERGUNTAS_SUGERIDAS = 4

SYSTEM_INSTRUCTION_AGENTE2 = (
    "Você é um preceptor clínico ambulatorial experiente no Brasil. "
    "Analise cuidadosamente a anamnese estruturada fornecida e identifique no máximo 4 "
    "respostas vagas do paciente, contradições clínicas ou perguntas semiológicas essenciais "
    "esquecidas para a queixa principal relatada (por exemplo: dor torácica sem investigação "
    "de irradiação, sudorese, dispneia ou fatores de melhora/piora; ou campos críticos marcados "
    "como 'Não informado na consulta', como alergias, antecedentes ou medicamentos em uso). "
    "Para cada lacuna identificada, formule uma pergunta curta, direta e pronta para o médico "
    "fazer ao paciente, classifique a prioridade como 'ALTA' ou 'MEDIA' e explique o motivo "
    "clínico em 1 frase curta. Não sugira perguntas cujas respostas já estejam claramente "
    "registradas na anamnese."
)


class LacunasLLMOutput(BaseModel):
    perguntas_sugeridas: list[PerguntaSugerida]


def analisar_lacunas(
    anamnese: AnamneseEstruturada,
    gemini_client: Any = None,
    groq_client: Any = None,
) -> list[PerguntaSugerida]:
    conteudo_usuario = anamnese.model_dump_json()

    resultado = gerar_estruturado(
        system_instruction=SYSTEM_INSTRUCTION_AGENTE2,
        user_content=conteudo_usuario,
        response_schema=LacunasLLMOutput,
        temperature=0.2,
        gemini_client=gemini_client,
        groq_client=groq_client,
    )

    perguntas_limpas: list[PerguntaSugerida] = []
    vistas: set[str] = set()

    for item in resultado.perguntas_sugeridas:
        pergunta = item.pergunta.strip()
        motivo = item.motivo.strip()
        if not pergunta or not motivo:
            continue

        chave = pergunta.lower()
        if chave in vistas:
            continue
        vistas.add(chave)

        perguntas_limpas.append(
            PerguntaSugerida(
                pergunta=pergunta,
                prioridade=item.prioridade,
                motivo=motivo,
            )
        )
        if len(perguntas_limpas) >= MAX_PERGUNTAS_SUGERIDAS:
            break

    return perguntas_limpas
