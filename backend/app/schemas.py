import re
from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, field_validator, model_validator

# Prefixo das falas do [PACIENTE] sinalizadas em Libras e traduzidas ao vivo
MARCADOR_FALA_LIBRAS = "(Libras)"


def normalizar_cpf(cpf: str | None) -> str | None:
    if cpf is None:
        return None
    digitos = re.sub(r"\D", "", str(cpf))
    if not digitos:
        return None
    return digitos


def validar_e_normalizar_cpf(cpf: str | None) -> str | None:
    digitos = normalizar_cpf(cpf)
    if digitos is None:
        return None
    if len(digitos) != 11:
        raise ValueError(
            "CPF inválido: informe exatamente 11 dígitos numéricos (com ou sem pontuação)."
        )
    return digitos


class SegmentoFala(BaseModel):
    falante: Literal["MEDICO", "PACIENTE"]
    texto: str


class TranscricaoDiarizada(BaseModel):
    segmentos: list[SegmentoFala]
    transcricao_completa: str


class SintomaItem(BaseModel):
    nome: str
    duracao: str
    intensidade: str


class FichaAnamneseComplementar(BaseModel):
    # Dados gerais
    idade: Optional[str] = None
    sexo: Optional[str] = None
    data_nascimento: Optional[str] = None
    etnia: Optional[str] = None
    estado_civil: Optional[str] = None
    filhos: Optional[bool] = None
    filhos_quantidade_idades: Optional[str] = None
    endereco: Optional[str] = None
    telefone: Optional[str] = None
    email: Optional[str] = None
    profissao: Optional[str] = None
    indicacao: Optional[str] = None
    cidade_uf: Optional[str] = None

    # Sinais vitais
    pa: Optional[str] = None
    fc: Optional[str] = None
    temperatura: Optional[str] = None
    peso: Optional[str] = None
    altura: Optional[str] = None
    imc: Optional[str] = None

    # Avaliação clínica (True = Sim, False = Não explicitamente negado, None = Não citado)
    diabetes: Optional[bool] = None
    hipertensao_arterial: Optional[bool] = None
    tabagismo: Optional[bool] = None
    varizes: Optional[bool] = None
    epilepsia: Optional[bool] = None
    hipotensao_arterial: Optional[bool] = None
    proteses_dentarias: Optional[bool] = None
    lesoes: Optional[bool] = None
    cirurgias: Optional[bool] = None
    cirurgias_descricao: Optional[str] = None
    cirurgias_data: Optional[str] = None
    tratamentos_esteticos_anteriores: Optional[bool] = None
    exercicios_fisicos: Optional[bool] = None
    exercicios_frequencia: Optional[str] = None
    ingere_liquido_frequencia: Optional[bool] = None
    alimentacao_balanceada: Optional[bool] = None
    ingere_alcool: Optional[bool] = None
    ingere_alcool_tipo: Optional[str] = None
    ingere_chas: Optional[bool] = None
    ingere_chas_tipo: Optional[str] = None
    antecedentes_alergicos: Optional[bool] = None
    antecedentes_oncologicos: Optional[bool] = None
    gestante: Optional[bool] = None
    tratamento_medico_atual: Optional[bool] = None
    usa_ou_usou_acido: Optional[bool] = None
    cuidados_diarios: Optional[bool] = None
    usa_anticoncepcional: Optional[bool] = None
    ciclo_menstrual_regular: Optional[bool] = None
    equimose: Optional[bool] = None
    presenca_metais: Optional[bool] = None
    problema_ortopedico: Optional[bool] = None
    portador_marcapasso: Optional[bool] = None
    muito_tempo_sentado: Optional[bool] = None
    sensibilidade_dor: Optional[bool] = None

    # Distúrbios (True somente se citado)
    digestao: Optional[bool] = None
    caibras: Optional[bool] = None
    convulsoes: Optional[bool] = None
    fibromialgia: Optional[bool] = None
    ansiedade: Optional[bool] = None
    depressao: Optional[bool] = None
    respiratorio: Optional[bool] = None
    ciclo_menstrual: Optional[bool] = None
    outros_disturbios: Optional[str] = None

    # Avaliação postural (True somente se citado)
    cifose: Optional[bool] = None
    lordose: Optional[bool] = None
    escoliose: Optional[bool] = None
    joelho_valgo: Optional[bool] = None
    joelho_varo: Optional[bool] = None
    pe_cavo: Optional[bool] = None
    pe_plano: Optional[bool] = None
    pe_normal: Optional[bool] = None
    observacoes_posturais: Optional[str] = None

    # Campos finais da ficha
    observacoes_gerais: Optional[str] = None
    objetivo_principal: Optional[str] = None


class AnamneseEstruturada(BaseModel):
    queixa_principal: str
    hda: str
    sintomas: list[SintomaItem]
    antecedentes: str
    medicamentos_em_uso: str
    alergias: list[str]
    habitos: str
    ficha_complementar: Optional[FichaAnamneseComplementar] = None


