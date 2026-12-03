import {
  AlertCircle,
  BookOpen,
  FlaskConical,
  Loader2,
  Pill,
  Plus,
  Search,
  X,
} from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  normalizarExibicaoFonte,
  sugerirItensClinicos,
} from "../services/api";
import type {
  ItemSugeridoAutocomplete,
  SugestaoClinica,
} from "../types/consulta";
import { AcordeaoToggleButton } from "./AcordeaoToggleButton";

type CategoriaManual = "EXAME" | "MEDICAMENTO";

interface AdicionarCondutaManualCardProps {
  sugestoesExistentes: SugestaoClinica[];
  onAdicionar: (novaSugestao: SugestaoClinica) => void;
  disabled?: boolean;
  aberto?: boolean;
  onAlternar?: () => void;
}

export function AdicionarCondutaManualCard({
  sugestoesExistentes,
  onAdicionar,
  disabled = false,
  aberto,
  onAlternar,
}: AdicionarCondutaManualCardProps) {
  const [abertoLocal, setAbertoLocal] = useState(true);
  const expandido = aberto !== undefined ? aberto : abertoLocal;
  const alternar = onAlternar ?? (() => setAbertoLocal((prev) => !prev));
  const painelId = "painel-adicionar-conduta-manual";

  const totalManuais = sugestoesExistentes.filter(
    (item) => item.status_auditoria === "ADICIONADO_MEDICO"
  ).length;
  const [categoria, setCategoria] = useState<CategoriaManual>("EXAME");
  const [texto, setTexto] = useState("");
  const [referenciaVinculada, setReferenciaVinculada] =
    useState<ItemSugeridoAutocomplete | null>(null);

  const [sugestoesBase, setSugestoesBase] = useState<
    ItemSugeridoAutocomplete[]
  >([]);
  const [buscando, setBuscando] = useState(false);
  const [dropdownAberto, setDropdownAberto] = useState(false);
  const [buscaRealizada, setBuscaRealizada] = useState(false);
  const [avisoDuplicado, setAvisoDuplicado] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const suprimirProximaBuscaRef = useRef(false);

  // Fecha o dropdown ao clicar fora ou pressionar Escape
  useEffect(() => {
    const handleClickFora = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setDropdownAberto(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDropdownAberto(false);
      }
    };
    document.addEventListener("mousedown", handleClickFora);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleClickFora);
      document.removeEventListener("keydown", handleEsc);
    };
  }, []);

  // Autocomplete com debounce de 300ms e cancelamento via AbortController
  useEffect(() => {
    if (suprimirProximaBuscaRef.current) {
      suprimirProximaBuscaRef.current = false;
      return;
    }

    const termoLimpo = texto.trim();
    if (disabled || termoLimpo.length < 2) {
      setSugestoesBase([]);
      setBuscando(false);
      setBuscaRealizada(false);
      setDropdownAberto(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setBuscando(true);
      try {
        const resultados = await sugerirItensClinicos(
          termoLimpo,
          categoria,
          controller.signal
        );
        if (!controller.signal.aborted) {
          setSugestoesBase(resultados);
          setBuscaRealizada(true);
          setDropdownAberto(true);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (!controller.signal.aborted) {
          setSugestoesBase([]);
          setBuscaRealizada(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setBuscando(false);
        }
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [texto, categoria, disabled]);

  const handleTrocarCategoria = (novaCategoria: CategoriaManual) => {
    if (novaCategoria === categoria || disabled) return;
    setCategoria(novaCategoria);
    setReferenciaVinculada(null);
    setAvisoDuplicado(null);
  };

  const handleSelecionarSugestao = (item: ItemSugeridoAutocomplete) => {
    suprimirProximaBuscaRef.current = true;
    setTexto(item.nome);
    setReferenciaVinculada(item);
    setDropdownAberto(false);
    setAvisoDuplicado(null);
    inputRef.current?.focus();
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const nomeLimpo = texto.trim();
    if (!nomeLimpo || disabled) return;

    const jaExiste = sugestoesExistentes.some(
      (item) =>
        item.tipo === categoria &&
        item.nome.trim().toLowerCase() === nomeLimpo.toLowerCase()
    );
    if (jaExiste) {
      setAvisoDuplicado(
        "Este item já está listado nas condutas acima. Você pode marcá-lo ou editá-lo diretamente."
      );
      return;
    }

    const refNorm = referenciaVinculada
      ? normalizarExibicaoFonte(
          referenciaVinculada.fonte_diretriz,
          referenciaVinculada.codigo_referencia
        )
      : null;

    const novaConduta: SugestaoClinica = {
      id: `med-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tipo: categoria,
      nome: nomeLimpo,
      justificativa: referenciaVinculada
        ? "Conduta adicionada pelo médico responsável com referência na base clínica local."
        : "Conduta incluída manualmente pelo médico responsável durante a revisão.",
      fonte_diretriz: refNorm?.fonte || "Decisão Médica",
      codigo_referencia: refNorm?.codigo || "Manual",
      trecho_comprobatorio: referenciaVinculada && refNorm
        ? `Referência selecionada pelo médico: ${referenciaVinculada.nome} (${refNorm.fonte} — ${refNorm.codigo}).`
        : "Item adicionado livremente pelo médico responsável (autonomia clínica).",
      status_auditoria: "ADICIONADO_MEDICO",
      aceito: true,
    };

    onAdicionar(novaConduta);
    setTexto("");
    setReferenciaVinculada(null);
    setSugestoesBase([]);
    setBuscaRealizada(false);
    setDropdownAberto(false);
    setAvisoDuplicado(null);
  };

  const podeAdicionar = texto.trim().length > 0 && !disabled;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
      <div
        className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${
          expandido ? "border-b border-slate-100 pb-4" : ""
        }`}
      >
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B3B60] text-white">
            <Plus className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[#0B3B60] sm:text-lg">
                Adicionar exame ou medicamento manualmente
              </h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-600">
                {totalManuais}{" "}
                {totalManuais === 1 ? "item manual" : "itens manuais"}
              </span>
            </div>
          
          </div>
        </div>

        <AcordeaoToggleButton
          aberto={expandido}
          onToggle={alternar}
          controlsId={painelId}
          tituloSecao="Adicionar exame ou medicamento manualmente"
        />
      </div>

      {expandido ? (
        <form id={painelId} onSubmit={handleSubmit} className="mt-5 space-y-4">
        {/* Seletor de categoria (Exame vs Medicamento/Posologia) */}
        <div
          role="radiogroup"
          aria-label="Categoria da conduta manual"
          className="grid grid-cols-1 gap-2 rounded-xl bg-slate-100 p-1.5 sm:grid-cols-2"
        >
          <button
            type="button"
            role="radio"
            aria-checked={categoria === "EXAME"}
            onClick={() => handleTrocarCategoria("EXAME")}
            disabled={disabled}
            className={`inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:opacity-50 ${
              categoria === "EXAME"
                ? "bg-white text-[#0B3B60] shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <FlaskConical className="h-4 w-4 shrink-0 text-[#0284C7]" />
            Exame
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={categoria === "MEDICAMENTO"}
            onClick={() => handleTrocarCategoria("MEDICAMENTO")}
            disabled={disabled}
            className={`inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:opacity-50 ${
              categoria === "MEDICAMENTO"
                ? "bg-white text-[#0B3B60] shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Pill className="h-4 w-4 shrink-0 text-[#0D9488]" />
            Medicamento / Posologia
          </button>
        </div>

        {/* Input com autocomplete responsivo + botão Adicionar à Conduta */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <div ref={containerRef} className="relative min-w-0 flex-1">
            <label htmlFor="input-conduta-manual" className="sr-only">
              {categoria === "EXAME"
                ? "Nome do exame"
                : "Nome do medicamento e posologia"}
            </label>

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={inputRef}
                id="input-conduta-manual"
                type="text"
                value={texto}
                onChange={(e) => {
                  setTexto(e.target.value);
                  setAvisoDuplicado(null);
                  if (!e.target.value.trim()) {
                    setReferenciaVinculada(null);
                  }
                }}
                onFocus={() => {
                  if (sugestoesBase.length > 0 && texto.trim().length >= 2) {
                    setDropdownAberto(true);
                  }
                }}
                disabled={disabled}
                autoComplete="off"
                placeholder={
                  categoria === "EXAME"
                    ? "Digite o nome do exame (ex.: Hemograma, ECG)..."
                    : "Digite o medicamento e posologia (ex.: Amoxicilina 500mg, 1 cp 8/8h por 7 dias)..."
                }
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-10 pl-10 text-base text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 focus:outline-none disabled:bg-slate-100"
              />
              {buscando ? (
                <Loader2 className="absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 animate-spin text-[#0284C7]" />
              ) : texto.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setTexto("");
                    setReferenciaVinculada(null);
                    setSugestoesBase([]);
                    setDropdownAberto(false);
                    setAvisoDuplicado(null);
                  }}
                  aria-label="Limpar busca"
                  className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>

            {/* Dropdown de sugestões da base clínica */}
            {dropdownAberto ? (
              <div
                role="listbox"
                aria-label="Sugestões da base clínica local"
                className="absolute right-0 left-0 z-30 mt-1.5 max-h-72 w-full overflow-x-hidden overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
              >
                {sugestoesBase.length > 0 ? (
                  <ul className="space-y-1">
                    {sugestoesBase.map((item, idx) => {
                      const { fonte, codigo } = normalizarExibicaoFonte(
                        item.fonte_diretriz,
                        item.codigo_referencia
                      );
                      return (
                        <li key={`${codigo}-${idx}`}>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => handleSelecionarSugestao(item)}
                            className="flex min-h-[48px] w-full cursor-pointer flex-col items-start gap-1 rounded-lg px-3 py-2 text-left transition-colors hover:bg-sky-50 focus-visible:bg-sky-50 focus-visible:outline-none"
                          >
                            <span className="w-full break-words text-sm font-semibold text-[#0B3B60]">
                              {item.nome}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="inline-flex items-center gap-1 rounded bg-[#0B3B60] px-1.5 py-0.5 font-bold text-white">
                                <BookOpen className="h-3 w-3" />
                                {fonte}
                              </span>
                              <span className="max-w-full break-all rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono font-medium text-slate-700">
                                {codigo}
                              </span>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : buscaRealizada && !buscando ? (
                  <div className="px-3 py-3 text-xs text-slate-600">
                    Nenhum item correspondente encontrado na base clínica local.
                    Você pode clicar em{" "}
                    <strong className="text-[#0B3B60]">
                      Adicionar à Conduta
                    </strong>{" "}
                    para incluir este texto livremente.
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Pill discreta quando uma referência da base foi vinculada */}
            {referenciaVinculada ? (
              (() => {
                const { fonte, codigo } = normalizarExibicaoFonte(
                  referenciaVinculada.fonte_diretriz,
                  referenciaVinculada.codigo_referencia
                );
                return (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-1.5 text-xs text-[#0B3B60]">
                    <span className="min-w-0 break-words">
                      Referência vinculada: <strong>{fonte}</strong> ({codigo})
                      — você pode complementar a posologia acima antes de
                      adicionar.
                    </span>
                    <button
                      type="button"
                      onClick={() => setReferenciaVinculada(null)}
                      className="shrink-0 cursor-pointer font-semibold text-[#0284C7] hover:underline"
                    >
                      Desvincular
                    </button>
                  </div>
                );
              })()
            ) : null}
          </div>

          <button
            type="submit"
            disabled={!podeAdicionar}
            className="inline-flex min-h-[48px] w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-sm font-bold text-white shadow-xs transition-colors hover:bg-[#082C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 sm:w-auto"
          >
            <Plus className="h-4 w-4 shrink-0" />
            Adicionar à Conduta
          </button>
        </div>

        {avisoDuplicado ? (
          <p
            role="alert"
            className="flex items-start gap-1.5 text-xs font-medium text-[#D97706]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{avisoDuplicado}</span>
          </p>
        ) : null}
      </form>
      ) : null}
    </section>
  );
}
