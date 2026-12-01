import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  History,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError, listarConsultas, verificarSaude } from "../services/api";
import type { ConsultaResumoItem } from "../types/consulta";
import { LogoVerbis } from "./LogoVerbis";

interface HeaderVerbisProps {
  onNovaConsulta?: () => void;
  consultaAtivaUuid?: string;
}

function formatarDataHora(isoString: string): string {
  try {
    const data = new Date(isoString);
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(data);
  } catch {
    return isoString;
  }
}

export function HeaderVerbis({
  onNovaConsulta,
  consultaAtivaUuid,
}: HeaderVerbisProps) {
  const navigate = useNavigate();

  const [apiStatus, setApiStatus] = useState<"checking" | "online" | "offline">(
    "checking"
  );
  const [drawerAberto, setDrawerAberto] = useState(false);
  const [consultas, setConsultas] = useState<ConsultaResumoItem[]>([]);
  const [carregandoHistorico, setCarregandoHistorico] = useState(false);
  const [erroHistorico, setErroHistorico] = useState<string | null>(null);

  const checarSaude = useCallback(async () => {
    try {
      await verificarSaude();
      setApiStatus("online");
    } catch {
      setApiStatus("offline");
    }
  }, []);

  const carregarHistorico = useCallback(async () => {
    setCarregandoHistorico(true);
    setErroHistorico(null);
    try {
      const lista = await listarConsultas(20);
      setConsultas(lista);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : "Não foi possível carregar o histórico. Verifique se o backend está ativo.";
      setErroHistorico(msg);
    } finally {
      setCarregandoHistorico(false);
    }
  }, []);

  useEffect(() => {
    void checarSaude();
    const intervalo = window.setInterval(() => {
      void checarSaude();
    }, 30000);
    return () => window.clearInterval(intervalo);
  }, [checarSaude]);

  useEffect(() => {
    if (!drawerAberto) return;
    void carregarHistorico();

    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDrawerAberto(false);
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [drawerAberto, carregarHistorico]);

  const handleClickLogo = () => {
    if (onNovaConsulta) {
      onNovaConsulta();
    }
    navigate("/");
  };

  const handleSelecionarConsulta = (uuid: string) => {
    setDrawerAberto(false);
    navigate(`/consulta/${uuid}`);
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={handleClickLogo}
            className="flex min-h-[48px] cursor-pointer items-center rounded-lg pr-2 text-left transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60]"
            aria-label="Ir para nova consulta Verbis"
          >
            <LogoVerbis mostrarSubtitulo />
          </button>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Selo institucional CFM / LGPD */}
            <span
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-[#0B3B60]"
              title="Resolução CFM nº 2.454/2026 e Lei Geral de Proteção de Dados"
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" />
              <span className="sm:hidden">CFM • LGPD</span>
              <span className="hidden sm:inline">CFM 2.454/2026 • LGPD</span>
            </span>

            {/* Indicador em tempo real da saúde do backend */}
            <button
              type="button"
              onClick={() => void checarSaude()}
              title="Verificar conexão com a API local"
              className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] ${
                apiStatus === "online"
                  ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]"
                  : apiStatus === "offline"
                    ? "border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]"
                    : "border-slate-200 bg-slate-100 text-slate-600"
              }`}
            >
              {apiStatus === "online" ? (
                <>
                  <Wifi className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden md:inline">API Online</span>
                </>
              ) : apiStatus === "offline" ? (
                <>
                  <WifiOff className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden md:inline">API Offline</span>
                </>
              ) : (
                <>
                  <span className="h-2 w-2 rounded-full bg-slate-400" />
                  <span className="hidden md:inline">Verificando</span>
                </>
              )}
            </button>

            {/* Botão Histórico */}
            <button
              type="button"
              onClick={() => setDrawerAberto(true)}
              className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-[#0B3B60] transition-colors hover:border-[#0B3B60]/30 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60]"
            >
              <History className="h-4 w-4 shrink-0 text-[#0D9488]" />
              <span>Histórico</span>
            </button>
          </div>
        </div>
      </header>

      {/* Drawer lateral responsivo de Histórico de Consultas */}
      {drawerAberto ? (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Histórico de consultas recentes"
        >
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setDrawerAberto(false)}
          />

          <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-[#0B3B60]">
                  Histórico de consultas
                </h2>
                <p className="text-xs text-slate-500">
                  Atendimentos recentes salvos no ambiente local
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void carregarHistorico()}
                  className="inline-flex min-h-[48px] min-w-[48px] cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#0B3B60]"
                  aria-label="Atualizar histórico"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${carregandoHistorico ? "animate-spin" : ""}`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerAberto(false)}
                  className="inline-flex min-h-[48px] min-w-[48px] cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                  aria-label="Fechar histórico"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {carregandoHistorico ? (
                <div className="space-y-3" aria-busy="true">
                  {[1, 2, 3].map((item) => (
                    <div
                      key={item}
                      className="h-24 animate-pulse rounded-xl border border-slate-200 bg-slate-100"
                    />
                  ))}
                </div>
              ) : erroHistorico ? (
                <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#DC2626]">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-medium">{erroHistorico}</p>
                      <button
                        type="button"
                        onClick={() => void carregarHistorico()}
                        className="mt-3 inline-flex min-h-[48px] cursor-pointer items-center rounded-lg border border-[#FECACA] bg-white px-4 text-xs font-semibold text-[#DC2626] hover:bg-red-50"
                      >
                        Tentar novamente
                      </button>
                    </div>
                  </div>
                </div>
              ) : consultas.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center">
                  <History className="mx-auto h-8 w-8 text-slate-400" />
                  <p className="mt-3 text-sm font-semibold text-slate-700">
                    Nenhuma consulta registrada ainda
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Grave uma consulta, envie um áudio ou execute um caso de
                    demonstração para preencher o histórico.
                  </p>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {consultas.map((item) => {
                    const ativa = consultaAtivaUuid === item.uuid;
                    const aprovada = item.status === "APROVADA";
                    return (
                      <li key={item.uuid}>
                        <button
                          type="button"
                          onClick={() => handleSelecionarConsulta(item.uuid)}
                          className={`flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] ${
                            ativa
                              ? "border-[#0B3B60] bg-sky-50/50"
                              : "border-slate-200 bg-white hover:border-[#0284C7]/50 hover:bg-slate-50"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-semibold text-slate-900">
                                {item.paciente_nome}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                  aprovada
                                    ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]"
                                    : "border-[#FDE68A] bg-[#FFFBEB] text-[#D97706]"
                                }`}
                              >
                                {aprovada ? (
                                  <CheckCircle2 className="h-3 w-3" />
                                ) : (
                                  <Clock className="h-3 w-3" />
                                )}
                                {aprovada ? "Aprovada" : "Aguardando revisão"}
                              </span>
                            </div>
                            <p className="mt-1.5 line-clamp-2 text-xs text-slate-600">
                              {item.queixa_principal ||
                                "Queixa principal em revisão"}
                            </p>
                            <p className="mt-1.5 text-[11px] text-slate-400">
                              {formatarDataHora(item.criado_em)}
                            </p>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}