class PerguntaSugerida(BaseModel):
    pergunta: str
    prioridade: Literal["ALTA", "MEDIA"]
    motivo: str


class PerguntaRespondida(BaseModel):
    pergunta: str
    prioridade: Literal["ALTA", "MEDIA"]
    motivo: str
    realizada: bool = False
    resposta: Optional[str] = None

    @model_validator(mode="after")
    def validar_resposta_obrigatoria(self) -> "PerguntaRespondida":
        if self.realizada and (self.resposta is None or not self.resposta.strip()):
            raise ValueError(
                "A resposta é obrigatória quando a pergunta foi marcada como realizada."
            )
        return self


class ReavaliarLacunasRequest(BaseModel):
    anamnese_atual: AnamneseEstruturada
    perguntas_respondidas: list[PerguntaRespondida]


class ItemSugeridoAutocomplete(BaseModel):
    nome: str
    tipo: Literal["EXAME", "MEDICAMENTO"]
    fonte_diretriz: str
    codigo_referencia: str


class SugestaoClinica(BaseModel):
    id: str
    tipo: Literal["EXAME", "MEDICAMENTO", "ORIENTACAO"]
    nome: str
    justificativa: str
    fonte_diretriz: str
    codigo_referencia: str
    trecho_comprobatorio: str
    status_auditoria: Literal["VERIFICADO", "ADICIONADO_MEDICO"] = "VERIFICADO"
    aceito: bool = True


class SugestaoBloqueada(BaseModel):
    item_original: str
    tipo: str
    motivo_bloqueio: str


class DocumentoPaciente(BaseModel):
    resumo_clinico: str
    orientacoes_paciente: str
    exames_solicitados: list[str]
    prescricao_aprovada: list[str]


class SimulacaoResumo(BaseModel):
    id: str
    titulo: str
    descricao: str
    paciente_exemplo: str


class ConsultaResumoItem(BaseModel):
    uuid: str
    paciente_nome: str
    paciente_cpf: Optional[str] = None
    status: Literal["AGUARDANDO_REVISAO", "APROVADA"]
    queixa_principal: str
    criado_em: datetime
    acessibilidade_libras: bool = False

    @field_validator("paciente_cpf", mode="before")
    @classmethod
    def _normalizar_cpf_resumo(cls, valor: Optional[str]) -> Optional[str]:
        return validar_e_normalizar_cpf(valor)


class ConsultasPaginadasResponse(BaseModel):
    items: list[ConsultaResumoItem]
    total: int
    page: int
    per_page: int
    total_pages: int


class ProcessarSimulacaoRequest(BaseModel):
    paciente_nome: str
    paciente_cpf: Optional[str] = None
    paciente_whatsapp: str
    consentimento_lgpd: bool
    caso_id: str
    acessibilidade_libras: bool = False

    @field_validator("paciente_cpf", mode="before")
    @classmethod
    def _normalizar_cpf_simulacao(cls, valor: Optional[str]) -> Optional[str]:
        return validar_e_normalizar_cpf(valor)


class AprovacaoMedicaRequest(BaseModel):
    anamnese: AnamneseEstruturada
    sugestoes_aprovadas: list[SugestaoClinica]
    documento_paciente: DocumentoPaciente


class ConsultaProcessadaResponse(BaseModel):
    uuid: str
    status: Literal["AGUARDANDO_REVISAO", "APROVADA"]
    paciente_nome: str
    paciente_cpf: Optional[str] = None
    paciente_whatsapp: str
    consentimento_lgpd: bool
    acessibilidade_libras: bool = False
    criado_em: datetime
    expira_em: Optional[datetime] = None
    transcricao: TranscricaoDiarizada
    anamnese: AnamneseEstruturada
    perguntas_sugeridas: list[PerguntaSugerida]
    sugestoes_aprovadas: list[SugestaoClinica]
    sugestoes_bloqueadas: list[SugestaoBloqueada]
    documento_paciente: DocumentoPaciente

    @field_validator("paciente_cpf", mode="before")
    @classmethod
    def _normalizar_cpf_response(cls, valor: Optional[str]) -> Optional[str]:
        return validar_e_normalizar_cpf(valor)


class DocumentoPacientePublicoResponse(BaseModel):
    uuid: str
    status: Literal["APROVADA"]
    paciente_nome: str
    paciente_cpf: Optional[str] = None
    acessibilidade_libras: bool = False
    criado_em: datetime
    expira_em: datetime
    anamnese: Optional[AnamneseEstruturada] = None
    documento_paciente: DocumentoPaciente

    @field_validator("paciente_cpf", mode="before")
    @classmethod
    def _normalizar_cpf_publico(cls, valor: Optional[str]) -> Optional[str]:
        return validar_e_normalizar_cpf(valor)


class TranscricaoTempoRealResponse(BaseModel):
    texto: str

