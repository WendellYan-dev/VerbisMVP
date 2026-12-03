import type {
  AprovacaoMedicaRequest,
  ConsultaProcessadaResponse,
  ConsultaResumoItem,
  ConsultasPaginadasResponse,
  DocumentoPacientePublicoResponse,
  HealthResponse,
  ItemSugeridoAutocomplete,
  ProcessarSimulacaoRequest,
  ReavaliarLacunasRequest,
  SimulacaoResumo,
  TranscricaoTempoRealResponse,
} from "../types/consulta";

export const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

export function normalizarCpf(cpf?: string | null): string {
  if (!cpf) return "";
  return cpf.replace(/\D/g, "").slice(0, 11);
}

export function formatarCpf(cpf?: string | null): string {
  const digitos = normalizarCpf(cpf);
  if (digitos.length === 0) return "";
  if (digitos.length <= 3) return digitos;
  if (digitos.length <= 6) {
    return `${digitos.slice(0, 3)}.${digitos.slice(3)}`;
  }
  if (digitos.length <= 9) {
    return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6)}`;
  }
  return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-${digitos.slice(9, 11)}`;
}

const FALLBACK_CODIGO_FONTE: Record<string, string> = {
  PCDT: "Protocolo MS",
  SIGTAP: "Tabela SUS",
  TUSS: "Terminologia ANS",
  ROI: "RN 465/2021",
  NICE: "Diretriz NICE",
};

const PADRAO_REF_PLANILHA =
  /(?:p[aá]gina\s*\d*|planilha|sheet\s*\d*|\blinha\s*\d+|anexo\s*i[\s_-]|rol\s+de\s+procedimentos|mapeamento\s+(?:ativos|inativos)|situa[çc][aã]o\s+das\s+tabelas|\.(?:xlsx|xls|csv|pdf|json|txt|md)\b)/i;

