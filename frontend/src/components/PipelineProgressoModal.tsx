import {
  AudioWaveform,
  BookOpenCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { useEffect, useState } from "react";

interface PipelineProgressoModalProps {
  visivel: boolean;
  modo: "audio" | "simulacao";
}

// A análise costuma terminar bem antes disso; passando daqui, explica a espera
const SEGUNDOS_PARA_AVISO_DE_DEMORA = 25;

function formatarTempoDecorrido(segundosTotais: number): string {
  const minutos = Math.floor(segundosTotais / 60);
  const segundos = segundosTotais % 60;
  if (minutos === 0) return `${segundos} s`;
  return `${minutos} min ${String(segundos).padStart(2, "0")} s`;
}

const ETAPAS_PIPELINE = [
  {
    titulo: "Transcrição & Diarização",
    descricao: "Groq Whisper + separação de vozes Médico e Paciente",
    icone: AudioWaveform,
  },
  {
    titulo: "Agente 1 — Organiza",
    descricao: "Anamnese estruturada fiel aos fatos, sem alucinação",
    icone: ClipboardList,
  },
  {
    titulo: "Agentes 2 & 3 — Questiona e Sugere",
    descricao: "Lacunas semiológicas + busca PCDT/SIGTAP/TUSS em paralelo",
    icone: BookOpenCheck,
  },
  {
    titulo: "Agente 4 — Confere",
    descricao: "Auditoria de lastro documental oficial e conflito de alergias",
    icone: ShieldAlert,
  },
] as const;

export function PipelineProgressoModal({
  visivel,
  modo,
}: PipelineProgressoModalProps) {
  const [etapaAtiva, setEtapaAtiva] = useState(0);
  const [segundosDecorridos, setSegundosDecorridos] = useState(0);

  useEffect(() => {
    if (!visivel) {
      setSegundosDecorridos(0);
      return;
    }
    const inicio = Date.now();
    const intervalo = window.setInterval(() => {
      setSegundosDecorridos(Math.floor((Date.now() - inicio) / 1000));
    }, 1000);
    return () => window.clearInterval(intervalo);
  }, [visivel]);

  useEffect(() => {
    if (!visivel) {
      setEtapaAtiva(0);
      return;
    }

    setEtapaAtiva(modo === "simulacao" ? 1 : 0);

    const timer1 = window.setTimeout(() => setEtapaAtiva(1), 2400);
    const timer2 = window.setTimeout(() => setEtapaAtiva(2), 5200);
    const timer3 = window.setTimeout(() => setEtapaAtiva(3), 9000);

    return () => {
      window.clearTimeout(timer1);
      window.clearTimeout(timer2);
      window.clearTimeout(timer3);
    };
  }, [visivel, modo]);

  if (!visivel) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-live="polite"
      aria-label="Processando consulta no pipeline Verbis"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-7">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B3B60] text-white">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#0B3B60]">
              Analisando consulta clínica
            </h2>
            <p className="text-xs text-slate-500">
              Executando os 4 agentes de apoio diagnóstico e auditoria local
            </p>
          </div>
        </div>

        <ol className="mt-6 space-y-3">
          {ETAPAS_PIPELINE.map((etapa, idx) => {
            const Icone = etapa.icone;
            const concluida = idx < etapaAtiva;
            const emAndamento = idx === etapaAtiva;

            return (
              <li
                key={etapa.titulo}
                className={`flex items-start gap-3 rounded-xl border p-3.5 transition-colors ${
                  emAndamento
                    ? "border-[#0284C7]/40 bg-sky-50/70"
                    : concluida
                      ? "border-[#A7F3D0] bg-[#ECFDF5]/60"
                      : "border-slate-200 bg-slate-50/60 opacity-65"
                }`}
              >
                <div
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                    concluida
                      ? "bg-[#059669] text-white"
                      : emAndamento
                        ? "bg-[#0B3B60] text-white"
                        : "bg-slate-200 text-slate-500"
                  }`}
                >
                  {concluida ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : emAndamento ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Icone className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-sm font-semibold ${
                      concluida
                        ? "text-emerald-950"
                        : emAndamento
                          ? "text-[#0B3B60]"
                          : "text-slate-600"
                    }`}
                  >
                    {etapa.titulo}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {etapa.descricao}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>

        {segundosDecorridos >= SEGUNDOS_PARA_AVISO_DE_DEMORA ? (
          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-amber-900 sm:text-sm">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
            <div>
              <p>
                A análise está levando mais tempo que o normal. Com os
                provedores de IA sob alta demanda, o Verbis alterna entre
                modelos e aguarda a liberação automaticamente; não feche esta
                tela.
              </p>
              {/* O contador muda a cada segundo: fora da leitura do aria-live */}
              <p
                aria-hidden="true"
                className="mt-1 font-semibold tabular-nums text-amber-800"
              >
                Tempo decorrido: {formatarTempoDecorrido(segundosDecorridos)}
              </p>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
