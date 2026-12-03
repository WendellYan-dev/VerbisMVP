import {
  AlertCircle,
  CheckCircle2,
  HelpCircle,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { useState } from "react";
import type { PerguntaSugerida } from "../types/consulta";
import { AcordeaoToggleButton } from "./AcordeaoToggleButton";

export interface EstadoLacunaLocal {
  realizada: boolean;
  resposta: string;
}

interface CopilotoLacunasCardProps {
  perguntas: PerguntaSugerida[];
  estadosPorPergunta: Record<string, EstadoLacunaLocal>;
  onToggleRealizada: (pergunta: string) => void;
  onChangeResposta: (pergunta: string, resposta: string) => void;
  onReavaliar: () => void;
  reavaliando: boolean;
  desabilitado?: boolean;
  erroReavaliacao: string | null;
  onFecharErro: () => void;
  mensagemConfirmacao: string | null;
  onFecharConfirmacao: () => void;
  aberto?: boolean;
  onAlternar?: () => void;
  idPrefix?: string;
}

export function CopilotoLacunasCard({
  perguntas,
  estadosPorPergunta,
  onToggleRealizada,
  onChangeResposta,
  onReavaliar,
  reavaliando,
  desabilitado = false,
  erroReavaliacao,
  onFecharErro,
  mensagemConfirmacao,
  onFecharConfirmacao,
  aberto,
  onAlternar,
  idPrefix = "desktop",
}: CopilotoLacunasCardProps) {
  const [abertoLocal, setAbertoLocal] = useState(true);
  const expandido = aberto !== undefined ? aberto : abertoLocal;
  const alternar = onAlternar ?? (() => setAbertoLocal((prev) => !prev));
  const secaoId = `${idPrefix}-secao-copiloto-lacunas`;
  const painelId = `${idPrefix}-painel-copiloto-lacunas`;
  const totalMarcadas = perguntas.filter(
    (p) => estadosPorPergunta[p.pergunta]?.realizada
  ).length;

  const totalRespondidas = perguntas.filter((p) => {
    const estado = estadosPorPergunta[p.pergunta];
    return Boolean(estado?.realizada && estado.resposta.trim().length > 0);
  }).length;

  const totalSemResposta = perguntas.filter((p) => {
    const estado = estadosPorPergunta[p.pergunta];
    return Boolean(estado?.realizada && estado.resposta.trim().length === 0);
  }).length;

  const podeReavaliar =
    totalRespondidas > 0 &&
    totalSemResposta === 0 &&
    !reavaliando &&
    !desabilitado;

  return (
    <section
      id={secaoId}
      className="rounded-2xl border border-[#FDE68A] bg-white p-5 shadow-xs sm:p-6"
    >
      {/* Cabeçalho do Copiloto */}
      <div
        className={`flex flex-col gap-3 ${
          expandido ? "border-b border-slate-100 pb-4" : ""
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFFBEB] text-[#D97706] ring-1 ring-[#FDE68A]">
              <HelpCircle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#0B3B60]">
                  Copiloto de lacunas clínicas
                </h2>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ring-1 ${
                    totalSemResposta > 0
                      ? "bg-[#FEF2F2] text-[#DC2626] ring-[#FECACA]"
                      : totalRespondidas > 0
                        ? "bg-[#ECFDF5] text-[#059669] ring-[#A7F3D0]"
                        : "bg-[#FFFBEB] text-[#D97706] ring-[#FDE68A]"
                  }`}
                >
                  {perguntas.length === 0
                    ? "0 pendentes"
                    : `${totalRespondidas}/${perguntas.length} respondidas`}
                </span>
              </div>
            
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <AcordeaoToggleButton
            aberto={expandido}
            onToggle={alternar}
            controlsId={painelId}
            tituloSecao="Copiloto de lacunas clínicas"
          />
        </div>
      </div>

      {expandido ? (
        <div id={painelId}>

      {/* Banner de confirmação pós-reavaliação */}
      {mensagemConfirmacao ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex items-start justify-between gap-2.5 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3.5 text-xs text-emerald-950"
        >
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
            <p className="leading-relaxed font-medium">{mensagemConfirmacao}</p>
          </div>
          <button
            type="button"
            onClick={onFecharConfirmacao}
            aria-label="Fechar confirmação de reavaliação"
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-emerald-800 hover:bg-emerald-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Alerta de erro da requisição de reavaliação */}
      {erroReavaliacao ? (
        <div
          role="alert"
          className="mt-4 flex items-start justify-between gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#DC2626]"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">
                Não foi possível reavaliar a conduta
              </p>
              <p className="mt-0.5 text-red-800">{erroReavaliacao}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onFecharErro}
            aria-label="Fechar alerta de erro"
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {perguntas.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-[#A7F3D0] bg-[#ECFDF5]/40 p-4 text-center text-xs text-emerald-900">
          Nenhuma lacuna semiológica pendente para esta anamnese.
        </div>
      ) : (
        <>
          <div className="mt-4 space-y-3">
            {perguntas.map((item, idx) => {
              const estado = estadosPorPergunta[item.pergunta] ?? {
                realizada: false,
                resposta: "",
              };
              const realizada = estado.realizada;
              const resposta = estado.resposta;
              const respostaVazia = realizada && resposta.trim().length === 0;
              const respondida = realizada && resposta.trim().length > 0;
              const isAlta = item.prioridade === "ALTA";
              const checkId = `${idPrefix}-lacuna-realizada-${idx}`;
              const textareaId = `${idPrefix}-lacuna-resposta-${idx}`;

              return (
                <article
                  key={`lacuna-${idx}-${item.pergunta}`}
                  className={`rounded-xl border p-3.5 transition-colors ${
                    respostaVazia
                      ? "border-[#FECACA] bg-[#FEF2F2]/60"
                      : respondida
                        ? "border-[#A7F3D0] bg-[#ECFDF5]/45"
                        : isAlta
                          ? "border-[#FDE68A] bg-[#FFFBEB]/55"
                          : "border-slate-200 bg-slate-50/60"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                        isAlta
                          ? "border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]"
                          : "border-sky-200 bg-sky-50 text-[#0284C7]"
                      }`}
                    >
                      Prioridade {item.prioridade}
                    </span>

                    {respostaVazia ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#DC2626]">
                        <AlertCircle className="h-3.5 w-3.5" />
                        Resposta obrigatória
                      </span>
                    ) : respondida ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#059669]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Respondida
                      </span>
                    ) : null}
                  </div>

                  <p className="mt-2 text-sm font-bold leading-snug text-[#0B3B60]">
                    {item.pergunta}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {item.motivo}
                  </p>

                  <label
                    htmlFor={checkId}
                    className={`mt-3 flex min-h-[48px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      realizada
                        ? "border-[#A7F3D0] bg-white text-emerald-950"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    } ${reavaliando || desabilitado ? "cursor-not-allowed opacity-60" : ""}`}
                  >
                    <input
                      id={checkId}
                      type="checkbox"
                      checked={realizada}
                      onChange={() => onToggleRealizada(item.pergunta)}
                      disabled={reavaliando || desabilitado}
                      className="h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 accent-[#059669] focus:ring-2 focus:ring-[#059669]/30"
                    />
                    <span>Pergunta realizada ao paciente</span>
                  </label>

                  {/* Campo de resposta obrigatório expandido quando realizada === true */}
                  {realizada ? (
                    <div className="mt-3 space-y-1.5 border-t border-slate-200/70 pt-3">
                      <label
                        htmlFor={textareaId}
                        className="block text-xs font-semibold text-slate-800"
                      >
                        Resposta obtida do paciente{" "}
                        <span className="text-[#DC2626]">*</span>
                      </label>
                      <textarea
                        id={textareaId}
                        rows={3}
                        value={resposta}
                        onChange={(e) =>
                          onChangeResposta(item.pergunta, e.target.value)
                        }
                        disabled={reavaliando || desabilitado}
                        aria-invalid={respostaVazia}
                        placeholder="Descreva objetivamente a resposta do paciente (ex.: Nega irradiação para braço ou mandíbula; relata suor frio há 30 min)..."
                        className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 transition-colors focus:ring-2 focus:outline-none disabled:bg-slate-100 ${
                          respostaVazia
                            ? "border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/20"
                            : "border-slate-300 focus:border-[#0284C7] focus:ring-[#0284C7]/20"
                        }`}
                      />
                      {respostaVazia ? (
                        <p
                          role="alert"
                          className="flex items-start gap-1.5 text-xs font-medium text-[#DC2626]"
                        >
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>
                            Informe a resposta obtida do paciente para reavaliar
                            ou finalizar
                          </span>
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>

          {/* Ação de Reavaliação Clínica */}
          <div className="mt-4 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onReavaliar}
              disabled={!podeReavaliar}
              className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-4 py-2.5 text-center text-sm font-bold text-white shadow-xs transition-colors hover:bg-[#082C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
            >
              {reavaliando ? (
                <>
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  <span>
                    Incorporando respostas na anamnese e reauditando condutas...
                  </span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-4 w-4 shrink-0" />
                  <span>Reavaliar Conduta com Novas Respostas</span>
                </>
              )}
            </button>

            {totalSemResposta > 0 ? (
              <p className="mt-2 text-xs font-medium text-[#DC2626]">
                Preencha todas as respostas marcadas como realizadas para
                liberar a reavaliação e a aprovação final.
              </p>
            ) : totalMarcadas === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                Marque ao menos uma pergunta realizada e informe a resposta do
                paciente para atualizar a anamnese e reauditar exames e
                medicamentos.
              </p>
            ) : null}
          </div>
        </>
      )}
        </div>
      ) : null}
    </section>
  );
}
