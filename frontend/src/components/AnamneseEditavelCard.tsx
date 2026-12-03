import {
  AlertTriangle,
  ClipboardList,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import type { AnamneseEstruturada, SintomaItem } from "../types/consulta";
import { AcordeaoToggleButton } from "./AcordeaoToggleButton";

interface AnamneseEditavelCardProps {
  anamnese: AnamneseEstruturada;
  onChange: (novaAnamnese: AnamneseEstruturada) => void;
  disabled?: boolean;
  aberto?: boolean;
  onAlternar?: () => void;
}

const TEXTO_NAO_INFORMADO = "não informado na consulta";

function isNaoInformado(valor: string): boolean {
  return valor.trim().toLowerCase() === TEXTO_NAO_INFORMADO;
}

export function AnamneseEditavelCard({
  anamnese,
  onChange,
  disabled = false,
  aberto,
  onAlternar,
}: AnamneseEditavelCardProps) {
  const [novaAlergia, setNovaAlergia] = useState("");
  const [abertoLocal, setAbertoLocal] = useState(true);
  const expandido = aberto !== undefined ? aberto : abertoLocal;
  const alternar = onAlternar ?? (() => setAbertoLocal((prev) => !prev));
  const painelId = "painel-anamnese-estruturada";

  const atualizarCampoTexto = (
    campo:
      | "queixa_principal"
      | "hda"
      | "antecedentes"
      | "medicamentos_em_uso"
      | "habitos",
    valor: string
  ) => {
    onChange({ ...anamnese, [campo]: valor });
  };

  const atualizarSintoma = (
    index: number,
    campo: keyof SintomaItem,
    valor: string
  ) => {
    const novosSintomas = anamnese.sintomas.map((item, idx) =>
      idx === index ? { ...item, [campo]: valor } : item
    );
    onChange({ ...anamnese, sintomas: novosSintomas });
  };

  const adicionarSintoma = () => {
    onChange({
      ...anamnese,
      sintomas: [
        ...anamnese.sintomas,
        { nome: "", duracao: "", intensidade: "" },
      ],
    });
  };

  const removerSintoma = (index: number) => {
    onChange({
      ...anamnese,
      sintomas: anamnese.sintomas.filter((_, idx) => idx !== index),
    });
  };

  const adicionarAlergia = () => {
    const limpa = novaAlergia.trim();
    if (!limpa) return;
    const jaExiste = anamnese.alergias.some(
      (a) => a.trim().toLowerCase() === limpa.toLowerCase()
    );
    if (jaExiste) {
      setNovaAlergia("");
      return;
    }
    onChange({
      ...anamnese,
      alergias: [...anamnese.alergias, limpa],
    });
    setNovaAlergia("");
  };

  const removerAlergia = (index: number) => {
    onChange({
      ...anamnese,
      alergias: anamnese.alergias.filter((_, idx) => idx !== index),
    });
  };

  const inputBaseClass = (naoMencionado: boolean) =>
    `w-full rounded-xl border px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 transition-colors focus:ring-2 focus:outline-none disabled:bg-slate-100 ${
      naoMencionado
        ? "border-[#FDE68A] bg-[#FFFBEB]/60 focus:border-[#D97706] focus:ring-[#D97706]/20"
        : "border-slate-300 bg-white focus:border-[#0284C7] focus:ring-[#0284C7]/20"
    }`;

  const temAlergias = anamnese.alergias.length > 0;
  const totalSintomas = anamnese.sintomas.length;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
      <div
        className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${
          expandido ? "border-b border-slate-100 pb-4" : ""
        }`}
      >
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B3B60] text-white">
            <ClipboardList className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[#0B3B60] sm:text-lg">
                Anamnese estruturada editável
              </h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-600">
                {totalSintomas} {totalSintomas === 1 ? "sintoma" : "sintomas"}
              </span>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                  temAlergias
                    ? "border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]"
                    : "border-slate-200 bg-slate-50 text-slate-600"
                }`}
              >
                {anamnese.alergias.length}{" "}
                {anamnese.alergias.length === 1 ? "alergia" : "alergias"}
              </span>
            </div>
         
          </div>
        </div>

        <AcordeaoToggleButton
          aberto={expandido}
          onToggle={alternar}
          controlsId={painelId}
          tituloSecao="Anamnese estruturada editável"
        />
      </div>

      {expandido ? (
        <div id={painelId} className="mt-5 space-y-5">
        {/* Queixa Principal */}
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="anamnese-queixa"
              className="text-sm font-semibold text-slate-800"
            >
              Queixa principal
            </label>
            {isNaoInformado(anamnese.queixa_principal) ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-[11px] font-semibold text-[#D97706]">
                <AlertTriangle className="h-3 w-3" />
                Não mencionado na fala
              </span>
            ) : null}
          </div>
          <input
            id="anamnese-queixa"
            type="text"
            value={anamnese.queixa_principal}
            onChange={(e) =>
              atualizarCampoTexto("queixa_principal", e.target.value)
            }
            disabled={disabled}
            className={`min-h-[48px] ${inputBaseClass(
              isNaoInformado(anamnese.queixa_principal)
            )}`}
          />
        </div>

        {/* HDA */}
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="anamnese-hda"
              className="text-sm font-semibold text-slate-800"
            >
              História da Doença Atual (HDA)
            </label>
            {isNaoInformado(anamnese.hda) ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-[11px] font-semibold text-[#D97706]">
                <AlertTriangle className="h-3 w-3" />
                Não mencionado na fala
              </span>
            ) : null}
          </div>
          <textarea
            id="anamnese-hda"
            rows={4}
            value={anamnese.hda}
            onChange={(e) => atualizarCampoTexto("hda", e.target.value)}
            disabled={disabled}
            className={inputBaseClass(isNaoInformado(anamnese.hda))}
          />
        </div>

        {/* Alergias (Destaque clínico vermelho/âmbar se cadastradas) */}
        <div
          className={`rounded-xl border p-4 transition-colors ${
            temAlergias
              ? "border-[#FECACA] bg-[#FEF2F2]/75"
              : "border-slate-200 bg-slate-50/70"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert
                className={`h-4 w-4 shrink-0 ${
                  temAlergias ? "text-[#DC2626]" : "text-slate-500"
                }`}
              />
              <label
                htmlFor="input-nova-alergia"
                className={`text-sm font-bold ${
                  temAlergias ? "text-[#DC2626]" : "text-slate-800"
                }`}
              >
                Alergias registradas
              </label>
            </div>
            {temAlergias ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#DC2626] px-2.5 py-0.5 text-[11px] font-bold text-white">
                {anamnese.alergias.length}{" "}
                {anamnese.alergias.length === 1
                  ? "alergia ativa"
                  : "alergias ativas"}
              </span>
            ) : (
              <span className="rounded-full bg-slate-200/80 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                Nenhuma alergia relatada
              </span>
            )}
          </div>

          {temAlergias ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {anamnese.alergias.map((alergia, idx) => (
                <span
                  key={`${alergia}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#FECACA] bg-white px-3 py-1.5 text-sm font-semibold text-[#DC2626] shadow-2xs"
                >
                  <span>{alergia}</span>
                  <button
                    type="button"
                    onClick={() => removerAlergia(idx)}
                    disabled={disabled}
                    aria-label={`Remover alergia ${alergia}`}
                    className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[#DC2626] hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              id="input-nova-alergia"
              type="text"
              value={novaAlergia}
              onChange={(e) => setNovaAlergia(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  adicionarAlergia();
                }
              }}
              placeholder="Adicionar alergia (ex.: Dipirona, Penicilina)..."
              disabled={disabled}
              className="min-h-[48px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 focus:outline-none disabled:bg-slate-100"
            />
            <button
              type="button"
              onClick={adicionarAlergia}
              disabled={disabled || !novaAlergia.trim()}
              className="inline-flex min-h-[48px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-[#0B3B60] transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Adicionar alergia
            </button>
          </div>
        </div>

        {/* Sintomas estruturados */}
        <div>
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-800">
                Sintomas relatados ({anamnese.sintomas.length})
              </h3>
              <p className="text-xs text-slate-500">
                Ajuste nome, duração e intensidade ou adicione novos sintomas
              </p>
            </div>
            <button
              type="button"
              onClick={adicionarSintoma}
              disabled={disabled}
              className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#0284C7]/40 bg-sky-50 px-3.5 text-xs font-semibold text-[#0B3B60] transition-colors hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-4 w-4 text-[#0284C7]" />
              Adicionar sintoma
            </button>
          </div>

          {anamnese.sintomas.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500">
              Nenhum sintoma estruturado listado. Clique em &ldquo;Adicionar
              sintoma&rdquo; se desejar registrar algum achado.
            </div>
          ) : (
            <div className="space-y-3">
              {anamnese.sintomas.map((sintoma, idx) => (
                <div
                  key={`sintoma-${idx}`}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
                >
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                    <div className="md:col-span-5">
                      <label
                        htmlFor={`sintoma-nome-${idx}`}
                        className="mb-1 block text-xs font-medium text-slate-600"
                      >
                        Sintoma
                      </label>
                      <input
                        id={`sintoma-nome-${idx}`}
                        type="text"
                        value={sintoma.nome}
                        onChange={(e) =>
                          atualizarSintoma(idx, "nome", e.target.value)
                        }
                        placeholder="Ex.: Dor torácica"
                        disabled={disabled}
                        className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label
                        htmlFor={`sintoma-duracao-${idx}`}
                        className="mb-1 block text-xs font-medium text-slate-600"
                      >
                        Duração
                      </label>
                      <input
                        id={`sintoma-duracao-${idx}`}
                        type="text"
                        value={sintoma.duracao}
                        onChange={(e) =>
                          atualizarSintoma(idx, "duracao", e.target.value)
                        }
                        placeholder="Ex.: 2 dias"
                        disabled={disabled}
                        className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label
                        htmlFor={`sintoma-intensidade-${idx}`}
                        className="mb-1 block text-xs font-medium text-slate-600"
                      >
                        Intensidade
                      </label>
                      <input
                        id={`sintoma-intensidade-${idx}`}
                        type="text"
                        value={sintoma.intensidade}
                        onChange={(e) =>
                          atualizarSintoma(idx, "intensidade", e.target.value)
                        }
                        placeholder="Ex.: Moderada (6/10)"
                        disabled={disabled}
                        className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                    <div className="flex items-end md:col-span-1">
                      <button
                        type="button"
                        onClick={() => removerSintoma(idx)}
                        disabled={disabled}
                        aria-label={`Remover sintoma ${sintoma.nome || idx + 1}`}
                        className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-lg border border-[#FECACA] bg-white text-[#DC2626] transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Antecedentes, Medicamentos em uso e Hábitos */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="anamnese-antecedentes"
                className="text-sm font-semibold text-slate-800"
              >
                Antecedentes pessoais e familiares
              </label>
              {isNaoInformado(anamnese.antecedentes) ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-[11px] font-semibold text-[#D97706]">
                  <AlertTriangle className="h-3 w-3" />
                  Não mencionado na fala
                </span>
              ) : null}
            </div>
            <textarea
              id="anamnese-antecedentes"
              rows={3}
              value={anamnese.antecedentes}
              onChange={(e) =>
                atualizarCampoTexto("antecedentes", e.target.value)
              }
              disabled={disabled}
              className={inputBaseClass(isNaoInformado(anamnese.antecedentes))}
            />
          </div>

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="anamnese-medicamentos"
                className="text-sm font-semibold text-slate-800"
              >
                Medicamentos em uso contínuo
              </label>
              {isNaoInformado(anamnese.medicamentos_em_uso) ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-[11px] font-semibold text-[#D97706]">
                  <AlertTriangle className="h-3 w-3" />
                  Não mencionado na fala
                </span>
              ) : null}
            </div>
            <textarea
              id="anamnese-medicamentos"
              rows={3}
              value={anamnese.medicamentos_em_uso}
              onChange={(e) =>
                atualizarCampoTexto("medicamentos_em_uso", e.target.value)
              }
              disabled={disabled}
              className={inputBaseClass(
                isNaoInformado(anamnese.medicamentos_em_uso)
              )}
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="anamnese-habitos"
              className="text-sm font-semibold text-slate-800"
            >
              Hábitos de vida
            </label>
            {isNaoInformado(anamnese.habitos) ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-[11px] font-semibold text-[#D97706]">
                <AlertTriangle className="h-3 w-3" />
                Não mencionado na fala
              </span>
            ) : null}
          </div>
          <textarea
            id="anamnese-habitos"
            rows={2}
            value={anamnese.habitos}
            onChange={(e) => atualizarCampoTexto("habitos", e.target.value)}
            disabled={disabled}
            className={inputBaseClass(isNaoInformado(anamnese.habitos))}
          />
        </div>
      </div>
      ) : null}
    </section>
  );
}
