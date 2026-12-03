import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  FileText,
  FlaskConical,
  Loader2,
  Phone,
  Pill,
  PlusCircle,
  Printer,
  Send,
  ShieldCheck,
  User,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError, aprovarConsulta, reavaliarLacunas } from "../services/api";
import type {
  AnamneseEstruturada,
  AprovacaoMedicaRequest,
  ConsultaProcessadaResponse,
  PerguntaRespondida,
  PerguntaSugerida,
  ReavaliarLacunasRequest,
  SugestaoClinica,
} from "../types/consulta";
import { AcordeaoToggleButton } from "./AcordeaoToggleButton";
import { AdicionarCondutaManualCard } from "./AdicionarCondutaManualCard";
import { AnamneseEditavelCard } from "./AnamneseEditavelCard";
import {
  CopilotoLacunasCard,
  type EstadoLacunaLocal,
} from "./CopilotoLacunasCard";
import { FichaAnamneseDocumento } from "./FichaAnamneseDocumento";
import { SugestoesAuditadasCard } from "./SugestoesAuditadasCard";
import { TranscricaoDiarizadaCard } from "./TranscricaoDiarizadaCard";

type ChaveSecaoRevisao =
  | "transcricao"
  | "anamnese"
  | "lacunas"
  | "sugestoes"
  | "condutaManual"
  | "documentoFinal";

const TOTAL_SECOES_REVISAO = 6;

function obterEstadoInicialSecoes(): Record<ChaveSecaoRevisao, boolean> {
  const isDesktop =
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true;
  return {
    transcricao: false,
    anamnese: true,
    lacunas: isDesktop,
    sugestoes: true,
    condutaManual: true,
    documentoFinal: true,
  };
}

