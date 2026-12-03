import {
  BookOpen,
  FileCheck2,
  FlaskConical,
  HeartHandshake,
  Pill,
  ShieldCheck,
  Trash2,
  UserCheck,
} from "lucide-react";
import { useState } from "react";
import { normalizarExibicaoFonte } from "../services/api";
import type {
  SugestaoBloqueada,
  SugestaoClinica,
  TipoSugestao,
} from "../types/consulta";
import { AcordeaoToggleButton } from "./AcordeaoToggleButton";

interface SugestoesAuditadasCardProps {
  sugestoesAprovadas: SugestaoClinica[];
  sugestoesBloqueadas: SugestaoBloqueada[];
  onToggleAceito: (id: string) => void;
  onRemoverSugestao?: (id: string) => void;
  disabled?: boolean;
  aberto?: boolean;
  onAlternar?: () => void;
}

function obterEstiloTipo(tipo: TipoSugestao) {
  switch (tipo) {
    case "EXAME":
      return {
        label: "EXAME",
        badgeClass: "border-sky-200 bg-sky-50 text-[#0284C7]",
        Icone: FlaskConical,
      };
    case "MEDICAMENTO":
      return {
        label: "MEDICAMENTO",
        badgeClass: "border-teal-200 bg-teal-50 text-[#0D9488]",
        Icone: Pill,
      };
    case "ORIENTACAO":
      return {
        label: "ORIENTACAO",
        badgeClass: "border-indigo-200 bg-indigo-50 text-indigo-700",
        Icone: HeartHandshake,
      };
  }
}

export function SugestoesAuditadasCard({
  sugestoesAprovadas,
  onToggleAceito,
  onRemoverSugestao,
  disabled = false,
  aberto,
  onAlternar,
}: SugestoesAuditadasCardProps) {
  const [abertoLocal, setAbertoLocal] = useState(true);
  const expandido = aberto !== undefined ? aberto : abertoLocal;
  const alternar = onAlternar ?? (() => setAbertoLocal((prev) => !prev));
  const painelId = "painel-sugestoes-auditadas";

  const totalAceitas = sugestoesAprovadas.filter((s) => s.aceito).length;

  return (
    <section className="space-y-6">
      {/* 1. Sugestões Aprovadas pela Auditoria */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div
          className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${
            expandido ? "border-b border-slate-100 pb-4" : ""
          }`}
        >
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0D9488] text-white">
              <FileCheck2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#0B3B60] sm:text-lg">
                  Sugestões clínicas auditadas
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-700">
                  {totalAceitas} de {sugestoesAprovadas.length}{" "}
                  {sugestoesAprovadas.length === 1
                    ? "selecionada"
                    : "selecionadas"}
                </span>
              </div>
             
            </div>
          </div>

          <AcordeaoToggleButton
            aberto={expandido}
            onToggle={alternar}
            controlsId={painelId}
            tituloSecao="Sugestões clínicas auditadas"
          />
        </div>

        {expandido ? (
          <div id={painelId}>

        {sugestoesAprovadas.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-sm text-slate-600">
            Nenhuma sugestão clínica com lastro documental foi retornada para
            esta consulta. Você pode registrar condutas diretamente nas
            orientações ao paciente abaixo.
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {sugestoesAprovadas.map((sugestao) => {
              const { label, badgeClass, Icone } = obterEstiloTipo(
                sugestao.tipo
              );
              const adicionadoMedico =
                sugestao.status_auditoria === "ADICIONADO_MEDICO";
              const { fonte: fonteLimpa, codigo: codigoLimpo } =
                normalizarExibicaoFonte(
                  sugestao.fonte_diretriz,
                  sugestao.codigo_referencia
                );

              return (
                <article
                  key={sugestao.id}
                  className={`rounded-xl border p-4 transition-colors ${
                    adicionadoMedico && sugestao.aceito
                      ? "border-[#0B3B60]/35 bg-sky-50/40"
                      : sugestao.aceito
                        ? "border-[#A7F3D0] bg-[#ECFDF5]/40"
                        : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex items-start gap-3.5">
                    <label
                      htmlFor={`sugestao-check-${sugestao.id}`}
                      className="flex min-h-[48px] min-w-[48px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white transition-colors hover:border-[#059669]"
                      title={
                        sugestao.aceito
                          ? "Desmarcar sugestão"
                          : "Aceitar sugestão"
                      }
                    >
                      <input
                        id={`sugestao-check-${sugestao.id}`}
                        type="checkbox"
                        checked={sugestao.aceito}
                        onChange={() => onToggleAceito(sugestao.id)}
                        disabled={disabled}
                        className="h-5 w-5 cursor-pointer rounded border-slate-300 accent-[#059669] focus:ring-2 focus:ring-[#059669]/30"
                      />
                    </label>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badgeClass}`}
                        >
                          <Icone className="h-3 w-3" />
                          {label}
                        </span>
                        {adicionadoMedico ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#0B3B60]/20 bg-[#0B3B60] px-2.5 py-0.5 text-[11px] font-bold text-white">
                            <UserCheck className="h-3 w-3" />
                            ADICIONADO PELO MÉDICO
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-bold text-[#059669]">
                            <ShieldCheck className="h-3 w-3" />
                            VERIFICADO (Agente 4)
                          </span>
                        )}
                        <span
                          className={`ml-auto text-xs font-semibold ${
                            sugestao.aceito
                              ? "text-[#059669]"
                              : "text-slate-400"
                          }`}
                        >
                          {sugestao.aceito
                            ? "Aceito pelo médico"
                            : "Não incluído"}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
                        <h3 className="min-w-0 flex-1 break-words text-base font-bold text-[#0B3B60]">
                          {sugestao.nome}
                        </h3>
                        {adicionadoMedico && onRemoverSugestao ? (
                          <button
                            type="button"
                            onClick={() => onRemoverSugestao(sugestao.id)}
                            disabled={disabled}
                            aria-label={`Remover ${sugestao.nome}`}
                            className="inline-flex min-h-[48px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-[#FECACA] bg-white px-3 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-[#FEF2F2] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" />
                            Remover
                          </button>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-slate-700">
                        {sugestao.justificativa}
                      </p>

                      {/* Rastreabilidade clínica: badge da fonte oficial + código médico */}
                      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/90 px-3 py-2 text-xs">
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#0B3B60] px-2 py-0.5 font-bold text-white">
                          <BookOpen className="h-3 w-3 shrink-0" />
                          {fonteLimpa}
                        </span>
                        <span className="max-w-full break-all rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono font-semibold text-slate-800">
                          {codigoLimpo}
                        </span>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
