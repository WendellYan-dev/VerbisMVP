export type Falante = "MEDICO" | "PACIENTE";

export type PrioridadePergunta = "ALTA" | "MEDIA";

export type TipoSugestao = "EXAME" | "MEDICAMENTO" | "ORIENTACAO";

export type StatusAuditoria = "VERIFICADO" | "ADICIONADO_MEDICO";

export type StatusConsulta = "AGUARDANDO_REVISAO" | "APROVADA";

export interface HealthResponse {
  status: string;
  ambiente: string;
}

export interface SegmentoFala {
  falante: Falante;
  texto: string;
}

export interface TranscricaoDiarizada {
  segmentos: SegmentoFala[];
  transcricao_completa: string;
}

export interface SintomaItem {
  nome: string;
  duracao: string;
  intensidade: string;
}

export interface AnamneseEstruturada {
  queixa_principal: string;
  hda: string;
  sintomas: SintomaItem[];
  antecedentes: string;
  medicamentos_em_uso: string;
  alergias: string[];
  habitos: string;
}

export interface PerguntaSugerida {
  pergunta: string;
  prioridade: PrioridadePergunta;
  motivo: string;
}

export interface PerguntaRespondida {
  pergunta: string;
  prioridade: PrioridadePergunta;
  motivo: string;
  realizada: boolean;
  resposta: string;
}

export interface ReavaliarLacunasRequest {
  anamnese_atual: AnamneseEstruturada;
  perguntas_respondidas: PerguntaRespondida[];
}

export interface ItemSugeridoAutocomplete {
  nome: string;
  tipo: "EXAME" | "MEDICAMENTO";
  fonte_diretriz: string;
  codigo_referencia: string;
}

export interface SugestaoClinica {
  id: string;
  tipo: TipoSugestao;
  nome: string;
  justificativa: string;
  fonte_diretriz: string;
  codigo_referencia: string;
  trecho_comprobatorio: string;
  status_auditoria: StatusAuditoria;
  aceito: boolean;
}

export interface SugestaoBloqueada {
  item_original: string;
  tipo: string;
  motivo_bloqueio: string;
}

export interface DocumentoPaciente {
  resumo_clinico: string;
  orientacoes_paciente: string;
  exames_solicitados: string[];
  prescricao_aprovada: string[];
}

export interface SimulacaoResumo {
  id: string;
  titulo: string;
  descricao: string;
  paciente_exemplo: string;
}

export interface ConsultaResumoItem {
  uuid: string;
  paciente_nome: string;
  paciente_cpf?: string | null;
  status: StatusConsulta;
  queixa_principal: string;
  criado_em: string;
}

export interface ConsultasPaginadasResponse {
  items: ConsultaResumoItem[];
  total: number;
  page: number;
  per_page: number;
  total_pages: number;
}

export interface ProcessarSimulacaoRequest {
  paciente_nome: string;
  paciente_cpf?: string | null;
  paciente_whatsapp: string;
  consentimento_lgpd: boolean;
  caso_id: string;
}

export interface AprovacaoMedicaRequest {
  anamnese: AnamneseEstruturada;
  sugestoes_aprovadas: SugestaoClinica[];
  documento_paciente: DocumentoPaciente;
}

export interface ConsultaProcessadaResponse {
  uuid: string;
  status: StatusConsulta;
  paciente_nome: string;
  paciente_cpf?: string | null;
  paciente_whatsapp: string;
  consentimento_lgpd: boolean;
  criado_em: string;
  expira_em: string | null;
  transcricao: TranscricaoDiarizada;
  anamnese: AnamneseEstruturada;
  perguntas_sugeridas: PerguntaSugerida[];
  sugestoes_aprovadas: SugestaoClinica[];
  sugestoes_bloqueadas: SugestaoBloqueada[];
  documento_paciente: DocumentoPaciente;
}

export interface DocumentoPacientePublicoResponse {
  uuid: string;
  status: "APROVADA";
  paciente_nome: string;
  criado_em: string;
  expira_em: string;
  documento_paciente: DocumentoPaciente;
}