interface RevisaoMedicaPanelProps {
  consulta: ConsultaProcessadaResponse;
  onNovaConsulta: () => void;
  onConsultaAprovada?: (consultaAtualizada: ConsultaProcessadaResponse) => void;
  onConsultaAtualizada?: (
    consultaAtualizada: ConsultaProcessadaResponse
  ) => void;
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

function clonarAnamnese(anamnese: AnamneseEstruturada): AnamneseEstruturada {
  return {
    ...anamnese,
    sintomas: anamnese.sintomas.map((s) => ({ ...s })),
    alergias: [...anamnese.alergias],
    ficha_complementar: anamnese.ficha_complementar
      ? { ...anamnese.ficha_complementar }
      : null,
  };
}

function inicializarEstadosLacunas(
  perguntas: PerguntaSugerida[],
  anterior?: Record<string, EstadoLacunaLocal>
): Record<string, EstadoLacunaLocal> {
  const mapa: Record<string, EstadoLacunaLocal> = {};
  for (const item of perguntas) {
    const existente = anterior?.[item.pergunta];
    mapa[item.pergunta] = existente
      ? { ...existente }
      : { realizada: false, resposta: "" };
  }
  return mapa;
}

export function RevisaoMedicaPanel({
  consulta,
  onNovaConsulta,
  onConsultaAprovada,
  onConsultaAtualizada,
}: RevisaoMedicaPanelProps) {
  const navigate = useNavigate();

  // Estado local editável da Anamnese (Bloco 2)
  const [anamnese, setAnamnese] = useState<AnamneseEstruturada>(() =>
    clonarAnamnese(consulta.anamnese)
  );

  // Estado local do Copiloto de Lacunas (Bloco 3 — Agente 2)
  const [estadosLacunas, setEstadosLacunas] = useState<
    Record<string, EstadoLacunaLocal>
  >(() => inicializarEstadosLacunas(consulta.perguntas_sugeridas));

  // Estado local editável das sugestões aprovadas (Bloco 4)
  const [sugestoesAprovadas, setSugestoesAprovadas] = useState<
    SugestaoClinica[]
  >(() => consulta.sugestoes_aprovadas.map((s) => ({ ...s })));

  // Estado local editável do documento do paciente (Bloco 5)
  const [resumoClinico, setResumoClinico] = useState<string>(
    () => consulta.documento_paciente.resumo_clinico
  );
  const [orientacoesPaciente, setOrientacoesPaciente] = useState<string>(
    () => consulta.documento_paciente.orientacoes_paciente
  );

  // Estados de requisição (reavaliação de lacunas e aprovação final)
  const [reavaliandoLacunas, setReavaliandoLacunas] = useState(false);
  const [erroReavaliacao, setErroReavaliacao] = useState<string | null>(null);
  const [mensagemReavaliacao, setMensagemReavaliacao] = useState<string | null>(
    null
  );

  const [salvandoAprovacao, setSalvandoAprovacao] = useState(false);
  const [erroAprovacao, setErroAprovacao] = useState<string | null>(null);

  // Estado dos acordeões da Etapa 2 (transcrição fechada; copiloto aberto no desktop e fechado no mobile)
  const [secoesAbertas, setSecoesAbertas] = useState<
    Record<ChaveSecaoRevisao, boolean>
  >(() => obterEstadoInicialSecoes());

  const alternarSecao = (chave: ChaveSecaoRevisao) => {
    setSecoesAbertas((prev) => ({ ...prev, [chave]: !prev[chave] }));
  };

  const expandirTodasSecoes = () => {
    setSecoesAbertas({
      transcricao: true,
      anamnese: true,
      lacunas: true,
      sugestoes: true,
      condutaManual: true,
      documentoFinal: true,
    });
  };

  const recolherTodasSecoes = () => {
    setSecoesAbertas({
      transcricao: false,
      anamnese: false,
      lacunas: false,
      sugestoes: false,
      condutaManual: false,
      documentoFinal: false,
    });
  };

  const irParaCopilotoLacunas = () => {
    setSecoesAbertas((prev) => ({ ...prev, lacunas: true }));
    window.setTimeout(() => {
      const alvoId =
        typeof window !== "undefined" && window.innerWidth >= 1024
          ? "desktop-secao-copiloto-lacunas"
          : "mobile-secao-copiloto-lacunas";
      document
        .getElementById(alvoId)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  };

  const totalSecoes = TOTAL_SECOES_REVISAO;
  const totalSecoesAbertas = Object.values(secoesAbertas).filter(Boolean).length;

  // Reset completo apenas quando outra consulta (uuid diferente) for carregada
  useEffect(() => {
    setAnamnese(clonarAnamnese(consulta.anamnese));
    setSugestoesAprovadas(consulta.sugestoes_aprovadas.map((s) => ({ ...s })));
    setResumoClinico(consulta.documento_paciente.resumo_clinico);
    setOrientacoesPaciente(consulta.documento_paciente.orientacoes_paciente);
    setEstadosLacunas(inicializarEstadosLacunas(consulta.perguntas_sugeridas));
    setSecoesAbertas(obterEstadoInicialSecoes());
    setErroReavaliacao(null);
    setMensagemReavaliacao(null);
    setErroAprovacao(null);
  }, [consulta.uuid]);

  // Sincroniza perguntas novas/remanescentes preservando edições já digitadas
  useEffect(() => {
    setEstadosLacunas((prev) =>
      inicializarEstadosLacunas(consulta.perguntas_sugeridas, prev)
    );
  }, [consulta.perguntas_sugeridas]);

  // Validação obrigatória das perguntas marcadas como realizadas
  const totalLacunasSemResposta = useMemo(
    () =>
      consulta.perguntas_sugeridas.filter((item) => {
        const estado = estadosLacunas[item.pergunta];
        return Boolean(estado?.realizada && estado.resposta.trim().length === 0);
      }).length,
    [consulta.perguntas_sugeridas, estadosLacunas]
  );

  const possuiPendenciaResposta = totalLacunasSemResposta > 0;
  const ocupado = salvandoAprovacao || reavaliandoLacunas;

  // Sincronização automática e sem duplicatas de exames_solicitados e prescricao_aprovada
  const examesSolicitados = useMemo(() => {
    const vistos = new Set<string>();
    const lista: string[] = [];
    for (const s of sugestoesAprovadas) {
      if (!s.aceito || s.tipo !== "EXAME") continue;
      const nome = s.nome.trim();
      const chave = nome.toLowerCase();
      if (nome && !vistos.has(chave)) {
        vistos.add(chave);
        lista.push(nome);
      }
    }
    return lista;
  }, [sugestoesAprovadas]);

  const prescricaoAprovada = useMemo(() => {
    const vistos = new Set<string>();
    const lista: string[] = [];
    for (const s of sugestoesAprovadas) {
      if (!s.aceito || s.tipo !== "MEDICAMENTO") continue;
      const nome = s.nome.trim();
      const chave = nome.toLowerCase();
      if (nome && !vistos.has(chave)) {
        vistos.add(chave);
        lista.push(nome);
      }
    }
    return lista;
  }, [sugestoesAprovadas]);

  const totalSugestoesAceitas = useMemo(
    () => sugestoesAprovadas.filter((s) => s.aceito).length,
    [sugestoesAprovadas]
  );

  const handleToggleAceito = (id: string) => {
    setSugestoesAprovadas((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, aceito: !item.aceito } : item
      )
    );
  };

  const handleAdicionarCondutaManual = (novaSugestao: SugestaoClinica) => {
    setSugestoesAprovadas((prev) => [...prev, novaSugestao]);
  };

  const handleRemoverSugestao = (id: string) => {
    setSugestoesAprovadas((prev) => prev.filter((item) => item.id !== id));
  };

  const handleTogglePerguntaRealizada = (pergunta: string) => {
    setErroReavaliacao(null);
    setEstadosLacunas((prev) => {
      const atual = prev[pergunta] ?? { realizada: false, resposta: "" };
      return {
        ...prev,
        [pergunta]: {
          ...atual,
          realizada: !atual.realizada,
        },
      };
    });
  };

  const handleChangeRespostaLacuna = (pergunta: string, resposta: string) => {
    setErroReavaliacao(null);
    setEstadosLacunas((prev) => {
      const atual = prev[pergunta] ?? { realizada: true, resposta: "" };
      return {
        ...prev,
        [pergunta]: {
          ...atual,
          resposta,
        },
      };
    });
  };

  const sanitizarAnamnese = (
    base: AnamneseEstruturada
  ): AnamneseEstruturada => ({
    ...base,
    sintomas: base.sintomas.filter(
      (s) =>
        s.nome.trim() !== "" ||
        s.duracao.trim() !== "" ||
        s.intensidade.trim() !== ""
    ),
    alergias: base.alergias.map((a) => a.trim()).filter((a) => a.length > 0),
  });

  const handleReavaliarLacunas = async () => {
    if (ocupado || possuiPendenciaResposta) return;

    const perguntasPayload: PerguntaRespondida[] =
      consulta.perguntas_sugeridas.map((item) => {
        const estado = estadosLacunas[item.pergunta] ?? {
          realizada: false,
          resposta: "",
        };
        return {
          pergunta: item.pergunta,
          prioridade: item.prioridade,
          motivo: item.motivo,
          realizada: estado.realizada,
          resposta: estado.realizada ? estado.resposta.trim() : "",
        };
      });

    const totalEnviadas = perguntasPayload.filter(
      (p) => p.realizada && p.resposta.length > 0
    ).length;
    if (totalEnviadas === 0) return;

    setErroReavaliacao(null);
    setMensagemReavaliacao(null);
    setReavaliandoLacunas(true);

    const payload: ReavaliarLacunasRequest = {
      anamnese_atual: sanitizarAnamnese(anamnese),
      perguntas_respondidas: perguntasPayload,
    };

    try {
      const atualizada = await reavaliarLacunas(consulta.uuid, payload);

      // Atualiza imediatamente todos os painéis da Etapa 2 preservando itens manuais do médico
      setAnamnese(clonarAnamnese(atualizada.anamnese));
      setSugestoesAprovadas((prev) => {
        const manuais = prev.filter(
          (item) => item.status_auditoria === "ADICIONADO_MEDICO"
        );
        const novasIa = atualizada.sugestoes_aprovadas.map((s) => ({
          ...s,
          aceito: false,
        }));
        return [...novasIa, ...manuais];
      });
      setResumoClinico(atualizada.documento_paciente.resumo_clinico);
      setOrientacoesPaciente(atualizada.documento_paciente.orientacoes_paciente);
      setEstadosLacunas(
        inicializarEstadosLacunas(atualizada.perguntas_sugeridas)
      );

      onConsultaAtualizada?.(atualizada);
      setMensagemReavaliacao(
        `Conduta reavaliada com ${totalEnviadas} ${
          totalEnviadas === 1 ? "nova resposta" : "novas respostas"
        }. Anamnese, sugestões auditadas e bloqueios do Agente 4 foram atualizados.`
      );
    } catch (err: unknown) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : "Não foi possível reavaliar a conduta agora. Suas respostas foram preservadas — tente novamente.";
      setErroReavaliacao(msg);
    } finally {
      setReavaliandoLacunas(false);
    }
  };

  const handleAprovarConsulta = async () => {
    if (ocupado || possuiPendenciaResposta) return;
    setErroAprovacao(null);
    setSalvandoAprovacao(true);

    const payload: AprovacaoMedicaRequest = {
      anamnese: sanitizarAnamnese(anamnese),
      sugestoes_aprovadas: sugestoesAprovadas,
      documento_paciente: {
        resumo_clinico: resumoClinico,
        orientacoes_paciente: orientacoesPaciente,
        exames_solicitados: examesSolicitados,
        prescricao_aprovada: prescricaoAprovada,
      },
    };

    try {
      const atualizada = await aprovarConsulta(consulta.uuid, payload);
      onConsultaAprovada?.(atualizada);
      navigate(`/paciente/${consulta.uuid}`);
    } catch (err: unknown) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : "Não foi possível salvar a aprovação médica. Suas edições foram preservadas — tente novamente.";
      setErroAprovacao(msg);
    } finally {
      setSalvandoAprovacao(false);
    }
  };

