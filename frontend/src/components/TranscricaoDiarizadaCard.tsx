import { ChevronDown, ChevronUp, MessageSquareText, Stethoscope, User } from "lucide-react";
import { useState } from "react";
import type { TranscricaoDiarizada } from "../types/consulta";

interface TranscricaoDiarizadaCardProps {
  transcricao: TranscricaoDiarizada;
}

export function TranscricaoDiarizadaCard({
  transcricao,
}: TranscricaoDiarizadaCardProps) {
  const [expandida, setExpandida] = useState(false);

  const segmentos = transcricao.segmentos ?? [];
  const totalFalas = segmentos.length;
  const totalMedico = segmentos.filter((s) => s.falante === "MEDICO").length;
  const totalPaciente = segmentos.filter((s) => s.falante === "PACIENTE").length;
  const previewSegmentos = segmentos.slice(0, 2);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B3B60]/10 text-[#0B3B60]">
            <MessageSquareText className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[#0B3B60] sm:text-lg">
                Transcrição diarizada da consulta
              </h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                {totalFalas} {totalFalas === 1 ? "fala" : "falas"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Separação automática de vozes: {totalMedico} do médico e{" "}
              {totalPaciente} do paciente
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpandida((prev) => !prev)}
          aria-expanded={expandida}
          className="inline-flex min-h-[48px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 text-sm font-semibold text-[#0B3B60] transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60]"
        >
          {expandida ? (
            <>
              Recolher transcrição
              <ChevronUp className="h-4 w-4" />
            </>
          ) : (
            <>
              Expandir transcrição completa
              <ChevronDown className="h-4 w-4" />
            </>
          )}
        </button>
      </div>

      {/* Preview compacto quando recolhido */}
      {!expandida && previewSegmentos.length > 0 ? (
        <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
          {previewSegmentos.map((seg, idx) => {
            const isMedico = seg.falante === "MEDICO";
            return (
              <div
                key={`preview-${idx}`}
                className="flex items-start gap-2.5 text-sm text-slate-600"
              >
                <span
                  className={`mt-0.5 inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-bold tracking-wide ${
                    isMedico
                      ? "bg-[#0B3B60]/10 text-[#0B3B60]"
                      : "bg-teal-50 text-[#0D9488]"
                  }`}
                >
                  [{seg.falante}]
                </span>
                <p className="line-clamp-1 flex-1 text-slate-700">{seg.texto}</p>
              </div>
            );
          })}
          {totalFalas > 2 ? (
            <p className="pt-1 text-xs font-medium text-slate-400">
              + {totalFalas - 2} {totalFalas - 2 === 1 ? "fala oculta" : "falas ocultas"} — clique em &ldquo;Expandir transcrição completa&rdquo; para auditar o diálogo inteiro.
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Lista completa diarizada quando expandida */}
      {expandida ? (
        <div className="mt-4 border-t border-slate-100 pt-4">
          {segmentos.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">
              {transcricao.transcricao_completa || "Nenhum segmento de fala registrado."}
            </div>
          ) : (
            <ol className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
              {segmentos.map((seg, idx) => {
                const isMedico = seg.falante === "MEDICO";
                return (
                  <li
                    key={`seg-${idx}`}
                    className={`rounded-xl border p-3.5 ${
                      isMedico
                        ? "border-[#0B3B60]/15 bg-[#0B3B60]/[0.03]"
                        : "border-teal-200/80 bg-teal-50/40"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          isMedico
                            ? "bg-[#0B3B60] text-white"
                            : "bg-[#0D9488] text-white"
                        }`}
                      >
                        {isMedico ? (
                          <Stethoscope className="h-3 w-3" />
                        ) : (
                          <User className="h-3 w-3" />
                        )}
                        [{seg.falante}]
                      </span>
                      <span className="text-[11px] font-medium text-slate-400">
                        Fala #{idx + 1}
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed text-slate-800">
                      {seg.texto}
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      ) : null}
    </section>
  );
}
