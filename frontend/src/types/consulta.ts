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

export interface FichaAnamneseComplementar {
  // Dados gerais
  idade?: string | null;
  sexo?: string | null;
  data_nascimento?: string | null;
  etnia?: string | null;
  estado_civil?: string | null;
  filhos?: boolean | null;
  filhos_quantidade_idades?: string | null;
  endereco?: string | null;
  telefone?: string | null;
  email?: string | null;
  profissao?: string | null;
  indicacao?: string | null;
  cidade_uf?: string | null;

  // Sinais vitais
  pa?: string | null;
  fc?: string | null;
  temperatura?: string | null;
  peso?: string | null;
  altura?: string | null;
  imc?: string | null;

  // Avaliação clínica
  diabetes?: boolean | null;
  hipertensao_arterial?: boolean | null;
  tabagismo?: boolean | null;
  varizes?: boolean | null;
  epilepsia?: boolean | null;
  hipotensao_arterial?: boolean | null;
  proteses_dentarias?: boolean | null;
  lesoes?: boolean | null;
  cirurgias?: boolean | null;
  cirurgias_descricao?: string | null;
  cirurgias_data?: string | null;
  tratamentos_esteticos_anteriores?: boolean | null;
  exercicios_fisicos?: boolean | null;
  exercicios_frequencia?: string | null;
  ingere_liquido_frequencia?: boolean | null;
  alimentacao_balanceada?: boolean | null;
  ingere_alcool?: boolean | null;
  ingere_alcool_tipo?: string | null;
  ingere_chas?: boolean | null;
  ingere_chas_tipo?: string | null;
  antecedentes_alergicos?: boolean | null;
  antecedentes_oncologicos?: boolean | null;
  gestante?: boolean | null;
  tratamento_medico_atual?: boolean | null;
  usa_ou_usou_acido?: boolean | null;
  cuidados_diarios?: boolean | null;
  usa_anticoncepcional?: boolean | null;
  ciclo_menstrual_regular?: boolean | null;
  equimose?: boolean | null;
  presenca_metais?: boolean | null;
  problema_ortopedico?: boolean | null;
  portador_marcapasso?: boolean | null;
  muito_tempo_sentado?: boolean | null;
  sensibilidade_dor?: boolean | null;

  // Distúrbios
  digestao?: boolean | null;
  caibras?: boolean | null;
  convulsoes?: boolean | null;
  fibromialgia?: boolean | null;
  ansiedade?: boolean | null;
  depressao?: boolean | null;
  respiratorio?: boolean | null;
  ciclo_menstrual?: boolean | null;
  outros_disturbios?: string | null;

  // Avaliação postural
  cifose?: boolean | null;
  lordose?: boolean | null;
  escoliose?: boolean | null;
  joelho_valgo?: boolean | null;
  joelho_varo?: boolean | null;
  pe_cavo?: boolean | null;
  pe_plano?: boolean | null;
  pe_normal?: boolean | null;
  observacoes_posturais?: string | null;

  // Campos finais da ficha
  observacoes_gerais?: string | null;
  objetivo_principal?: string | null;
}

export interface AnamneseEstruturada {
  queixa_principal: string;
  hda: string;
  sintomas: SintomaItem[];
  antecedentes: string;
  medicamentos_em_uso: string;
  alergias: string[];
  habitos: string;
  ficha_complementar?: FichaAnamneseComplementar | null;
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
  acessibilidade_libras?: boolean;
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
  acessibilidade_libras?: boolean;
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
  acessibilidade_libras?: boolean;
  criado_em: string;
  expira_em: string | null;
  transcricao: TranscricaoDiarizada;
  anamnese: AnamneseEstruturada;
  perguntas_sugeridas: PerguntaSugerida[];
  sugestoes_aprovadas: SugestaoClinica[];
  sugestoes_bloqueadas: SugestaoBloqueada[];
  documento_paciente: DocumentoPaciente;
}

export interface TranscricaoTempoRealResponse {
  texto: string;
}

/** Turno do paciente em Libras exibido na linha do tempo ao vivo. */
export interface TurnoLibrasPacienteAoVivo {
  id: string;
  texto: string;
  textoOriginal: string;
  contextoMedico: string | null;
  criadoEm: number;
  editado: boolean;
}

/** Turno do paciente sinalizado em Libras e serializado para o pipeline. */
export interface TurnoLibrasPacienteSerializado {
  texto: string;
  contexto_medico: string | null;
  registrado_em_ms: number;
}

export interface DocumentoPacientePublicoResponse {
  uuid: string;
  status: "APROVADA";
  paciente_nome: string;
  paciente_cpf?: string | null;
  acessibilidade_libras?: boolean;
  criado_em: string;
  expira_em: string;
  anamnese?: AnamneseEstruturada | null;
  documento_paciente: DocumentoPaciente;
}
