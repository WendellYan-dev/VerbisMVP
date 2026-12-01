import type {
  AprovacaoMedicaRequest,
  ConsultaProcessadaResponse,
  ConsultaResumoItem,
  DocumentoPacientePublicoResponse,
  HealthResponse,
  ProcessarSimulacaoRequest,
  SimulacaoResumo,
} from "../types/consulta";

export const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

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
  limite = 20
): Promise<ConsultaResumoItem[]> {
  return requisicao<ConsultaResumoItem[]>(
    `/api/consultas?limite=${encodeURIComponent(limite)}`
  );
}

export async function processarSimulacao(
  payload: ProcessarSimulacaoRequest
): Promise<ConsultaProcessadaResponse> {
  return requisicao<ConsultaProcessadaResponse>(
    "/api/consultas/processar-simulacao",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
}

export async function processarAudio(
  formData: FormData
): Promise<ConsultaProcessadaResponse> {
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
  uuid: string
): Promise<ConsultaProcessadaResponse> {
  return requisicao<ConsultaProcessadaResponse>(
    `/api/consultas/${encodeURIComponent(uuid)}`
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
