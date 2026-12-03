import { ChevronDown } from "lucide-react";

interface AcordeaoToggleButtonProps {
  aberto: boolean;
  onToggle: () => void;
  controlsId: string;
  tituloSecao: string;
}

export function AcordeaoToggleButton({
  aberto,
  onToggle,
  controlsId,
  tituloSecao,
}: AcordeaoToggleButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={aberto}
      aria-controls={controlsId}
      aria-label={`${aberto ? "Recolher" : "Expandir"} ${tituloSecao}`}
      className="inline-flex min-h-[48px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-[#0B3B60] transition-colors hover:border-[#0B3B60]/30 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] sm:px-4 sm:text-sm"
    >
      <span>{aberto ? "Recolher" : "Expandir"}</span>
      <ChevronDown
        aria-hidden="true"
        className={`h-4 w-4 shrink-0 text-[#0D9488] transition-transform duration-200 ${
          aberto ? "rotate-180" : ""
        }`}
      />
    </button>
  );
}