function removerAcentos(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function normalizarExibicaoFonte(
  fonteDiretriz?: string | null,
  codigoReferencia?: string | null
): { fonte: string; codigo: string } {
  const fonteBruta = (fonteDiretriz ?? "").trim();
  const codigoBruto = (codigoReferencia ?? "").trim();

  if (removerAcentos(fonteBruta).toLowerCase() === "decisao medica") {
    const codigoLimpo =
      codigoBruto && !PADRAO_REF_PLANILHA.test(codigoBruto)
        ? codigoBruto
        : "Manual";
    return { fonte: "Decisão Médica", codigo: codigoLimpo };
  }

  const prefixoFonte = fonteBruta.split(/[—|]/)[0]?.trim() || fonteBruta;
  const candidatosFonte = [prefixoFonte, fonteBruta, codigoBruto];
  let fonte = "PCDT";

  for (const cand of candidatosFonte) {
    const upper = removerAcentos(cand).toUpperCase();
    if (!upper) continue;
    if (upper.includes("PCDT")) {
      fonte = "PCDT";
      break;
    }
    if (upper.includes("SIGTAP")) {
      fonte = "SIGTAP";
      break;
    }
    if (upper.includes("TUSS")) {
      fonte = "TUSS";
      break;
    }
    if (
      upper.includes("ROI_ANS") ||
      upper.includes("ROL_ANS") ||
      upper.includes("ROL") ||
      upper.includes("ROI") ||
      upper.includes("ANS")
    ) {
      fonte = "ROI";
      break;
    }
    if (upper.includes("NICE")) {
      fonte = "NICE";
      break;
    }
  }

  const refSuja = !codigoBruto || PADRAO_REF_PLANILHA.test(codigoBruto);

  if (fonte === "SIGTAP") {
    const sigtapMatch = codigoBruto.match(
      /\b(\d{2}\.\d{2}\.\d{2}\.\d{3}-\d|\d{9,10})\b/
    );
    if (sigtapMatch) return { fonte, codigo: sigtapMatch[1] };
    const tussMatch = codigoBruto.match(/\b(\d{8})\b/);
    if (tussMatch) return { fonte, codigo: tussMatch[1] };
    return { fonte, codigo: FALLBACK_CODIGO_FONTE.SIGTAP };
  }

  if (fonte === "TUSS") {
    const tussMatch = codigoBruto.match(/\b(\d{8})\b/);
    if (tussMatch) return { fonte, codigo: tussMatch[1] };
    if (!refSuja && /\d/.test(codigoBruto)) {
      return { fonte, codigo: codigoBruto };
    }
    return { fonte, codigo: FALLBACK_CODIGO_FONTE.TUSS };
  }

  if (fonte === "PCDT") {
    if (!refSuja) {
      const cidRotulado = codigoBruto.match(
        /cid[-\s]*10\s*[:#-]?\s*([A-Z]\d{2}(?:\.\d{1,2})?)\b/i
      );
      if (cidRotulado) {
        return { fonte, codigo: `CID-10: ${cidRotulado[1].toUpperCase()}` };
      }
      if (/^[A-Z]\d{2}(?:\.\d{1,2})?$/i.test(codigoBruto)) {
        return { fonte, codigo: `CID-10: ${codigoBruto.toUpperCase()}` };
      }
      if (/\d/.test(codigoBruto)) {
        return { fonte, codigo: codigoBruto };
      }
    }
    const cidEmbutido = codigoBruto.match(/\b([A-Z]\d{2}(?:\.\d{1,2})?)\b/);
    if (cidEmbutido) {
      return { fonte, codigo: `CID-10: ${cidEmbutido[1].toUpperCase()}` };
    }
    return { fonte, codigo: FALLBACK_CODIGO_FONTE.PCDT };
  }

  if (fonte === "ROI") {
    const dutMatch = codigoBruto.match(/\bDUT\s*[:#-]?\s*(\d{1,4})\b/i);
    if (dutMatch) return { fonte, codigo: `DUT ${dutMatch[1]}` };
    const rnMatch = `${codigoBruto} ${fonteBruta}`.match(
      /\bRN[\s_-]*(\d{2,4})[/\-](\d{4})\b/i
    );
    if (rnMatch) return { fonte, codigo: `RN ${rnMatch[1]}/${rnMatch[2]}` };
    if (!refSuja && /\d/.test(codigoBruto)) {
      return { fonte, codigo: codigoBruto };
    }
    return { fonte, codigo: FALLBACK_CODIGO_FONTE.ROI };
  }

  if (fonte === "NICE") {
    const niceMatch = codigoBruto.match(
      /\b((?:NG|CG|TA|QS|PH|DG|MTG|IPG)\s*\d{1,4})\b/i
    );
    if (niceMatch) {
      return { fonte, codigo: niceMatch[1].replace(/\s+/g, "").toUpperCase() };
    }
    if (!refSuja && /\d/.test(codigoBruto)) {
      return { fonte, codigo: codigoBruto };
    }
    return { fonte, codigo: FALLBACK_CODIGO_FONTE.NICE };
  }

  return {
    fonte,
    codigo: refSuja ? FALLBACK_CODIGO_FONTE[fonte] || "Referência Clínica" : codigoBruto,
  };
}

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function extrairMensagemErro(response: Response): Promise<string> {
  try {
    const data: unknown = await response.json();
    if (data && typeof data === "object" && "detail" in data) {
      const detail = (data as { detail: unknown }).detail;
      if (typeof detail === "string" && detail.trim()) {
        return detail;
      }
      if (Array.isArray(detail)) {
        const mensagens = detail
          .map((item) =>
            item && typeof item === "object" && "msg" in item
              ? String((item as { msg: unknown }).msg)
              : JSON.stringify(item)
          )
          .filter(Boolean);
        if (mensagens.length > 0) {
          return mensagens.join("; ");
        }
      }
    }
  } catch {
    // Fallback para mensagem padrão de status HTTP
  }
  return `Erro na requisição HTTP (${response.status} ${response.statusText || ""}).`.trim();
}

async function requisicao<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, init);

  if (!response.ok) {
    const detail = await extrairMensagemErro(response);
    throw new ApiError(response.status, detail);
  }

  return (await response.json()) as T;
}

export async function verificarSaude(): Promise<HealthResponse> {
  return requisicao<HealthResponse>("/health");
}

export async function listarSimulacoes(): Promise<SimulacaoResumo[]> {
  return requisicao<SimulacaoResumo[]>("/api/consultas/simulacoes");
}

export async function listarConsultas(
  params?: { page?: number; per_page?: number; q?: string },
  signal?: AbortSignal
): Promise<ConsultasPaginadasResponse> {
  const search = new URLSearchParams();
  if (params?.page !== undefined) {
    search.set("page", String(params.page));
  }
  if (params?.per_page !== undefined) {
    search.set("per_page", String(params.per_page));
  }
  const termo = params?.q?.trim();
  if (termo) {
    search.set("q", termo);
  }
  const query = search.toString();
  return requisicao<ConsultasPaginadasResponse>(
    `/api/consultas${query ? `?${query}` : ""}`,
    { signal }
  );
}

export async function buscarConsultasPaciente(
  params: { cpf?: string; nome?: string },
  signal?: AbortSignal
): Promise<ConsultaResumoItem[]> {
  const search = new URLSearchParams();
  const cpfLimpo = normalizarCpf(params.cpf);
  if (cpfLimpo) {
    search.set("cpf", cpfLimpo);
  }
  const nomeLimpo = params.nome?.trim();
  if (nomeLimpo) {
    search.set("nome", nomeLimpo);
  }
  const query = search.toString();
  return requisicao<ConsultaResumoItem[]>(
    `/api/consultas/buscar${query ? `?${query}` : ""}`,
    { signal }
  );
}

export async function processarSimulacao(
  payload: ProcessarSimulacaoRequest
): Promise<ConsultaProcessadaResponse> {
  const cpfLimpo = normalizarCpf(payload.paciente_cpf);
  const bodyPayload: ProcessarSimulacaoRequest = {
    ...payload,
    paciente_cpf: cpfLimpo ? cpfLimpo : null,
    acessibilidade_libras: Boolean(payload.acessibilidade_libras),
  };
  return requisicao<ConsultaProcessadaResponse>(
    "/api/consultas/processar-simulacao",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyPayload),
    }
  );
}

