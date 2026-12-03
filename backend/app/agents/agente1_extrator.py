from typing import Any

from app.schemas import (
    MARCADOR_FALA_LIBRAS,
    AnamneseEstruturada,
    FichaAnamneseComplementar,
    TranscricaoDiarizada,
)
from app.services.llm_service import gerar_estruturado

NAO_INFORMADO = "Não informado na consulta"
VALORES_VAZIOS = {
    "",
    "null",
    "none",
    "n/a",
    "na",
    "-",
    "não informado",
    "nao informado",
    "não informado na consulta",
    "nao informado na consulta",
}

SYSTEM_INSTRUCTION_AGENTE1 = (
    "Você é um escriba médico rigoroso e fiel. Extraia EXCLUSIVAMENTE fatos "
    "explicitamente ditos na transcrição diarizada da consulta, produzindo uma "
    "anamnese clínica completa, clara e detalhada (jamais telegráfica ou "
    "excessivamente resumida). Descarte conversas sociais irrelevantes (clima, "
    "cumprimentos genéricos, trânsito). É terminantemente proibido inferir, "
    "deduzir ou inventar informações clínicas não mencionadas (Zero Alucinação). "
    "Normalização clínica: corrija erros fonéticos evidentes gerados pela transcrição "
    "de áudio para a grafia médica e farmacológica correta em português "
    "(exemplos: 'de pirona' ou 'di pirona' -> 'Dipirona'; 'azitromicina'; "
    "'penicilina'; 'panzimado' -> 'empanzinado'; 'máximo de cigarro' ou "
    "'máximo e meio' -> 'maço de cigarro' / 'maço e meio'), mantendo estritamente "
    "apenas fatos explicitamente mencionados na conversa. "
    "DETALHAMENTO OBRIGATÓRIO POR CAMPO (usando somente o que foi dito): "
    "1) hda: redija uma narrativa clínica completa, cronológica e bem estruturada "
    "integrando todos os elementos mencionados na fala — início e evolução temporal, "
    "localização anatômica exata, irradiação, caráter e intensidade da dor/sintoma, "
    "fatores desencadeantes, de piora ou de melhora, sintomas associados e "
    "NEGATIVAS PERTINENTES explicitamente relatadas pelo paciente (ex.: 'Nega febre, "
    "nega náuseas ou irradiação para membro superior esquerdo'). "
    "2) sintomas: registre cada sintoma distinto relatado separadamente, preservando "
    "nome, duracao e intensidade completos conforme descritos. "
    "3) medicamentos_em_uso: quando citados, detalhe nome do fármaco, concentração/dose, "
    "posologia/frequência, horário/via e finalidade relatada (ex.: 'Losartana 50 mg, "
    "1 comprimido pela manhã, uso contínuo para controle de hipertensão arterial'). "
    "4) alergias: normalize foneticamente o nome da substância e, sempre que o paciente "
    "descrever a reação apresentada, registre o nome principal da substância seguido "
    "da reação descrita entre parênteses (ex.: 'Dipirona (relata placas avermelhadas "
    "e coceira generalizada pelo corpo)'). Mantenha o nome da substância explícito "
    "antes dos parênteses. Se nenhuma alergia foi citada, retorne alergias: []. "
    "5) antecedentes: reúna de forma completa comorbidades prévias, cirurgias, "
    "internações e histórico familiar citados. "
    "6) habitos: detalhe integralmente tabagismo (tempo de uso e carga/quantidade), "
    "etilismo (tipo e frequência), atividade física (modalidade e frequência) e "
    "alimentação/hidratação quando mencionados. "
    "Se um campo textual principal (hda, antecedentes, medicamentos_em_uso, habitos) "
    "não tiver sido abordado na consulta, preencha exatamente com 'Não informado na consulta'. "
    "Se nenhum sintoma específico foi detalhado, retorne sintomas: []. "
    "REGRAS ESTRITAS ANTI-ALUCINAÇÃO PARA ficha_complementar: "
    "Preencha os campos opcionais de ficha_complementar EXCLUSIVAMENTE com o que foi "
    "explicitamente dito na transcrição (dados gerais, sinais vitais, avaliação clínica, "
    "distúrbios, avaliação postural, observacoes_gerais e objetivo_principal). "
    "Se uma condição, pergunta clínica, sinal vital ou dado cadastral NÃO foi mencionado "
    "na conversa, retorne estritamente null (JAMAIS marque false por omissão e JAMAIS "
    "preencha texto padrão como 'Não informado na consulta' dentro de ficha_complementar). "
    "Só retorne false em campos booleanos quando o paciente ou o médico negar "
    "explicitamente na conversa (exemplo: 'Não tenho diabetes' -> diabetes: false)."
)


INSTRUCAO_FALAS_LIBRAS = (
    "\n\nObservação sobre acessibilidade: as falas do [PACIENTE] iniciadas por "
    f"'{MARCADOR_FALA_LIBRAS}' foram sinalizadas pelo paciente surdo em Libras e "
    "traduzidas para o português durante a consulta. Trate-as como relato direto "
    "do próprio paciente, com a mesma fidelidade das falas orais: extraia delas "
    "queixa principal, HDA, sintomas (com duração e intensidade), alergias, "
    "medicamentos em uso e negativas pertinentes, interpretando respostas curtas "
    "('Sim.', 'Não.') à luz da pergunta do [MEDICO] imediatamente anterior. Não "
    "acrescente nada que não esteja escrito e não copie o marcador "
    f"'{MARCADOR_FALA_LIBRAS}' para os campos extraídos."
)


def _normalizar_campo_texto(valor: str | None) -> str:
    if valor is None:
        return NAO_INFORMADO
    limpo = valor.strip()
    if limpo.lower() in VALORES_VAZIOS:
        return NAO_INFORMADO
    return limpo


def _sanitizar_ficha_complementar(
    ficha: FichaAnamneseComplementar | None,
) -> FichaAnamneseComplementar | None:
    if ficha is None:
        return None

    dados_limpos: dict[str, Any] = {}
    tem_algum_dado = False

    for campo, valor in ficha.model_dump().items():
        if valor is None:
            dados_limpos[campo] = None
            continue
        if isinstance(valor, str):
            limpo = valor.strip()
            if limpo.lower() in VALORES_VAZIOS:
                dados_limpos[campo] = None
            else:
                dados_limpos[campo] = limpo
                tem_algum_dado = True
        else:
            dados_limpos[campo] = valor
            tem_algum_dado = True

    if not tem_algum_dado:
        return None

    return FichaAnamneseComplementar.model_validate(dados_limpos)


def extrair_anamnese(
    transcricao: TranscricaoDiarizada,
    gemini_client: Any = None,
    groq_client: Any = None,
) -> AnamneseEstruturada:
    transcricao_texto = transcricao.transcricao_completa.strip() or "\n".join(
        f"[{seg.falante}]: {seg.texto}" for seg in transcricao.segmentos
    )
    conteudo = (
        "Extraia a anamnese estruturada completa (narrativa cronológica em HDA, "
        "sintomas separados, medicamentos com dose/frequência, alergias com reação "
        "descrita, antecedentes, hábitos e ficha_complementar apenas com fatos "
        "explicitamente mencionados) a partir da transcrição abaixo:\n\n"
        f"{transcricao_texto}"
    )
    if MARCADOR_FALA_LIBRAS in transcricao_texto:
        conteudo += INSTRUCAO_FALAS_LIBRAS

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
        ficha_complementar=_sanitizar_ficha_complementar(
            bruta.ficha_complementar
        ),
    )
