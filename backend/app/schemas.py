import re
from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, field_validator, model_validator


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


class AnamneseEstruturada(BaseModel):
    queixa_principal: str
    hda: str
    sintomas: list[SintomaItem]
    antecedentes: str
    medicamentos_em_uso: str
    alergias: list[str]
    habitos: str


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
    criado_em: datetime
    expira_em: datetime
    documento_paciente: DocumentoPaciente
