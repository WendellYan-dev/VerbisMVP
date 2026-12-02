import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  FolderOpen,
  IdCard,
  Plus,
  RefreshCw,
  Search,
  Stethoscope,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { HeaderVerbis } from "../components/HeaderVerbis";
import {
  ApiError,
  buscarConsultasPaciente,
  formatarCpf,
  listarConsultas,
  normalizarCpf,
} from "../services/api";
import type { ConsultaResumoItem } from "../types/consulta";

const ITENS_POR_PAGINA = 10;
const DEBOUNCE_BUSCA_MS = 300;
const SKELETON_ROWS = [0, 1, 2, 3, 4];

function formatarDataHoraPtBr(isoString: string): string {
  try {
    const data = new Date(isoString);
    if (Number.isNaN(data.getTime())) {
      return isoString;
    }
    const dataFmt = new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(data);
    const horaFmt = new Intl.DateTimeFormat("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(data);
    return `${dataFmt} às ${horaFmt}`;
  } catch {
    return isoString;
  }
}

function classificarTermoBusca(termoBruto: string): {
  valido: boolean;
  cpf?: string;
  nome?: string;
} {
  const termo = termoBruto.trim();
  if (!termo) {
    return { valido: false };
  }
  const digitos = normalizarCpf(termo);
  const temLetras = /[A-Za-zÀ-ÿ]/.test(termo);

  if (digitos.length > 0 && !temLetras) {
    return { valido: true, cpf: digitos };
  }
  if (temLetras) {
    return { valido: true, nome: termo };
  }
  return { valido: false };
}

export function HistoricoConsultasPage() {
  const navigate = useNavigate();

  const [termoInput, setTermoInput] = useState("");
  const [termoDebounced, setTermoDebounced] = useState("");
  const [agruparPaciente, setAgruparPaciente] = useState(false);

  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [consultas, setConsultas] = useState<ConsultaResumoItem[]>([]);

  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [recarregarToken, setRecarregarToken] = useState(0);

  // Debounce da busca (~300ms) reiniciando a paginação para 1
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setTermoDebounced(termoInput.trim());
      setPage(1);
    }, DEBOUNCE_BUSCA_MS);

    return () => window.clearTimeout(timer);
  }, [termoInput]);

  const filtroPaciente = useMemo(
    () => classificarTermoBusca(termoDebounced),
    [termoDebounced]
  );

  const modoConsolidadoAtivo = agruparPaciente && filtroPaciente.valido;

  // Busca paginada (GET /api/consultas) ou consolidada por paciente (GET /api/consultas/buscar)
  useEffect(() => {
    const controller = new AbortController();
    let ativo = true;

    setCarregando(true);
    setErro(null);

    const carregar = async () => {
      try {
        if (modoConsolidadoAtivo) {
          const itens = await buscarConsultasPaciente(
            {
              cpf: filtroPaciente.cpf,
              nome: filtroPaciente.nome,
            },
            controller.signal
          );
          if (!ativo || controller.signal.aborted) return;
          setConsultas(itens);
          setTotal(itens.length);
          setTotalPages(itens.length > 0 ? 1 : 0);
        } else {
          const resposta = await listarConsultas(
            {
              page,
              per_page: ITENS_POR_PAGINA,
              q: termoDebounced || undefined,
            },
            controller.signal
          );
          if (!ativo || controller.signal.aborted) return;
          setConsultas(resposta.items);
          setTotal(resposta.total);
          setTotalPages(resposta.total_pages);
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (!ativo || controller.signal.aborted) return;
        const mensagem =
          err instanceof ApiError
            ? err.detail
            : "Não foi possível carregar o histórico de consultas. Verifique se o backend local está ativo.";
        setErro(mensagem);
        setConsultas([]);
      } finally {
        if (ativo && !controller.signal.aborted) {
          setCarregando(false);
        }
      }
    };

    void carregar();

    return () => {
      ativo = false;
      controller.abort();
    };
  }, [
    page,
    termoDebounced,
    modoConsolidadoAtivo,
    filtroPaciente.cpf,
    filtroPaciente.nome,
    recarregarToken,
  ]);

  const handleLimparBusca = () => {
    setTermoInput("");
    setTermoDebounced("");
    setPage(1);
  };

  const handleTrocarPagina = (novaPagina: number) => {
    if (novaPagina < 1 || (totalPages > 0 && novaPagina > totalPages)) {
      return;
    }
    setPage(novaPagina);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const labelContador = useMemo(() => {
    if (carregando && consultas.length === 0) {
      return "Carregando atendimentos...";
    }
    if (total === 1) {
      return "1 atendimento";
    }
    return `${total} atendimentos`;
  }, [carregando, consultas.length, total]);

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#F8FAFC] text-slate-900">
      <HeaderVerbis onNovaConsulta={() => navigate("/")} />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {/* Cabeçalho da tela */}
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-extrabold tracking-tight text-[#0B3B60] sm:text-3xl">
                Histórico de Consultas
              </h1>
              <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold tabular-nums text-[#0B3B60]">
                {labelContador}
              </span>
            </div>
            <p className="mt-1.5 max-w-2xl text-sm text-slate-600 sm:text-base">
              Pesquise atendimentos anteriores por nome ou CPF do paciente e
              acompanhe o status clínico.
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate("/")}
            className="inline-flex min-h-[48px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#082C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60]"
          >
            <Plus className="h-4 w-4 shrink-0" />
            Nova Consulta
          </button>
        </div>

        {/* Barra de pesquisa unificada por Nome ou CPF + agrupamento por paciente */}
        <section
          aria-label="Pesquisa de histórico clínico"
          className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <label htmlFor="busca-historico" className="sr-only">
                Buscar por nome do paciente ou CPF
              </label>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-slate-400"
              />
              <input
                id="busca-historico"
                type="search"
                value={termoInput}
                onChange={(e) => setTermoInput(e.target.value)}
                placeholder="Buscar por nome do paciente ou CPF (com ou sem pontuação)..."
                autoComplete="off"
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-4 pl-11 text-base text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 focus:outline-none"
              />
            </div>

            {termoInput.length > 0 ? (
              <button
                type="button"
                onClick={handleLimparBusca}
                className="inline-flex min-h-[48px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60]"
              >
                <X className="h-4 w-4" />
                Limpar
              </button>
            ) : null}
          </div>

          <div className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
            <label
              htmlFor="agrupar-paciente"
              className="inline-flex min-h-[48px] cursor-pointer items-center gap-3 rounded-lg pr-2 text-sm text-slate-700 select-none"
            >
              <input
                id="agrupar-paciente"
                type="checkbox"
                checked={agruparPaciente}
                onChange={(e) => {
                  setAgruparPaciente(e.target.checked);
                  setPage(1);
                }}
                className="h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 accent-[#0D9488] focus:ring-2 focus:ring-[#0D9488]/30"
              />
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                <Users className="h-4 w-4 shrink-0 text-[#0D9488]" />
                Agrupar todas as consultas deste paciente
              </span>
            </label>

            {agruparPaciente && !filtroPaciente.valido ? (
              <p className="text-xs text-slate-500">
                Digite um nome ou CPF acima para consolidar todo o histórico do
                paciente em uma única linha do tempo.
              </p>
            ) : modoConsolidadoAtivo ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-semibold text-[#0D9488]">
                Visão consolidada do paciente ativa
              </span>
            ) : (
              <p className="text-xs text-slate-500">
                Ordenado automaticamente do atendimento mais recente para o mais
                antigo
              </p>
            )}
          </div>
        </section>

        {/* Banner de erro amigável */}
        {erro ? (
          <section
            role="alert"
            className="mt-6 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-5 text-sm text-[#DC2626]"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                <div>
                  <p className="font-semibold">
                    Falha ao consultar o histórico de atendimentos
                  </p>
                  <p className="mt-0.5 text-red-800">{erro}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRecarregarToken((atual) => atual + 1)}
                className="inline-flex min-h-[48px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#FECACA] bg-white px-4 text-sm font-semibold text-[#DC2626] transition-colors hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#DC2626]"
              >
                <RefreshCw className="h-4 w-4" />
                Tentar novamente
              </button>
            </div>
          </section>
        ) : null}

        {/* Área principal da listagem */}
        <section aria-label="Lista de consultas" className="mt-6">
          {carregando ? (
            <div
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white divide-y divide-slate-200"
              aria-busy="true"
              aria-label="Carregando histórico de consultas"
            >
              {SKELETON_ROWS.map((idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-4 p-5 lg:grid-cols-12 lg:items-center"
                >
                  <div className="space-y-2 lg:col-span-4">
                    <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
                    <div className="h-4 w-36 animate-pulse rounded bg-slate-100" />
                  </div>
                  <div className="space-y-2 lg:col-span-4">
                    <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
                    <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" />
                  </div>
                  <div className="flex gap-2 lg:col-span-4 lg:justify-end">
                    <div className="h-12 flex-1 animate-pulse rounded-xl bg-slate-100 lg:w-40 lg:flex-none" />
                    <div className="h-12 flex-1 animate-pulse rounded-xl bg-slate-100 lg:w-36 lg:flex-none" />
                  </div>
                </div>
              ))}
            </div>
          ) : !erro && consultas.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                <FolderOpen className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-base font-bold text-[#0B3B60] sm:text-lg">
                {termoDebounced
                  ? `Nenhum atendimento encontrado para "${termoDebounced}"`
                  : "Nenhuma consulta registrada ainda"}
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">
                {termoDebounced
                  ? "Verifique o nome ou os dígitos do CPF informados, ou limpe o filtro para visualizar todos os atendimentos salvos."
                  : "Grave uma consulta ao vivo ou envie um arquivo de áudio para iniciar o histórico clínico do consultório."}
              </p>
              <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
                {termoDebounced ? (
                  <button
                    type="button"
                    onClick={handleLimparBusca}
                    className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 sm:w-auto"
                  >
                    <X className="h-4 w-4" />
                    Limpar busca
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => navigate("/")}
                  className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#082C49] sm:w-auto"
                >
                  <Plus className="h-4 w-4" />
                  Iniciar nova consulta
                </button>
              </div>
            </div>
          ) : !erro ? (
            <div className="space-y-4">
              {modoConsolidadoAtivo ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3 text-sm text-teal-950">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 shrink-0 text-[#0D9488]" />
                    <span>
                      Exibindo todas as{" "}
                      <strong className="tabular-nums">
                        {consultas.length}
                      </strong>{" "}
                      consultas vinculadas a{" "}
                      <strong>
                        {filtroPaciente.cpf
                          ? formatarCpf(filtroPaciente.cpf)
                          : filtroPaciente.nome}
                      </strong>{" "}
                      em ordem cronológica reversa.
                    </span>
                  </div>
                </div>
              ) : null}

              {/* Cabeçalho tabular discreto em telas grandes */}
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <div className="hidden grid-cols-12 gap-4 border-b border-slate-200 bg-slate-50/90 px-6 py-3 text-xs font-semibold text-slate-600 lg:grid">
                  <div className="lg:col-span-4 xl:col-span-3">
                    Paciente e CPF
                  </div>
                  <div className="lg:col-span-4 xl:col-span-4">
                    Queixa principal e status
                  </div>
                  <div className="text-right lg:col-span-4 xl:col-span-5">
                    Ações clínicas
                  </div>
                </div>

                <ul className="divide-y divide-slate-200">
                  {consultas.map((item) => {
                    const aprovada = item.status === "APROVADA";
                    const cpfFormatado = formatarCpf(item.paciente_cpf);

                    return (
                      <li
                        key={item.uuid}
                        className={`relative border-l-4 transition-colors hover:bg-slate-50/70 ${
                          aprovada
                            ? "border-l-[#059669]"
                            : "border-l-[#D97706]"
                        }`}
                      >
                        <div className="grid grid-cols-1 gap-4 p-4 sm:p-5 lg:grid-cols-12 lg:items-center lg:px-6">
                          {/* Identificação do paciente + CPF + Data/Hora */}
                          <div className="min-w-0 lg:col-span-4 xl:col-span-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 lg:justify-start">
                              <h2 className="truncate text-base font-bold text-[#0B3B60]">
                                {item.paciente_nome}
                              </h2>
                              {/* Badge no topo em mobile/tablet */}
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold lg:hidden ${
                                  aprovada
                                    ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]"
                                    : "border-[#FDE68A] bg-[#FFFBEB] text-[#D97706]"
                                }`}
                              >
                                {aprovada ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                ) : (
                                  <Clock className="h-3.5 w-3.5 shrink-0" />
                                )}
                                {aprovada
                                  ? "Consulta Aprovada"
                                  : "Aguardando Revisão Médica"}
                              </span>
                            </div>

                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
                              <span className="inline-flex items-center gap-1.5">
                                <IdCard className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                {cpfFormatado ? (
                                  <span className="font-medium tabular-nums text-slate-800">
                                    {cpfFormatado}
                                  </span>
                                ) : (
                                  <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-500">
                                    CPF não informado
                                  </span>
                                )}
                              </span>

                              <span className="inline-flex items-center gap-1.5 tabular-nums text-slate-500">
                                <CalendarClock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                {formatarDataHoraPtBr(item.criado_em)}
                              </span>
                            </div>
                          </div>

                          {/* Queixa principal + Badge de status no desktop */}
                          <div className="min-w-0 lg:col-span-4 xl:col-span-4">
                            <span
                              className={`mb-2 hidden items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold lg:inline-flex ${
                                aprovada
                                  ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]"
                                  : "border-[#FDE68A] bg-[#FFFBEB] text-[#D97706]"
                              }`}
                            >
                              {aprovada ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              ) : (
                                <Clock className="h-3.5 w-3.5 shrink-0" />
                              )}
                              {aprovada
                                ? "Consulta Aprovada"
                                : "Aguardando Revisão Médica"}
                            </span>
                            <p className="line-clamp-2 text-sm text-slate-700">
                              {item.queixa_principal ||
                                "Queixa principal em revisão"}
                            </p>
                          </div>

                          {/* Ações por consulta */}
                          <div className="flex flex-col gap-2 sm:flex-row lg:col-span-4 lg:flex-col xl:col-span-5 xl:flex-row xl:justify-end">
                            <Link
                              to={`/consulta/${item.uuid}`}
                              className="inline-flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#0B3B60] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#082C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60]"
                            >
                              <Stethoscope className="h-4 w-4 shrink-0" />
                              <span>Abrir Prontuário / Revisar</span>
                            </Link>

                            {aprovada ? (
                              <Link
                                to={`/paciente/${item.uuid}`}
                                className="inline-flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 text-sm font-semibold text-[#059669] transition-colors hover:bg-emerald-100/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#059669]"
                              >
                                <FileText className="h-4 w-4 shrink-0" />
                                <span>Documento do Paciente</span>
                              </Link>
                            ) : (
                              <button
                                type="button"
                                disabled
                                title="Aprove a revisão médica para liberar o documento público do paciente"
                                className="inline-flex min-h-[48px] cursor-not-allowed items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm font-medium text-slate-400"
                              >
                                <FileText className="h-4 w-4 shrink-0" />
                                <span>Documento Pendente</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Controles completos de paginação */}
              {!modoConsolidadoAtivo && total > 0 ? (
                <nav
                  aria-label="Paginação do histórico de consultas"
                  className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 sm:flex-row sm:px-6"
                >
                  <p className="text-sm text-slate-600 tabular-nums">
                    Página{" "}
                    <strong className="font-semibold text-[#0B3B60]">
                      {page}
                    </strong>{" "}
                    de{" "}
                    <strong className="font-semibold text-[#0B3B60]">
                      {Math.max(1, totalPages)}
                    </strong>{" "}
                    <span className="text-slate-500">
                      ({total} {total === 1 ? "atendimento" : "atendimentos"})
                    </span>
                  </p>

                  <div className="flex w-full items-center gap-2.5 sm:w-auto">
                    <button
                      type="button"
                      onClick={() => handleTrocarPagina(page - 1)}
                      disabled={page <= 1 || carregando}
                      className="inline-flex min-h-[48px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-[#0B3B60] transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400 sm:flex-none"
                    >
                      <ChevronLeft className="h-4 w-4 shrink-0" />
                      Anterior
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTrocarPagina(page + 1)}
                      disabled={page >= totalPages || carregando}
                      className="inline-flex min-h-[48px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-[#0B3B60] transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400 sm:flex-none"
                    >
                      Próxima
                      <ChevronRight className="h-4 w-4 shrink-0" />
                    </button>
                  </div>
                </nav>
              ) : null}
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}