export async function processarAudio(
  formData: FormData,
  opcoes?: {
    acessibilidadeLibras?: boolean;
    transcricao_libras_paciente?: string;
  }
): Promise<ConsultaProcessadaResponse> {
  if (opcoes && opcoes.acessibilidadeLibras !== undefined) {
    formData.set("acessibilidade_libras", String(opcoes.acessibilidadeLibras));
  } else if (!formData.has("acessibilidade_libras")) {
    formData.set("acessibilidade_libras", "false");
  }
  const transcricaoLibras = opcoes?.transcricao_libras_paciente?.trim();
  if (transcricaoLibras) {
    formData.set("transcricao_libras_paciente", transcricaoLibras);
  }
  const cpfRaw = formData.get("paciente_cpf");
  if (typeof cpfRaw === "string") {
    const cpfLimpo = normalizarCpf(cpfRaw);
    if (cpfLimpo) {
      formData.set("paciente_cpf", cpfLimpo);
    } else {
      formData.delete("paciente_cpf");
    }
  }
  return requisicao<ConsultaProcessadaResponse>(
    "/api/consultas/processar-audio",
    {
      method: "POST",
      body: formData,
    }
  );
}

function extensaoParaBlobDeAudio(tipo: string): string {
  const mime = tipo.toLowerCase();
  if (mime.includes("mp4") || mime.includes("m4a") || mime.includes("aac")) {
    return "m4a";
  }
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  return "webm";
}

export async function transcreverTempoReal(
  audioBlob: Blob,
  signal?: AbortSignal
): Promise<TranscricaoTempoRealResponse> {
  const formData = new FormData();
  const extensao = extensaoParaBlobDeAudio(audioBlob.type || "");
  formData.append("audio", audioBlob, `trecho-ao-vivo-${Date.now()}.${extensao}`);
  const resposta = await requisicao<TranscricaoTempoRealResponse>(
    "/api/consultas/transcrever-tempo-real",
    {
      method: "POST",
      body: formData,
      signal,
    }
  );
  return { texto: (resposta?.texto ?? "").trim() };
}

export async function complementarAudio(
  uuid: string,
  formData: FormData
): Promise<ConsultaProcessadaResponse> {
  return requisicao<ConsultaProcessadaResponse>(
    `/api/consultas/${encodeURIComponent(uuid)}/complementar-audio`,
    {
      method: "POST",
      body: formData,
    }
  );
}

export async function obterConsulta(
  uuid: string,
  signal?: AbortSignal
): Promise<ConsultaProcessadaResponse> {
  return requisicao<ConsultaProcessadaResponse>(
    `/api/consultas/${encodeURIComponent(uuid)}`,
    { signal }
  );
}

export async function salvarRascunho(
  uuid: string,
  payload: AprovacaoMedicaRequest
): Promise<ConsultaProcessadaResponse> {
  return requisicao<ConsultaProcessadaResponse>(
    `/api/consultas/${encodeURIComponent(uuid)}/rascunho`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
}

export async function aprovarConsulta(
  uuid: string,
  payload: AprovacaoMedicaRequest
): Promise<ConsultaProcessadaResponse> {
  return requisicao<ConsultaProcessadaResponse>(
    `/api/consultas/${encodeURIComponent(uuid)}/aprovar`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
}

export async function obterDocumentoPaciente(
  uuid: string
): Promise<DocumentoPacientePublicoResponse> {
  return requisicao<DocumentoPacientePublicoResponse>(
    `/api/consultas/${encodeURIComponent(uuid)}/documento-paciente`
  );
}

export async function reavaliarLacunas(
  uuid: string,
  payload: ReavaliarLacunasRequest
): Promise<ConsultaProcessadaResponse> {
  return requisicao<ConsultaProcessadaResponse>(
    `/api/consultas/${encodeURIComponent(uuid)}/reavaliar-lacunas`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
}

export async function sugerirItensClinicos(
  query: string,
  tipo?: "EXAME" | "MEDICAMENTO",
  signal?: AbortSignal
): Promise<ItemSugeridoAutocomplete[]> {
  const termo = query.trim();
  if (termo.length < 2) {
    return [];
  }

  const search = new URLSearchParams({
    q: termo,
    limite: String(tipo ? 8 : 6),
  });
  if (tipo) {
    search.set("tipo", tipo);
  }

  const itens = await requisicao<ItemSugeridoAutocomplete[]>(
    `/api/rag/sugerir-itens?${search.toString()}`,
    { signal }
  );

  const higienizados = itens.map((item) => {
    const norm = normalizarExibicaoFonte(
      item.fonte_diretriz,
      item.codigo_referencia
    );
    return {
      ...item,
      fonte_diretriz: norm.fonte,
      codigo_referencia: norm.codigo,
    };
  });

  if (!tipo) {
    return higienizados.slice(0, 6);
  }

  const daCategoria = higienizados.filter((item) => item.tipo === tipo);
  return daCategoria.length > 0
    ? daCategoria.slice(0, 6)
    : higienizados.slice(0, 6);
}
