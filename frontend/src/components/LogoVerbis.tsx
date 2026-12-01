import { useId } from "react";

interface LogoVerbisProps {
  mostrarSubtitulo?: boolean;
  tamanho?: "sm" | "md";
}

export function LogoVerbis({
  mostrarSubtitulo = true,
  tamanho = "md",
}: LogoVerbisProps) {
  const gradId = useId();
  const iconSize = tamanho === "sm" ? "h-9 w-9" : "h-10 w-10";
  const titleSize = tamanho === "sm" ? "text-lg" : "text-xl";

  return (
    <div className="inline-flex items-center gap-3 select-none">
      <svg
        viewBox="0 0 44 44"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconSize} shrink-0`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id={gradId}
            x1="4"
            y1="4"
            x2="40"
            y2="40"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#0B3B60" />
            <stop offset="58%" stopColor="#0D6E7D" />
            <stop offset="100%" stopColor="#0D9488" />
          </linearGradient>
        </defs>
        <rect width="44" height="44" rx="11" fill={`url(#${gradId})`} />
        {/* Ondas sonoras laterais convergindo para a cruz clínica central */}
        <rect x="8.5" y="17.5" width="3" height="9" rx="1.5" fill="#99F6E4" opacity="0.85" />
        <rect x="13.5" y="13.5" width="3" height="17" rx="1.5" fill="#E0F2FE" />
        <rect x="20" y="9.5" width="4" height="25" rx="2" fill="#FFFFFF" />
        <rect x="15.5" y="20" width="13" height="4" rx="2" fill="#FFFFFF" />
        <rect x="27.5" y="13.5" width="3" height="17" rx="1.5" fill="#E0F2FE" />
        <rect x="32.5" y="17.5" width="3" height="9" rx="1.5" fill="#99F6E4" opacity="0.85" />
      </svg>

      <div className="flex flex-col text-left leading-tight">
        <span
          className={`${titleSize} font-bold tracking-tight text-[#0B3B60]`}
          style={{ fontFamily: "var(--font-display)" }}
        >
          Verbis
        </span>
        {mostrarSubtitulo ? (
          <span className="hidden text-xs font-medium text-slate-500 sm:block">
            Inteligência Clínica Auditável
          </span>
        ) : null}
      </div>
    </div>
  );
}
