import { History, ShieldCheck, Wifi, WifiOff } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { verificarSaude } from "../services/api";
import { LogoVerbis } from "./LogoVerbis";

interface HeaderVerbisProps {
  onNovaConsulta?: () => void;
}

export function HeaderVerbis({ onNovaConsulta }: HeaderVerbisProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const emHistorico = location.pathname === "/historico";

  const [apiStatus, setApiStatus] = useState<"checking" | "online" | "offline">(
    "checking"
  );

  const checarSaude = useCallback(async () => {
    try {
      await verificarSaude();
      setApiStatus("online");
    } catch {
      setApiStatus("offline");
    }
  }, []);

  useEffect(() => {
    void checarSaude();
    const intervalo = window.setInterval(() => {
      void checarSaude();
    }, 30000);
    return () => window.clearInterval(intervalo);
  }, [checarSaude]);

  const handleClickLogo = () => {
    if (onNovaConsulta) {
      onNovaConsulta();
      return;
    }
    navigate("/");
  };

  return (
    <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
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
                <span className="hidden md:inline">Online</span>
              </>
            ) : apiStatus === "offline" ? (
              <>
                <WifiOff className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden md:inline">Offline</span>
              </>
            ) : (
              <>
                <span className="h-2 w-2 rounded-full bg-slate-400" />
                <span className="hidden md:inline">Verificando</span>
              </>
            )}
          </button>

          {/* Navegação direta para a tela dedicada de Histórico */}
          <Link
            to="/historico"
            aria-current={emHistorico ? "page" : undefined}
            className={`inline-flex min-h-[48px] items-center gap-2 rounded-lg border px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] ${
              emHistorico
                ? "border-[#0B3B60] bg-[#0B3B60] text-white"
                : "border-slate-200 bg-white text-[#0B3B60] hover:border-[#0B3B60]/30 hover:bg-slate-50"
            }`}
          >
            <History
              className={`h-4 w-4 shrink-0 ${
                emHistorico ? "text-teal-300" : "text-[#0D9488]"
              }`}
            />
            <span>Histórico</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
