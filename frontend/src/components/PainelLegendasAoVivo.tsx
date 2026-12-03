import { Captions, Hand } from "lucide-react";
import { useEffect, useRef } from "react";
import type { StatusVLibras } from "./VLibrasController";
import type {
  FraseTranscritaAoVivo,
  ModoLegendaAoVivo,
} from "../hooks/useTranscricaoTempoReal";

interface PainelLegendasAoVivoProps {
  frases: FraseTranscritaAoVivo[];
  textoParcial: string;
  modo: ModoLegendaAoVivo;
  aviso: string | null;
  pausado: boolean;
  statusVLibras: StatusVLibras;
  fraseEmSinalizacaoId?: string | null;
  onSinalizarFrase: (frase: FraseTranscritaAoVivo) => void;
}

const ROTULO_MODO: Record<ModoLegendaAoVivo, string> = {
  inativo: "Legendas em espera",
  navegador: "Legenda instantânea do navegador",
  servidor: "Trechos de 5 s transcritos no servidor",
};

export const ROTULO_STATUS_VLIBRAS: Record<StatusVLibras, string> = {
  inativo: "Avatar VLibras desligado",
  carregando: "Carregando avatar VLibras",
  pronto: "Avatar VLibras pronto",
  erro: "Avatar VLibras indisponível. Verifique a conexão.",
};

export function PainelLegendasAoVivo({
  frases,
  textoParcial,
  modo,
  aviso,
  pausado,
  statusVLibras,
  fraseEmSinalizacaoId,
  onSinalizarFrase,
}: PainelLegendasAoVivoProps) {
  const rolagemRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = rolagemRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [frases.length, textoParcial]);

  const semConteudo = frases.length === 0 && !textoParcial;

  return (
    <section
      aria-labelledby="legendas-ao-vivo-titulo"
      className="no-print mt-4 overflow-hidden rounded-2xl border border-[#0B3B60] bg-[#082C49] text-white"
    >
      <header className="flex flex-col gap-2 border-b border-white/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex items-center gap-2.5">
          <Captions className="h-5 w-5 shrink-0 text-[#5EEAD4]" aria-hidden="true" />
          <h3
            id="legendas-ao-vivo-titulo"
            className="text-sm font-bold whitespace-nowrap text-white sm:text-base"
          >
            Legendas ao vivo
          </h3>
          {pausado ? (
            <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
              Pausadas
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#5EEAD4]">
              <span className="h-2 w-2 rounded-full bg-[#5EEAD4]" aria-hidden="true" />
              Ouvindo
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="rounded-full border border-white/15 px-2 py-0.5 text-white/75">
            {ROTULO_MODO[modo]}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
              statusVLibras === "erro"
                ? "border-[#FECACA]/40 text-[#FECACA]"
                : statusVLibras === "pronto"
                  ? "border-[#5EEAD4]/40 text-[#99F6E4]"
                  : "border-white/15 text-white/75"
            }`}
          >
            <Hand className="h-3 w-3 shrink-0" aria-hidden="true" />
            {ROTULO_STATUS_VLIBRAS[statusVLibras]}
          </span>
        </div>
      </header>

      <div ref={rolagemRef} className="max-h-72 overflow-y-auto px-2 py-3 sm:px-3">
        <ol
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-label="Frases transcritas da consulta"
          className="space-y-1"
        >
          {frases.map((frase, indice) => {
            const ultima = indice === frases.length - 1;
            const emSinalizacao = frase.id === fraseEmSinalizacaoId;
            return (
              <li key={frase.id}>
                <button
                  type="button"
                  onClick={() => onSinalizarFrase(frase)}
                  className={`vlibras-ignore flex min-h-[44px] w-full cursor-pointer items-start gap-2 rounded-lg px-3 py-2 text-left leading-snug transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#5EEAD4] ${
                    ultima
                      ? "text-lg font-semibold text-white sm:text-xl"
                      : "text-base text-white/70"
                  }`}
                >
                  <span className="min-w-0 flex-1">{frase.texto}</span>
                  {emSinalizacao ? (
                    <Hand
                      className="mt-1 h-4 w-4 shrink-0 text-[#5EEAD4]"
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ol>

        {textoParcial ? (
          <p
            aria-hidden="true"
            className="mt-1 px-3 text-lg leading-snug text-[#99F6E4] sm:text-xl"
          >
            {textoParcial}
            <span className="verbis-legenda-caret ml-1 inline-block h-5 w-0.5 translate-y-1 bg-[#5EEAD4]" />
          </p>
        ) : null}

        {semConteudo ? (
          <p className="px-3 py-6 text-center text-sm text-white/65">
            {pausado
              ? "Retome a gravação para continuar as legendas."
              : "Aguardando fala. As legendas aparecem aqui assim que alguém falar."}
          </p>
        ) : null}
      </div>

      {aviso ? (
        <p
          role="status"
          className="border-t border-white/10 bg-amber-400/10 px-4 py-2.5 text-xs text-amber-100 sm:px-5"
        >
          {aviso}
        </p>
      ) : null}

      <p className="border-t border-white/10 px-4 py-2.5 text-xs text-white/60 sm:px-5">
        Toque numa frase para o avatar VLibras sinalizar de novo ao paciente.
      </p>
    </section>
  );
}
