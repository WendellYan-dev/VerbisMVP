import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  FlaskConical,
  HeartHandshake,
  Pill,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
} from "lucide-react";
import { useState } from "react";
import type {
  SugestaoBloqueada,
  SugestaoClinica,
  TipoSugestao,
} from "../types/consulta";

interface SugestoesAuditadasCardProps {
  sugestoesAprovadas: SugestaoClinica[];
  sugestoesBloqueadas: SugestaoBloqueada[];
  onToggleAceito: (id: string) => void;
  onRemoverSugestao?: (id: string) => void;
  disabled?: boolean;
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
  sugestoesBloqueadas,
  onToggleAceito,
  onRemoverSugestao,
  disabled = false,
}: SugestoesAuditadasCardProps) {
  const [trechosAbertos, setTrechosAbertos] = useState<Record<string, boolean>>(
    {}
  );

  const alternarTrecho = (id: string) => {
    setTrechosAbertos((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const totalAceitas = sugestoesAprovadas.filter((s) => s.aceito).length;

  return (
    <section className="space-y-6">
      {/* 1. Sugestões Aprovadas pela Auditoria */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0D9488] text-white">
              <FileCheck2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#0B3B60] sm:text-lg">
                  Sugestões clínicas auditadas
                </h2>
                <span className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-[#0D9488]">
                  Agente 3 + Agente 4
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                A IA sugere com lastro documental, mas o médico decide. Marque
                os itens que deseja incluir no documento do paciente.
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
            {totalAceitas} de {sugestoesAprovadas.length}{" "}
            {sugestoesAprovadas.length === 1 ? "selecionada" : "selecionadas"}
          </span>
        </div>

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
              const trechoAberto = Boolean(trechosAbertos[sugestao.id]);
              const adicionadoMedico =
                sugestao.status_auditoria === "ADICIONADO_MEDICO";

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

                      {/* Rastreabilidade Obrigatória (RNF04) ou origem manual */}
                      <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/90 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#0B3B60] px-2 py-0.5 font-bold text-white">
                              <BookOpen className="h-3 w-3" />
                              {sugestao.fonte_diretriz}
                            </span>
                            <span className="max-w-full break-all rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono font-semibold text-slate-800">
                              {sugestao.codigo_referencia}
                            </span>
                          </div>

                          {!adicionadoMedico ||
                          sugestao.fonte_diretriz !== "Decisão Médica" ? (
                            <button
                              type="button"
                              onClick={() => alternarTrecho(sugestao.id)}
                              aria-expanded={trechoAberto}
                              className="inline-flex min-h-[48px] cursor-pointer items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-[#0284C7] hover:bg-sky-50"
                            >
                              {trechoAberto
                                ? "Ocultar trecho comprobatório"
                                : "Ver trecho comprobatório"}
                              {trechoAberto ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                            </button>
                          ) : null}
                        </div>

                        {trechoAberto ? (
                          <blockquote className="mt-2.5 border-l-3 border-[#0D9488] bg-white py-2 pr-3 pl-3 text-xs leading-relaxed text-slate-700 italic">
                            &ldquo;{sugestao.trecho_comprobatorio}&rdquo;
                          </blockquote>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. Painel Transparente de Bloqueios Anti-Alucinação (Agente 4) */}
      <div
        className={`rounded-2xl border p-5 shadow-xs sm:p-6 ${
          sugestoesBloqueadas.length > 0
            ? "border-[#FECACA] bg-[#FEF2F2]/70"
            : "border-[#A7F3D0] bg-[#ECFDF5]/70"
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white ${
                sugestoesBloqueadas.length > 0
                  ? "bg-[#DC2626]"
                  : "bg-[#059669]"
              }`}
            >
              {sugestoesBloqueadas.length > 0 ? (
                <ShieldAlert className="h-5 w-5" />
              ) : (
                <CheckCircle2 className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2
                className={`text-base font-bold sm:text-lg ${
                  sugestoesBloqueadas.length > 0
                    ? "text-[#DC2626]"
                    : "text-emerald-950"
                }`}
              >
                Auditoria Anti-Alucinação — Agente 4 (Guardrail CFM nº
                2.454/2026)
              </h2>
              <p
                className={`mt-0.5 text-xs ${
                  sugestoesBloqueadas.length > 0
                    ? "text-red-900/80"
                    : "text-emerald-900/80"
                }`}
              >
                Verificação determinística de lastro documental nas bases
                oficiais e checagem cruzada de alergias do paciente.
              </p>
            </div>
          </div>

          {sugestoesBloqueadas.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DC2626] px-3 py-1 text-xs font-bold text-white">
              {sugestoesBloqueadas.length}{" "}
              {sugestoesBloqueadas.length === 1
                ? "item bloqueado"
                : "itens bloqueados"}
            </span>
          ) : null}
        </div>

        {sugestoesBloqueadas.length === 0 ? (
          <div className="mt-4 inline-flex items-center gap-2 rounded-xl border border-[#A7F3D0] bg-white px-4 py-3 text-sm font-semibold text-[#059669]">
            <ShieldCheck className="h-5 w-5 shrink-0" />
            <span>
              Auditoria Agente 4 concluída: 0 alucinações ou conflitos
              detectados.
            </span>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {sugestoesBloqueadas.map((bloqueio, idx) => (
              <div
                key={`bloqueio-${idx}`}
                className="rounded-xl border border-[#FECACA] bg-white p-4 shadow-2xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#DC2626] px-2.5 py-0.5 text-[11px] font-bold text-white">
                    BLOQUEADO
                  </span>
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                    {bloqueio.tipo}
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">
                    {bloqueio.item_original}
                  </h3>
                </div>
                <p className="mt-2 rounded-lg bg-[#FEF2F2] px-3 py-2 text-xs leading-relaxed font-medium text-[#DC2626]">
                  {bloqueio.motivo_bloqueio}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