  const handleGerarPdf = () => {
    window.print();
  };

  return (
    <>
      <div className="no-print space-y-6 pb-40 sm:pb-32 lg:pb-28">
        {/* A) CABEÇALHO DA REVISÃO */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                  consulta.status === "APROVADA"
                    ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]"
                    : "border-[#FDE68A] bg-[#FFFBEB] text-[#D97706]"
                }`}
              >
                {consulta.status === "APROVADA" ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <Clock className="h-3.5 w-3.5" />
                )}
                {consulta.status}
              </span>

              {consulta.consentimento_lgpd ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1 text-xs font-semibold text-[#059669]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Consentimento LGPD/CFM registrado
                </span>
              ) : null}

             
            </div>

            <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-1">
              <div className="flex items-center gap-2 text-[#0B3B60]">
                <User className="h-5 w-5 shrink-0 text-[#0D9488]" />
                <h2 className="truncate text-xl font-extrabold sm:text-2xl">
                  {consulta.paciente_nome}
                </h2>
              </div>

              <div className="flex items-center gap-1.5 text-sm font-medium text-slate-600">
                <Phone className="h-4 w-4 shrink-0 text-[#0284C7]" />
                <span>
                  WhatsApp: {formatarTelefoneExibicao(consulta.paciente_whatsapp)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex w-full shrink-0 flex-col flex-wrap gap-2 sm:w-auto sm:flex-row sm:items-center lg:justify-end">
            <button
              type="button"
              onClick={handleGerarPdf}
              disabled={ocupado}
              className="inline-flex min-h-[48px] max-w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#0B3B60]/25 bg-white px-4 text-center text-sm font-semibold whitespace-normal text-[#0B3B60] transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Printer className="h-4 w-4 shrink-0 text-[#0D9488]" />
              <span>Gerar / Imprimir PDF</span>
            </button>

            <button
              type="button"
              onClick={onNovaConsulta}
              disabled={ocupado}
              className="inline-flex min-h-[48px] max-w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-center text-sm font-semibold whitespace-normal text-[#0B3B60] transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <PlusCircle className="h-4 w-4 shrink-0" />
              <span>Nova Consulta</span>
            </button>
          </div>
        </div>
      </section>

      {/* Barra compacta de atalhos globais dos acordeões (Expandir / Recolher todos) */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <p className="text-xs font-medium text-slate-600 tabular-nums">
          Organização da revisão médica:{" "}
          <strong className="text-[#0B3B60]">
            {totalSecoesAbertas} de {totalSecoes}
          </strong>{" "}
          seções abertas
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={expandirTodasSecoes}
            disabled={totalSecoesAbertas === totalSecoes}
            className="inline-flex min-h-[48px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-[#0B3B60] transition-colors hover:border-[#0B3B60]/30 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
          >
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-[#0D9488]" />
            <span>Expandir todos</span>
          </button>

          <button
            type="button"
            onClick={recolherTodasSecoes}
            disabled={totalSecoesAbertas === 0}
            className="inline-flex min-h-[48px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-[#0B3B60] transition-colors hover:border-[#0B3B60]/30 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
          >
            <ChevronsDownUp className="h-4 w-4 shrink-0 text-slate-500" />
            <span>Recolher todos</span>
          </button>
        </div>
      </div>

      {/* Banner discreto no topo da revisão quando uma reavaliação foi concluída */}
      {mensagemReavaliacao ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start justify-between gap-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 text-sm text-emerald-950"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#059669]" />
            <p className="font-medium">{mensagemReavaliacao}</p>
          </div>
          <button
            type="button"
            onClick={() => setMensagemReavaliacao(null)}
            aria-label="Fechar confirmação de reavaliação"
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-emerald-800 hover:bg-emerald-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {/* GRID RESPONSIVO 12 COLUNAS */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* COLUNA PRINCIPAL (8 colunas no desktop) */}
        <div className="space-y-6 lg:col-span-8">
          {/* B) BLOCO 1 — TRANSCRIÇÃO DIARIZADA COLAPSÁVEL (inicia fechada) */}
          <TranscricaoDiarizadaCard
            transcricao={consulta.transcricao}
            aberto={secoesAbertas.transcricao}
            onAlternar={() => alternarSecao("transcricao")}
          />

          {/* D-MOBILE) COPILOTO DE LACUNAS CLÍNICAS — somente mobile/tablet (< lg), após Transcrição */}
          <div className="lg:hidden">
            <CopilotoLacunasCard
              idPrefix="mobile"
              perguntas={consulta.perguntas_sugeridas}
              estadosPorPergunta={estadosLacunas}
              onToggleRealizada={handleTogglePerguntaRealizada}
              onChangeResposta={handleChangeRespostaLacuna}
              onReavaliar={() => void handleReavaliarLacunas()}
              reavaliando={reavaliandoLacunas}
              desabilitado={salvandoAprovacao}
              erroReavaliacao={erroReavaliacao}
              onFecharErro={() => setErroReavaliacao(null)}
              mensagemConfirmacao={mensagemReavaliacao}
              onFecharConfirmacao={() => setMensagemReavaliacao(null)}
              aberto={secoesAbertas.lacunas}
              onAlternar={() => alternarSecao("lacunas")}
            />
          </div>

          {/* C) BLOCO 2 — ANAMNESE ESTRUTURADA EDITÁVEL (AGENTE 1) */}
          <AnamneseEditavelCard
            anamnese={anamnese}
            onChange={setAnamnese}
            disabled={ocupado}
            aberto={secoesAbertas.anamnese}
            onAlternar={() => alternarSecao("anamnese")}
          />

          {/* E) BLOCO 4 — SUGESTÕES CLÍNICAS AUDITADAS (AGENTE 3 + AGENTE 4) */}
          <SugestoesAuditadasCard
            sugestoesAprovadas={sugestoesAprovadas}
            sugestoesBloqueadas={consulta.sugestoes_bloqueadas}
            onToggleAceito={handleToggleAceito}
            onRemoverSugestao={handleRemoverSugestao}
            disabled={ocupado}
            aberto={secoesAbertas.sugestoes}
            onAlternar={() => alternarSecao("sugestoes")}
          />

          {/* E.2) ADIÇÃO MANUAL & AUTOCOMPLETE DE EXAMES E MEDICAMENTOS */}
          <AdicionarCondutaManualCard
            sugestoesExistentes={sugestoesAprovadas}
            onAdicionar={handleAdicionarCondutaManual}
            disabled={ocupado}
            aberto={secoesAbertas.condutaManual}
            onAlternar={() => alternarSecao("condutaManual")}
          />

          {/* F) BLOCO 5 — REVISÃO DO DOCUMENTO DO PACIENTE & APROVAÇÃO FINAL */}
          <section
            id="secao-aprovacao-final"
            className="rounded-2xl border-2 border-[#0B3B60]/20 bg-white p-5 shadow-xs sm:p-6"
          >
            <div
              className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${
                secoesAbertas.documentoFinal
                  ? "border-b border-slate-100 pb-4"
                  : ""
              }`}
            >
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B3B60] text-white">
                  <FileText className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-[#0B3B60] sm:text-lg">
                      Revisão do Documento do Paciente &amp; Aprovação Final
                    </h2>
                    <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0284C7]">
                      {examesSolicitados.length}{" "}
                      {examesSolicitados.length === 1 ? "exame" : "exames"}
                    </span>
                    <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0D9488]">
                      {prescricaoAprovada.length}{" "}
                      {prescricaoAprovada.length === 1
                        ? "prescrição"
                        : "prescrições"}
                    </span>
                  </div>
                
                </div>
              </div>

              <AcordeaoToggleButton
                aberto={secoesAbertas.documentoFinal}
                onToggle={() => alternarSecao("documentoFinal")}
                controlsId="painel-aprovacao-final"
                tituloSecao="Revisão do Documento do Paciente e Aprovação Final"
              />
            </div>

            {secoesAbertas.documentoFinal ? (
              <div id="painel-aprovacao-final" className="mt-5 space-y-5">
              {/* Resumo clínico do paciente */}
              <div>
                <label
                  htmlFor="doc-resumo-clinico"
                  className="mb-1.5 block text-sm font-semibold text-slate-800"
                >
                  Resumo clínico para o paciente
                </label>
                <textarea
                  id="doc-resumo-clinico"
                  rows={4}
                  value={resumoClinico}
                  onChange={(e) => setResumoClinico(e.target.value)}
                  disabled={ocupado}
                  placeholder="Resumo claro e acolhedor sobre o que foi avaliado na consulta..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              {/* Orientações ao paciente */}
              <div>
                <label
                  htmlFor="doc-orientacoes-paciente"
                  className="mb-1.5 block text-sm font-semibold text-slate-800"
                >
                  Orientações e sinais de alerta para o paciente
                </label>
                <textarea
                  id="doc-orientacoes-paciente"
                  rows={4}
                  value={orientacoesPaciente}
                  onChange={(e) => setOrientacoesPaciente(e.target.value)}
                  disabled={ocupado}
                  placeholder="Orientações práticas, cuidados em casa e quando retornar ao atendimento..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              {/* Sincronização automática de Exames e Prescrição */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#0284C7]">
                      <FlaskConical className="h-4 w-4 shrink-0" />
                      <span>Exames solicitados (sincronizado)</span>
                    </div>
                    <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-[#0284C7]">
                      {examesSolicitados.length}
                    </span>
                  </div>
                  {examesSolicitados.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      Nenhum exame marcado como aceito.
                    </p>
                  ) : (
                    <ul className="mt-2.5 space-y-1.5">
                      {examesSolicitados.map((exame, idx) => (
                        <li
                          key={`exame-sync-${idx}`}
                          className="flex items-start gap-2 text-xs font-medium text-slate-800"
                        >
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#059669]" />
                          <span>{exame}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#0D9488]">
                      <Pill className="h-4 w-4 shrink-0" />
                      <span>Prescrição aprovada (sincronizado)</span>
                    </div>
                    <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-[#0D9488]">
                      {prescricaoAprovada.length}
                    </span>
                  </div>
                  {prescricaoAprovada.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      Nenhum medicamento marcado como aceito.
                    </p>
                  ) : (
                    <ul className="mt-2.5 space-y-1.5">
                      {prescricaoAprovada.map((med, idx) => (
                        <li
                          key={`med-sync-${idx}`}
                          className="flex items-start gap-2 text-xs font-medium text-slate-800"
                        >
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#059669]" />
                          <span>{med}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Trava de validação caso haja pergunta marcada como realizada sem resposta */}
              {possuiPendenciaResposta ? (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#DC2626] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                    <div>
                      <p className="font-semibold">
                        Aprovação bloqueada: resposta obrigatória pendente no
                        Copiloto de Lacunas
                      </p>
                      <p className="mt-0.5 text-xs text-red-900">
                        Há {totalLacunasSemResposta}{" "}
                        {totalLacunasSemResposta === 1
                          ? "pergunta marcada como realizada sem resposta registrada"
                          : "perguntas marcadas como realizadas sem resposta registrada"}
                        . Registre a resposta do paciente ou desmarque a
                        pergunta para finalizar a consulta.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={irParaCopilotoLacunas}
                    className="inline-flex min-h-[48px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[#FECACA] bg-white px-4 text-xs font-bold text-[#DC2626] transition-colors hover:bg-red-50"
                  >
                    Ver perguntas pendentes
                  </button>
                </div>
              ) : null}

              {/* Erro de API/rede sem perder edições */}
              {erroAprovacao ? (
                <div
                  role="alert"
                  className="flex items-start justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#DC2626]"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                    <div>
                      <p className="font-semibold">
                        Erro ao salvar aprovação médica
                      </p>
                      <p className="mt-0.5 text-xs text-red-800">
                        {erroAprovacao}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setErroAprovacao(null)}
                    aria-label="Fechar alerta de erro"
                    className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-red-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : null}
            </div>
            ) : null}
          </section>
        </div>

        {/* COLUNA LATERAL (4 colunas no desktop) */}
        <aside className="space-y-6 lg:col-span-4">
          <div className="space-y-6 lg:sticky lg:top-24">
            {/* D-DESKTOP) BLOCO 3 — COPILOTO DE LACUNAS CLÍNICAS INTERATIVO (somente >= lg) */}
            <div className="hidden lg:block">
              <CopilotoLacunasCard
                idPrefix="desktop"
                perguntas={consulta.perguntas_sugeridas}
                estadosPorPergunta={estadosLacunas}
                onToggleRealizada={handleTogglePerguntaRealizada}
                onChangeResposta={handleChangeRespostaLacuna}
                onReavaliar={() => void handleReavaliarLacunas()}
                reavaliando={reavaliandoLacunas}
                desabilitado={salvandoAprovacao}
                erroReavaliacao={erroReavaliacao}
                onFecharErro={() => setErroReavaliacao(null)}
                mensagemConfirmacao={mensagemReavaliacao}
                onFecharConfirmacao={() => setMensagemReavaliacao(null)}
                aberto={secoesAbertas.lacunas}
                onAlternar={() => alternarSecao("lacunas")}
              />
            </div>

            {/* Resumo rápido da Revisão (Human-in-the-Loop) */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <h3 className="text-sm font-bold text-[#0B3B60]">
                Resumo da decisão médica
              </h3>
              <dl className="mt-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-600">Sugestões aceitas</dt>
                  <dd className="font-bold text-[#059669]">
                    {totalSugestoesAceitas} / {sugestoesAprovadas.length}
                  </dd>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-600">Exames no documento</dt>
                  <dd className="font-bold text-[#0284C7]">
                    {examesSolicitados.length}
                  </dd>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-600">Prescrições no documento</dt>
                  <dd className="font-bold text-[#0D9488]">
                    {prescricaoAprovada.length}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">Bloqueios do Agente 4</dt>
                  <dd
                    className={`font-bold ${
                      consulta.sugestoes_bloqueadas.length > 0
                        ? "text-[#DC2626]"
                        : "text-[#059669]"
                    }`}
                  >
                    {consulta.sugestoes_bloqueadas.length}
                  </dd>
                </div>
              </dl>

              <a
                href="#secao-aprovacao-final"
                onClick={() =>
                  setSecoesAbertas((prev) => ({
                    ...prev,
                    documentoFinal: true,
                  }))
                }
                className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-xs font-bold text-[#0B3B60] transition-colors hover:bg-slate-200"
              >
                Ir para aprovação final
              </a>
            </section>
          </div>
        </aside>
      </div>
    </div>

    {/* Barra de ações fixa no rodapé da viewport (oculta na impressão PDF) */}
    <div
      role="region"
      aria-label="Ações finais da consulta"
      className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 shadow-[0_-4px_20px_rgba(15,23,42,0.06)] backdrop-blur-md"
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-2.5 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs">
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-bold ${
              consulta.status === "APROVADA"
                ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]"
                : "border-[#FDE68A] bg-[#FFFBEB] text-[#D97706]"
            }`}
          >
            {consulta.status === "APROVADA" ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Clock className="h-3.5 w-3.5 shrink-0" />
            )}
            {consulta.status === "APROVADA"
              ? "Consulta Aprovada"
              : "Aguardando Revisão"}
          </span>

          {possuiPendenciaResposta ? (
            <button
              type="button"
              onClick={irParaCopilotoLacunas}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1 text-left font-semibold text-amber-900 transition-colors hover:bg-amber-100/80"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
              <span>
                {totalLacunasSemResposta}{" "}
                {totalLacunasSemResposta === 1
                  ? "pergunta marcada sem resposta obrigatória"
                  : "perguntas marcadas sem resposta obrigatória"}
              </span>
            </button>
          ) : (
            <span className="hidden text-slate-600 sm:inline">
              {consulta.status === "APROVADA"
                ? "Documento aprovado e pronto para PDF ou atualização."
                : ""}
            </span>
          )}
        </div>

        <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end lg:w-auto">
          <button
            type="button"
            onClick={handleGerarPdf}
            disabled={ocupado}
            className="inline-flex min-h-[48px] w-full max-w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-center text-sm font-semibold whitespace-normal text-[#0B3B60] transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            <Printer className="h-4 w-4 shrink-0 text-[#0D9488]" />
            <span>Gerar / Imprimir PDF</span>
          </button>

          <button
            type="button"
            onClick={() => void handleAprovarConsulta()}
            disabled={ocupado || possuiPendenciaResposta}
            className="inline-flex min-h-[48px] w-full max-w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 py-2 text-center text-sm font-bold whitespace-normal text-white shadow-sm transition-colors hover:bg-[#082C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:bg-slate-400 sm:w-auto"
          >
            {salvandoAprovacao ? (
              <>
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span>Salvando aprovação...</span>
              </>
            ) : (
              <>
                <Send className="h-4 w-4 shrink-0" />
                <span>
                  {consulta.status === "APROVADA"
                    ? "Atualizar Aprovação"
                    : "Aprovar e Finalizar Consulta"}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>

    {/* Ficha A4 padronizada para geração/impressão em PDF pelo médico */}
    <div className="print-only">
      <FichaAnamneseDocumento
        pacienteNome={consulta.paciente_nome}
        pacienteCpf={consulta.paciente_cpf}
        pacienteWhatsapp={consulta.paciente_whatsapp}
        criadoEm={consulta.criado_em}
        expiraEm={consulta.expira_em}
        status={consulta.status}
        consultaUuid={consulta.uuid}
        anamnese={anamnese}
        documentoPaciente={{
          resumo_clinico: resumoClinico,
          orientacoes_paciente: orientacoesPaciente,
          exames_solicitados: examesSolicitados,
          prescricao_aprovada: prescricaoAprovada,
        }}
      />
    </div>
    </>
  );
}
