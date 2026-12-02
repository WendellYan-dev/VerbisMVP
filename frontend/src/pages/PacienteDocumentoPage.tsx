import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  FlaskConical,
  HeartHandshake,
  MessageCircle,
  Pill,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  User,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError, obterConsulta } from "../services/api";
import type { ConsultaProcessadaResponse } from "../types/consulta";

function formatarDataHora(isoString: string | null): string {
  if (!isoString) return "—";
  const data = new Date(isoString);
  if (Number.isNaN(data.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(data);
}

function formatarTelefoneExibicao(valor: string): string {
  const digitos = valor.replace(/\D/g, "");
  if (digitos.length === 11) {
    return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 7)}-${digitos.slice(7)}`;
  }
  if (digitos.length === 10) {
    return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 6)}-${digitos.slice(6)}`;
  }
  return valor;
}

function normalizarWhatsAppParaWaMe(telefone: string): string {
  const digitos = telefone.replace(/\D/g, "");
  if (!digitos) return "";
  if (digitos.length === 10 || digitos.length === 11) {
    return `55${digitos}`;
  }
  return digitos;
}

function calcularDiasRestantes(expiraEm: string | null): number | null {
  if (!expiraEm) return null;
  const fim = new Date(expiraEm).getTime();
  if (Number.isNaN(fim)) return null;
  const diffMs = fim - Date.now();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

export function PacienteDocumentoPage() {
  const { uuid } = useParams<{ uuid: string }>();

  const [consulta, setConsulta] = useState<ConsultaProcessadaResponse | null>(
    null
  );
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<{ status?: number; mensagem: string } | null>(
    null
  );
  const [linkCopiado, setLinkCopiado] = useState(false);

  const carregarDocumento = useCallback(async () => {
    if (!uuid) {
      setErro({ mensagem: "Identificador da consulta não informado na URL." });
      setCarregando(false);
      return;
    }

    setCarregando(true);
    setErro(null);
    try {
      const dados = await obterConsulta(uuid);
      setConsulta(dados);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setErro({ status: err.status, mensagem: err.detail });
      } else {
        setErro({
          mensagem:
            "Não foi possível carregar o documento clínico. Verifique se o servidor local está ativo e tente novamente.",
        });
      }
      setConsulta(null);
    } finally {
      setCarregando(false);
    }
  }, [uuid]);

  useEffect(() => {
    void carregarDocumento();
  }, [carregarDocumento]);

  const documentoExpirado = useMemo(() => {
    if (!consulta?.expira_em) return false;
    const timestamp = new Date(consulta.expira_em).getTime();
    if (Number.isNaN(timestamp)) return false;
    return timestamp < Date.now();
  }, [consulta?.expira_em]);

  const diasRestantes = useMemo(
    () => calcularDiasRestantes(consulta?.expira_em ?? null),
    [consulta?.expira_em]
  );

  const urlAtual =
    typeof window !== "undefined" ? window.location.href : "";

  const linkWhatsApp = useMemo(() => {
    if (!consulta) return "";
    const numero = normalizarWhatsAppParaWaMe(consulta.paciente_whatsapp);
    const mensagem = [
      `Olá, ${consulta.paciente_nome}!`,
      `Segue o link seguro com o resumo clínico e orientações da sua consulta no Verbis (disponível por 7 dias):`,
      urlAtual,
    ].join("\n\n");
    const base = numero ? `https://wa.me/${numero}` : "https://wa.me/";
    return `${base}?text=${encodeURIComponent(mensagem)}`;
  }, [consulta, urlAtual]);

  const handleImprimirPdf = () => {
    window.print();
  };

  const handleCopiarLink = async () => {
    if (!urlAtual) return;
    try {
      await navigator.clipboard.writeText(urlAtual);
      setLinkCopiado(true);
      window.setTimeout(() => setLinkCopiado(false), 2500);
    } catch {
      // Silencioso caso clipboard não esteja disponível em contexto HTTP não-localhost
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#F8FAFC] text-slate-900">
      {/* Barra superior (oculta na impressão PDF) */}
      <header className="no-print border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <Link
            to="/"
            className="inline-flex min-h-[48px] items-center gap-2.5 text-[#0B3B60] transition-opacity hover:opacity-85"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0B3B60] text-white">
              <Stethoscope className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <span className="block text-base font-extrabold tracking-tight text-[#0B3B60]">
                Verbis
              </span>
              <span className="block text-[11px] font-medium text-slate-500">
                Documento Clínico do Paciente
              </span>
            </div>
          </Link>

          <Link
            to="/"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-[#0B3B60] transition-colors hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Nova consulta
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
        {/* Estado de Carregamento */}
        {carregando ? (
          <section
            aria-busy="true"
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
          >
            <div className="h-7 w-64 animate-pulse rounded bg-slate-200" />
            <div className="h-16 w-full animate-pulse rounded-xl bg-slate-100" />
            <div className="h-32 w-full animate-pulse rounded-xl bg-slate-100" />
            <div className="h-32 w-full animate-pulse rounded-xl bg-slate-100" />
          </section>
        ) : erro ? (
          /* Estado de Erro (404 / Rede) */
          <section
            role="alert"
            className="rounded-2xl border border-[#FECACA] bg-white p-6 shadow-xs sm:p-8"
          >
            <div className="flex items-start gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#FEF2F2] text-[#DC2626]">
                <AlertCircle className="h-6 w-6" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="text-xl font-extrabold text-[#0B3B60]">
                  {erro.status === 404
                    ? "Documento clínico não encontrado"
                    : "Não foi possível abrir o documento"}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  {erro.mensagem}
                </p>
                <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => void carregarDocumento()}
                    className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#082C49]"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Tentar novamente
                  </button>
                  <Link
                    to="/"
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-[#0B3B60] transition-colors hover:bg-slate-50"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Voltar ao início
                  </Link>
                </div>
              </div>
            </div>
          </section>
        ) : !consulta ? null : consulta.status !== "APROVADA" ? (
          /* Consulta ainda não aprovada pelo médico */
          <section className="rounded-2xl border border-[#FDE68A] bg-white p-6 shadow-xs sm:p-8">
            <div className="flex items-start gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#FFFBEB] text-[#D97706]">
                <Clock className="h-6 w-6" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="text-xl font-extrabold text-[#0B3B60]">
                  Documento aguardando aprovação médica
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  O documento de <strong>{consulta.paciente_nome}</strong> ainda
                  está em revisão médica (Human-in-the-Loop) e só pode ser
                  liberado ao paciente após aprovação explícita do médico
                  responsável.
                </p>
                <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                  <Link
                    to={`/consulta/${consulta.uuid}`}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#082C49]"
                  >
                    Ir para revisão médica
                  </Link>
                  <Link
                    to="/"
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-[#0B3B60] transition-colors hover:bg-slate-50"
                  >
                    Voltar ao início
                  </Link>
                </div>
              </div>
            </div>
          </section>
        ) : documentoExpirado ? (
          /* Documento expirado (> 7 dias) */
          <section className="rounded-2xl border border-[#FECACA] bg-white p-6 shadow-xs sm:p-8">
            <div className="flex items-start gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#FEF2F2] text-[#DC2626]">
                <ShieldAlert className="h-6 w-6" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="text-xl font-extrabold text-[#0B3B60]">
                  Link temporário expirado
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  Em conformidade com a LGPD, este documento clínico ficou
                  disponível por 7 dias e expirou em{" "}
                  <strong>{formatarDataHora(consulta.expira_em)}</strong>. Caso
                  precise de uma nova via, entre em contato com seu médico.
                </p>
                <div className="mt-5">
                  <Link
                    to="/"
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#082C49]"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Voltar ao início
                  </Link>
                </div>
              </div>
            </div>
          </section>
        ) : (
          /* DOCUMENTO APROVADO DO PACIENTE */
          <div className="space-y-6">
            {/* Barra de ações (PDF + WhatsApp + Copiar link) — oculta na impressão */}
            <section className="no-print rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-bold text-[#0B3B60]">
                    Compartilhar ou salvar documento
                  </h2>
                  <p className="text-xs text-slate-500">
                    Salve em PDF pelo navegador ou envie o link gratuitamente no
                    WhatsApp do paciente.
                  </p>
                </div>

                <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
                  <button
                    type="button"
                    onClick={handleImprimirPdf}
                    className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#082C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60]"
                  >
                    <Printer className="h-4 w-4" />
                    Salvar / Imprimir PDF
                  </button>

                  <a
                    href={linkWhatsApp}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#059669] px-5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#059669]"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Enviar no WhatsApp
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleCopiarLink()}
                    className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    {linkCopiado ? (
                      <>
                        <Check className="h-4 w-4 text-[#059669]" />
                        Link copiado
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        Copiar link
                      </>
                    )}
                  </button>
                </div>
              </div>
            </section>

            {/* Aviso de expiração em 7 dias (LGPD) */}
            <section
              role="note"
              className="print-break-avoid flex items-start gap-3 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-sm text-amber-950"
            >
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706]" />
              <div className="min-w-0 flex-1">
                <p className="font-bold text-amber-950">
                  Link temporário válido por 7 dias (LGPD)
                  {diasRestantes !== null && diasRestantes > 0
                    ? ` — expira em ${diasRestantes} ${
                        diasRestantes === 1 ? "dia" : "dias"
                      }`
                    : ""}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-amber-900/90">
                  Por privacidade dos seus dados de saúde, este documento ficará
                  acessível até{" "}
                  <strong>{formatarDataHora(consulta.expira_em)}</strong>.
                  Recomendamos clicar em{" "}
                  <strong>&ldquo;Salvar / Imprimir PDF&rdquo;</strong> para
                  guardar sua cópia pessoal.
                </p>
              </div>
            </section>

            {/* Cabeçalho Clínico do Documento (visível também no PDF) */}
            <article className="print-clean-card rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-8">
              <header className="border-b border-slate-200 pb-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B3B60] text-white">
                      <FileText className="h-6 w-6" />
                    </div>
                    <div>
                      <p className="text-xs font-bold tracking-wider text-[#0D9488] uppercase">
                        Verbis · Registro Clínico Pós-Consulta
                      </p>
                      <h1 className="text-xl font-extrabold text-[#0B3B60] sm:text-2xl">
                        Resumo e Orientações ao Paciente
                      </h1>
                    </div>
                  </div>

                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1 text-xs font-bold text-[#059669]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Revisado e Aprovado pelo Médico
                  </span>
                </div>

                <dl className="mt-5 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                      <User className="h-3.5 w-3.5 text-[#0B3B60]" />
                      Paciente
                    </dt>
                    <dd className="mt-0.5 font-bold text-slate-900">
                      {consulta.paciente_nome}
                    </dd>
                  </div>

                  <div>
                    <dt className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                      <Calendar className="h-3.5 w-3.5 text-[#0284C7]" />
                      Data do atendimento
                    </dt>
                    <dd className="mt-0.5 font-semibold text-slate-800">
                      {formatarDataHora(consulta.criado_em)}
                    </dd>
                  </div>

                  <div>
                    <dt className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                      <MessageCircle className="h-3.5 w-3.5 text-[#059669]" />
                      WhatsApp cadastrado
                    </dt>
                    <dd className="mt-0.5 font-semibold text-slate-800">
                      {formatarTelefoneExibicao(consulta.paciente_whatsapp)}
                    </dd>
                  </div>
                </dl>
              </header>

              {/* OS 4 BLOCOS SEMÂNTICOS data-libras-block (preparados para feature futura, sem widget de Libras) */}
              <div className="mt-6 space-y-6">
                {/* Bloco 1: Resumo Clínico */}
                <section
                  data-libras-block="resumo-clinico"
                  className="print-break-avoid rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0B3B60]/10 text-[#0B3B60]">
                      <Stethoscope className="h-4 w-4" />
                    </div>
                    <h2 className="text-base font-bold text-[#0B3B60]">
                      Resumo Clínico
                    </h2>
                  </div>
                  <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-700 sm:text-base">
                    {consulta.documento_paciente.resumo_clinico.trim() ||
                      "Nenhum resumo clínico adicional foi registrado."}
                  </p>
                </section>

                {/* Bloco 2: Orientações ao Paciente */}
                <section
                  data-libras-block="orientacoes-paciente"
                  className="print-break-avoid rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-[#0D9488]">
                      <HeartHandshake className="h-4 w-4" />
                    </div>
                    <h2 className="text-base font-bold text-[#0B3B60]">
                      Orientações ao Paciente
                    </h2>
                  </div>
                  <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-700 sm:text-base">
                    {consulta.documento_paciente.orientacoes_paciente.trim() ||
                      "Siga as recomendações discutidas durante a consulta e retorne em caso de piora dos sintomas."}
                  </p>
                </section>

                {/* Bloco 3: Exames Solicitados */}
                <section
                  data-libras-block="exames-solicitados"
                  className="print-break-avoid rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-[#0284C7]">
                        <FlaskConical className="h-4 w-4" />
                      </div>
                      <h2 className="text-base font-bold text-[#0B3B60]">
                        Exames Solicitados
                      </h2>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                      {consulta.documento_paciente.exames_solicitados.length}
                    </span>
                  </div>

                  {consulta.documento_paciente.exames_solicitados.length ===
                  0 ? (
                    <p className="mt-3 text-sm text-slate-500">
                      Nenhum exame complementar solicitado nesta consulta.
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-2.5">
                      {consulta.documento_paciente.exames_solicitados.map(
                        (exame, idx) => (
                          <li
                            key={`exame-${idx}`}
                            className="flex items-start gap-2.5 rounded-lg border border-sky-100 bg-sky-50/40 px-3.5 py-2.5 text-sm font-medium text-slate-800"
                          >
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0284C7]" />
                            <span>{exame}</span>
                          </li>
                        )
                      )}
                    </ul>
                  )}
                </section>

                {/* Bloco 4: Prescrição Aprovada */}
                <section
                  data-libras-block="prescricao-aprovada"
                  className="print-break-avoid rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-[#059669]">
                        <Pill className="h-4 w-4" />
                      </div>
                      <h2 className="text-base font-bold text-[#0B3B60]">
                        Prescrição Aprovada
                      </h2>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                      {consulta.documento_paciente.prescricao_aprovada.length}
                    </span>
                  </div>

                  {consulta.documento_paciente.prescricao_aprovada.length ===
                  0 ? (
                    <p className="mt-3 text-sm text-slate-500">
                      Nenhuma prescrição medicamentosa incluída neste documento.
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-2.5">
                      {consulta.documento_paciente.prescricao_aprovada.map(
                        (medicamento, idx) => (
                          <li
                            key={`med-${idx}`}
                            className="flex items-start gap-2.5 rounded-lg border border-emerald-100 bg-emerald-50/40 px-3.5 py-2.5 text-sm font-medium text-slate-800"
                          >
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
                            <span>{medicamento}</span>
                          </li>
                        )
                      )}
                    </ul>
                  )}
                </section>
              </div>

              {/* Rodapé de rastreabilidade e conformidade */}
              <footer className="mt-8 border-t border-slate-200 pt-4 text-xs text-slate-500">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <span>
                    Documento gerado via <strong>Verbis</strong> com revisão e
                    aprovação médica explícita (Resolução CFM nº 2.454/2026).
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    Ref.: {consulta.uuid}
                  </span>
                </div>
              </footer>
            </article>
          </div>
        )}
      </main>
    </div>
  );
}
