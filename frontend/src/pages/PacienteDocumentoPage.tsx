import {
  AlertCircle,
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Hand,
  MessageCircle,
  Printer,
  RefreshCw,
  ShieldAlert,
  Stethoscope,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  type BlocoLibrasId,
  FichaAnamneseDocumento,
} from "../components/FichaAnamneseDocumento";
import { ROTULO_STATUS_VLIBRAS } from "../components/PainelLegendasAoVivo";
import {
  type StatusVLibras,
  VLibrasController,
} from "../components/VLibrasController";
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

function normalizarWhatsAppParaWaMe(telefone: string): string {
  const digitos = telefone.replace(/\D/g, "");
  if (!digitos) return "";
  if (digitos.length === 10 || digitos.length === 11) {
    return `55${digitos}`;
  }
  return digitos;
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
  const [textoBlocoLibras, setTextoBlocoLibras] = useState<{
    bloco: BlocoLibrasId;
    texto: string;
    chave: number;
  } | null>(null);
  const [statusVLibras, setStatusVLibras] = useState<StatusVLibras>("inativo");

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

  const urlAtual =
    typeof window !== "undefined" ? window.location.href : "";

  const linkWhatsApp = useMemo(() => {
    if (!consulta) return "";
    const numero = normalizarWhatsAppParaWaMe(consulta.paciente_whatsapp);
    const mensagem = [
      `Olá, ${consulta.paciente_nome}!`,
      `Segue o link seguro com a ficha clínica e orientações da sua consulta no Verbis (disponível por 7 dias):`,
      urlAtual,
    ].join("\n\n");
    const base = numero ? `https://wa.me/${numero}` : "https://wa.me/";
    return `${base}?text=${encodeURIComponent(mensagem)}`;
  }, [consulta, urlAtual]);

  const documentoLiberado = Boolean(
    consulta && consulta.status === "APROVADA" && !documentoExpirado
  );
  const librasAtivo =
    documentoLiberado && Boolean(consulta?.acessibilidade_libras);

  const handleVerEmLibras = useCallback(
    (bloco: BlocoLibrasId, texto: string) => {
      setTextoBlocoLibras({ bloco, texto, chave: Date.now() });
    },
    []
  );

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
    <div className="min-h-screen w-full overflow-x-hidden bg-[#F8FAFC] text-slate-900 print:bg-white">
      {/* Barra superior (oculta na impressão PDF) */}
      <header className="no-print border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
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

          <div className="flex flex-wrap items-center gap-2">
            {uuid ? (
              <Link
                to={`/consulta/${uuid}`}
                aria-label="Voltar para revisão da consulta"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100/80 hover:text-[#0B3B60] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60]"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" />
                <span className="sm:hidden">Revisão</span>
                <span className="hidden sm:inline">Voltar à consulta</span>
              </Link>
            ) : null}

            <Link
              to="/"
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-[#0B3B60] transition-colors hover:bg-slate-50"
            >
              Nova consulta
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8 print:max-w-none print:p-0">
        {/* Estado de Carregamento */}
        {carregando ? (
          <section
            aria-busy="true"
            className="mx-auto max-w-[210mm] space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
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
            className="mx-auto max-w-[210mm] rounded-2xl border border-[#FECACA] bg-white p-6 shadow-xs sm:p-8"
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
          <section className="mx-auto max-w-[210mm] rounded-2xl border border-[#FDE68A] bg-white p-6 shadow-xs sm:p-8">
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
          <section className="mx-auto max-w-[210mm] rounded-2xl border border-[#FECACA] bg-white p-6 shadow-xs sm:p-8">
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
          /* DOCUMENTO APROVADO DO PACIENTE (FICHA A4 PADRONIZADA) */
          <div className="space-y-5 print:space-y-0">
            {/* Barra de ações (PDF + WhatsApp + Copiar link) — oculta na impressão */}
            <section className="no-print mx-auto max-w-[210mm] rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-bold text-[#0B3B60]">
                    Compartilhar ou salvar documento em PDF
                  </h2>
               
                </div>

                <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
                  <button
                    type="button"
                    onClick={handleImprimirPdf}
                    className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#082C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60]"
                  >
                    <Printer className="h-4 w-4 shrink-0" />
                    <span>Salvar / Imprimir PDF</span>
                  </button>

                  <a
                    href={linkWhatsApp}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#059669] px-5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#059669]"
                  >
                    <MessageCircle className="h-4 w-4 shrink-0" />
                    <span>Enviar no WhatsApp</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleCopiarLink()}
                    className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    {linkCopiado ? (
                      <>
                        <Check className="h-4 w-4 shrink-0 text-[#059669]" />
                        <span>Link copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 shrink-0" />
                        <span>Copiar link</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </section>

            {librasAtivo ? (
              <section
                aria-label="Acessibilidade em Libras"
                className="no-print mx-auto flex max-w-[210mm] flex-col gap-2 rounded-2xl border border-[#99F6E4] bg-[#F0FDFA] p-4 text-sm text-teal-950 sm:flex-row sm:items-center sm:justify-between sm:p-5"
              >
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0D9488] text-white"
                  >
                    <Hand className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-sm font-bold text-[#0B3B60]">
                      Este documento tem intérprete em Libras
                    </h2>
                    <p className="mt-0.5 text-xs leading-relaxed text-teal-900 sm:text-sm">
                      Toque em “Ver em Libras” em cada parte do documento para o
                      avatar VLibras sinalizar o conteúdo.
                    </p>
                  </div>
                </div>
                <span
                  role="status"
                  className={`inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border bg-white px-2.5 py-1 text-xs font-medium sm:self-auto ${
                    statusVLibras === "erro"
                      ? "border-[#FECACA] text-[#DC2626]"
                      : "border-[#99F6E4] text-teal-900"
                  }`}
                >
                  {ROTULO_STATUS_VLIBRAS[statusVLibras]}
                </span>
              </section>
            ) : null}

            {/* Ficha A4 Padronizada com os 4 blocos data-libras-block */}
            <FichaAnamneseDocumento
              pacienteNome={consulta.paciente_nome}
              pacienteCpf={consulta.paciente_cpf}
              pacienteWhatsapp={consulta.paciente_whatsapp}
              criadoEm={consulta.criado_em}
              expiraEm={consulta.expira_em}
              status={consulta.status}
              consultaUuid={consulta.uuid}
              anamnese={consulta.anamnese}
              documentoPaciente={consulta.documento_paciente}
              incluirAtributosLibras
              onVerEmLibras={librasAtivo ? handleVerEmLibras : undefined}
              blocoLibrasAtivo={librasAtivo ? (textoBlocoLibras?.bloco ?? null) : null}
            />
          </div>
        )}
      </main>

      <VLibrasController
        ativo={librasAtivo}
        textoParaSinalizar={textoBlocoLibras?.texto ?? null}
        chaveSinalizacao={textoBlocoLibras?.chave ?? null}
        onStatusChange={setStatusVLibras}
      />
    </div>
  );
}
