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
  formData: FormData
): Promise<ConsultaProcessadaResponse> {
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

  const limite = tipo ? 12 : 6;
  const itens = await requisicao<ItemSugeridoAutocomplete[]>(
    `/api/rag/sugerir-itens?q=${encodeURIComponent(termo)}&limite=${limite}`,
    { signal }
  );

  if (!tipo) {
    return itens;
  }

  const daCategoria = itens.filter((item) => item.tipo === tipo);
  return daCategoria.length > 0 ? daCategoria.slice(0, 6) : itens.slice(0, 6);
}
