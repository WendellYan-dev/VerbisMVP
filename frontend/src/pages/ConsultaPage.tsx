import {
  Activity,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileAudio,
  HeartPulse,
  HelpCircle,
  Info,
  Mic,
  Pause,
  Play,
  PlusCircle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Thermometer,
  Trash2,
  Upload,
  UserCheck,
  X,
} from "lucide-react";
import {
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate, useParams } from "react-router-dom";
import { HeaderVerbis } from "../components/HeaderVerbis";
import { PainelArquiteturaVerbis } from "../components/PainelArquiteturaVerbis";
import { PipelineProgressoModal } from "../components/PipelineProgressoModal";
import {
  ApiError,
  listarSimulacoes,
  obterConsulta,
  processarAudio,
  processarSimulacao,
} from "../services/api";
import type {
  ConsultaProcessadaResponse,
  SimulacaoResumo,
} from "../types/consulta";

type AbaCaptura = "microfone" | "upload";
type EstadoGravacao = "ocioso" | "gravando" | "pausado";

const EXTENSOES_AUDIO_ACEITAS = [".mp3", ".wav", ".ogg", ".m4a", ".webm"];
const BARRAS_ONDA = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

function extrairDigitos(valor: string): string {
  return valor.replace(/\D/g, "").slice(0, 11);
}

function formatarWhatsapp(valor: string): string {
  const digitos = extrairDigitos(valor);
  if (digitos.length === 0) return "";
  if (digitos.length <= 2) return `(${digitos}`;
  if (digitos.length <= 6) return `(${digitos.slice(0, 2)}) ${digitos.slice(2)}`;
  if (digitos.length <= 10) {
    return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 6)}-${digitos.slice(6)}`;
  }
  return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 7)}-${digitos.slice(7, 11)}`;
}

function formatarCronometro(segundosTotais: number): string {
  const minutos = Math.floor(segundosTotais / 60);
  const segundos = segundosTotais % 60;
  return `${String(minutos).padStart(2, "0")}:${String(segundos).padStart(2, "0")}`;
}

function formatarTamanhoMB(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function selecionarMimeTypeSuportado(): { mimeType: string; extensao: string } {
  if (typeof MediaRecorder === "undefined") {
    return { mimeType: "", extensao: "webm" };
  }
  const candidatos: Array<{ mimeType: string; extensao: string }> = [
    { mimeType: "audio/webm;codecs=opus", extensao: "webm" },
    { mimeType: "audio/webm", extensao: "webm" },
    { mimeType: "audio/mp4", extensao: "m4a" },
  ];
  for (const item of candidatos) {
    if (MediaRecorder.isTypeSupported(item.mimeType)) {
      return item;
    }
  }
  return { mimeType: "", extensao: "webm" };
}

function obterIconeSimulacao(casoId: string) {
  if (casoId.includes("dor_toracica")) return HeartPulse;
  if (casoId.includes("hipertensao")) return Activity;
  if (casoId.includes("dengue")) return Thermometer;
  return Sparkles;
}

export function ConsultaPage() {
  const navigate = useNavigate();
  const { uuid: uuidRota } = useParams<{ uuid?: string }>();

  // Passo 1 — Identificação & Consentimento LGPD
  const [pacienteNome, setPacienteNome] = useState("");
  const [pacienteWhatsapp, setPacienteWhatsapp] = useState("");
  const [consentimentoLgpd, setConsentimentoLgpd] = useState(false);

  // Passo 2 — Captura de Áudio Real
  const [abaCaptura, setAbaCaptura] = useState<AbaCaptura>("microfone");
  const [estadoGravacao, setEstadoGravacao] =
    useState<EstadoGravacao>("ocioso");
  const [segundosGravacao, setSegundosGravacao] = useState(0);
  const [erroMicrofone, setErroMicrofone] = useState<string | null>(null);
  const [arquivoUpload, setArquivoUpload] = useState<File | null>(null);
  const [arrastandoArquivo, setArrastandoArquivo] = useState(false);

  // Passo 3 — Simulações
  const [simulacoes, setSimulacoes] = useState<SimulacaoResumo[]>([]);
  const [carregandoSimulacoes, setCarregandoSimulacoes] = useState(true);
  const [erroSimulacoes, setErroSimulacoes] = useState<string | null>(null);

  // Processamento & Consulta Carregada (Transição Etapa 1 -> Etapa 2)
  const [processando, setProcessando] = useState(false);
  const [modoProcessamento, setModoProcessamento] = useState<
    "audio" | "simulacao"
  >("audio");
  const [carregandoConsultaUrl, setCarregandoConsultaUrl] = useState(false);
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [consultaAtual, setConsultaAtual] =
    useState<ConsultaProcessadaResponse | null>(null);

  // Refs do MediaRecorder e timers
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const descartandoRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const inputArquivoRef = useRef<HTMLInputElement | null>(null);
  const formatoGravacaoRef = useRef<{ mimeType: string; extensao: string }>({
    mimeType: "",
    extensao: "webm",
  });

  const whatsappLimpo = useMemo(
    () => extrairDigitos(pacienteWhatsapp),
    [pacienteWhatsapp]
  );

  const podeIniciarAtendimento = useMemo(
    () =>
      consentimentoLgpd &&
      pacienteNome.trim().length >= 2 &&
      whatsappLimpo.length >= 10 &&
      whatsappLimpo.length <= 11,
    [consentimentoLgpd, pacienteNome, whatsappLimpo]
  );

  const pendenciasEntrada = useMemo(() => {
    const faltando: string[] = [];
    if (pacienteNome.trim().length < 2) {
      faltando.push("nome completo do paciente");
    }
    if (whatsappLimpo.length < 10) {
      faltando.push("WhatsApp com DDD (10 ou 11 dígitos)");
    }
    if (!consentimentoLgpd) {
      faltando.push("autorização LGPD/CFM");
    }
    return faltando;
  }, [pacienteNome, whatsappLimpo, consentimentoLgpd]);

  const limparTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const liberarMicrofone = useCallback(() => {
    limparTimer();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, [limparTimer]);

  // Limpa recursos de áudio se o usuário sair da página
  useEffect(() => {
    return () => {
      descartandoRef.current = true;
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== "inactive"
      ) {
        mediaRecorderRef.current.stop();
      }
      liberarMicrofone();
    };
  }, [liberarMicrofone]);

  // Carrega casos de simulação do backend
  const buscarSimulacoes = useCallback(async () => {
    setCarregandoSimulacoes(true);
    setErroSimulacoes(null);
    try {
      const lista = await listarSimulacoes();
      setSimulacoes(lista);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : "Não foi possível carregar os casos de demonstração do servidor local.";
      setErroSimulacoes(msg);
    } finally {
      setCarregandoSimulacoes(false);
    }
  }, []);

  useEffect(() => {
    void buscarSimulacoes();
  }, [buscarSimulacoes]);

  // Carrega consulta existente caso a URL tenha /consulta/:uuid
  useEffect(() => {
    if (!uuidRota) {
      setConsultaAtual(null);
      return;
    }
    if (consultaAtual?.uuid === uuidRota) {
      return;
    }

    let cancelado = false;
    setCarregandoConsultaUrl(true);
    setErroGeral(null);

    obterConsulta(uuidRota)
      .then((dados) => {
        if (!cancelado) {
          setConsultaAtual(dados);
        }
      })
      .catch((err: unknown) => {
        if (!cancelado) {
          const msg =
            err instanceof ApiError
              ? err.detail
              : "Não foi possível carregar os dados desta consulta.";
          setErroGeral(msg);
          setConsultaAtual(null);
        }
      })
      .finally(() => {
        if (!cancelado) {
          setCarregandoConsultaUrl(false);
        }
      });

    return () => {
      cancelado = true;
    };
  }, [uuidRota, consultaAtual?.uuid]);

  const handleNovaConsulta = useCallback(() => {
    descartandoRef.current = true;
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    }
    liberarMicrofone();
    setEstadoGravacao("ocioso");
    setSegundosGravacao(0);
    setArquivoUpload(null);
    setErroGeral(null);
    setErroMicrofone(null);
    setConsultaAtual(null);
    navigate("/");
  }, [liberarMicrofone, navigate]);

  const enviarFormDataAudio = useCallback(
    async (arquivo: File) => {
      setErroGeral(null);
      setModoProcessamento("audio");
      setProcessando(true);
      try {
        const formData = new FormData();
        formData.append("paciente_nome", pacienteNome.trim());
        formData.append("paciente_whatsapp", whatsappLimpo);
        formData.append("consentimento_lgpd", String(consentimentoLgpd));
        formData.append("audio", arquivo, arquivo.name);

        const dados = await processarAudio(formData);
        setConsultaAtual(dados);
        navigate(`/consulta/${dados.uuid}`);
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.detail
            : "Falha ao processar o áudio da consulta. Confirme se o backend local está ativo.";
        setErroGeral(msg);
      } finally {
        setProcessando(false);
      }
    },
    [consentimentoLgpd, navigate, pacienteNome, whatsappLimpo]
  );

  // Controles de Gravação ao Vivo (MediaRecorder)
  const iniciarGravacao = async () => {
    if (!podeIniciarAtendimento || processando) return;
    setErroMicrofone(null);
    setErroGeral(null);

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setErroMicrofone(
        "Seu navegador não disponibilizou acesso ao microfone neste contexto. Utilize a aba 'Enviar arquivo de áudio' para continuar."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const formato = selecionarMimeTypeSuportado();
      formatoGravacaoRef.current = formato;

      const recorder = formato.mimeType
        ? new MediaRecorder(stream, { mimeType: formato.mimeType })
        : new MediaRecorder(stream);

      streamRef.current = stream;
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];
      descartandoRef.current = false;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const foiDescartado = descartandoRef.current;
        const tipoFinal =
          formatoGravacaoRef.current.mimeType || "audio/webm";
        const extensao = formatoGravacaoRef.current.extensao || "webm";
        const blob = new Blob(chunksRef.current, { type: tipoFinal });

        chunksRef.current = [];
        liberarMicrofone();
        setEstadoGravacao("ocioso");
        setSegundosGravacao(0);

        if (foiDescartado) {
          return;
        }

        if (blob.size === 0) {
          setErroMicrofone(
            "Nenhum áudio foi captado. Verifique o microfone selecionado ou utilize o envio de arquivo."
          );
          return;
        }

        const arquivoGravado = new File(
          [blob],
          `consulta-${Date.now()}.${extensao}`,
          { type: tipoFinal }
        );
        void enviarFormDataAudio(arquivoGravado);
      };

      recorder.start(1000);
      setSegundosGravacao(0);
      setEstadoGravacao("gravando");
      limparTimer();
      timerRef.current = window.setInterval(() => {
        setSegundosGravacao((anterior) => anterior + 1);
      }, 1000);
    } catch (err) {
      liberarMicrofone();
      const nomeErro = err instanceof DOMException ? err.name : "";
      if (nomeErro === "NotAllowedError" || nomeErro === "PermissionDeniedError") {
        setErroMicrofone(
          "Permissão de microfone recusada no navegador. Autorize o microfone na barra de endereço ou use a aba 'Enviar arquivo de áudio'."
        );
      } else if (
        nomeErro === "NotFoundError" ||
        nomeErro === "DevicesNotFoundError"
      ) {
        setErroMicrofone(
          "Nenhum microfone conectado foi detectado neste dispositivo. Utilize a aba 'Enviar arquivo de áudio' para prosseguir."
        );
      } else {
        setErroMicrofone(
          "Não foi possível iniciar a gravação de áudio. Tente novamente ou envie um arquivo gravado na aba de Upload."
        );
      }
    }
  };

  const pausarGravacao = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "recording") return;
    recorder.pause();
    limparTimer();
    setEstadoGravacao("pausado");
  };

  const retomarGravacao = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "paused") return;
    recorder.resume();
    setEstadoGravacao("gravando");
    limparTimer();
    timerRef.current = window.setInterval(() => {
      setSegundosGravacao((anterior) => anterior + 1);
    }, 1000);
  };

  const descartarGravacao = () => {
    descartandoRef.current = true;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    } else {
      liberarMicrofone();
      setEstadoGravacao("ocioso");
      setSegundosGravacao(0);
    }
  };

  const encerrarEProcessarGravacao = () => {
    descartandoRef.current = false;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      limparTimer();
      recorder.stop();
    }
  };

  // Upload de arquivo de áudio
  const validarESelecionarArquivo = (arquivo: File | undefined | null) => {
    if (!arquivo) return;
    const nomeMinusculo = arquivo.name.toLowerCase();
    const extensaoValida = EXTENSOES_AUDIO_ACEITAS.some((ext) =>
      nomeMinusculo.endsWith(ext)
    );
    if (!extensaoValida && !arquivo.type.startsWith("audio/")) {
      setErroGeral(
        "Formato de arquivo não suportado. Selecione um áudio .mp3, .wav, .ogg, .m4a ou .webm."
      );
      return;
    }
    setErroGeral(null);
    setArquivoUpload(arquivo);
  };

  const handleInputArquivo = (event: ChangeEvent<HTMLInputElement>) => {
    validarESelecionarArquivo(event.target.files?.[0]);
    event.target.value = "";
  };

  const handleDropArquivo = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setArrastandoArquivo(false);
    if (!podeIniciarAtendimento) return;
    validarESelecionarArquivo(event.dataTransfer.files?.[0]);
  };

  const handleProcessarUpload = () => {
    if (!podeIniciarAtendimento || !arquivoUpload || processando) return;
    void enviarFormDataAudio(arquivoUpload);
  };

  // Demonstração em 1 clique
  const preencherDadosExemplo = (nomeSugerido?: string) => {
    const nome =
      nomeSugerido ||
      simulacoes[0]?.paciente_exemplo ||
      "Carlos Eduardo Mendes";
    setPacienteNome(nome);
    setPacienteWhatsapp("(11) 98765-4321");
    setErroGeral(null);
  };

  const handleExecutarSimulacao = async (caso: SimulacaoResumo) => {
    if (!podeIniciarAtendimento || processando) return;
    setErroGeral(null);
    setModoProcessamento("simulacao");
    setProcessando(true);
    try {
      const dados = await processarSimulacao({
        paciente_nome: pacienteNome.trim(),
        paciente_whatsapp: whatsappLimpo,
        consentimento_lgpd: true,
        caso_id: caso.id,
      });
      setConsultaAtual(dados);
      navigate(`/consulta/${dados.uuid}`);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : "Falha ao executar o caso de simulação. Confirme se o backend está ativo.";
      setErroGeral(msg);
    } finally {
      setProcessando(false);
    }
  };

  const extensaoArquivoUpload = useMemo(() => {
    if (!arquivoUpload) return "";
    const partes = arquivoUpload.name.split(".");
    return partes.length > 1 ? partes[partes.length - 1].toUpperCase() : "ÁUDIO";
  }, [arquivoUpload]);

  const totalPendentesDecisao = useMemo(() => {
    if (!consultaAtual) return 0;
    return consultaAtual.sugestoes_aprovadas.filter((s) => !s.aceito).length;
  }, [consultaAtual]);

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#F8FAFC] text-slate-900">
      <HeaderVerbis
        onNovaConsulta={handleNovaConsulta}
        consultaAtivaUuid={consultaAtual?.uuid}
      />

      <PipelineProgressoModal visivel={processando} modo={modoProcessamento} />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {/* Cabeçalho contextual da página */}
        <div className="mb-6 flex flex-col gap-3 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#0B3B60] sm:text-3xl">
              {consultaAtual
                ? "Consulta processada para revisão médica"
                : "Novo atendimento clínico"}
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-slate-600 sm:text-base">
              {consultaAtual
                ? "O pipeline de 4 agentes finalizou a extração e auditoria. Revise as sugestões antes de liberar o documento ao paciente."
                : "Identifique o paciente, registre o consentimento LGPD e capture o áudio da consulta para estruturar a anamnese com auditoria baseada em evidências."}
            </p>
          </div>
          {consultaAtual ? (
            <button
              type="button"
              onClick={handleNovaConsulta}
              className="inline-flex min-h-[48px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#082C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60]"
            >
              <PlusCircle className="h-4 w-4" />
              Nova consulta
            </button>
          ) : null}
        </div>

        {/* Erro global amigável */}
        {erroGeral ? (
          <div
            role="alert"
            className="mb-6 flex items-start justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#DC2626]"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
              <p className="font-medium">{erroGeral}</p>
            </div>
            <button
              type="button"
              onClick={() => setErroGeral(null)}
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-red-100"
              aria-label="Fechar aviso de erro"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* COLUNA PRINCIPAL (8 colunas no desktop) */}
          <div className="space-y-6 lg:col-span-8">
            {carregandoConsultaUrl ? (
              <section
                className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6"
                aria-busy="true"
              >
                <div className="h-6 w-56 animate-pulse rounded bg-slate-200" />
                <div className="h-20 w-full animate-pulse rounded-xl bg-slate-100" />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
                  <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
                  <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
                </div>
              </section>
            ) : consultaAtual ? (
              /* CARD DE TRANSIÇÃO DA ETAPA 1 CONCLUÍDA (Etapa 2 completa entra na Task 08) */
              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                          consultaAtual.status === "APROVADA"
                            ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]"
                            : "border-[#FDE68A] bg-[#FFFBEB] text-[#D97706]"
                        }`}
                      >
                        {consultaAtual.status === "APROVADA" ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <Clock className="h-3.5 w-3.5" />
                        )}
                        {consultaAtual.status === "APROVADA"
                          ? "Aprovada pelo médico"
                          : "Aguardando revisão médica"}
                      </span>
                      <span className="text-xs text-slate-400">
                        ID {consultaAtual.uuid.slice(0, 8)}
                      </span>
                    </div>
                    <h2 className="mt-3 text-xl font-bold text-[#0B3B60]">
                      {consultaAtual.paciente_nome}
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      <span className="font-medium text-slate-800">
                        Queixa principal:
                      </span>{" "}
                      {consultaAtual.anamnese.queixa_principal}
                    </p>
                  </div>
                </div>

                {/* Resumo numérico dos 4 Agentes */}
                <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#D97706]">
                      <HelpCircle className="h-4 w-4 shrink-0" />
                      <span>Agente 2 — Lacunas</span>
                    </div>
                    <p className="mt-2 text-2xl font-extrabold text-amber-950">
                      {consultaAtual.perguntas_sugeridas.length}
                    </p>
                    <p className="mt-0.5 text-xs text-amber-900/80">
                      perguntas sugeridas ao médico
                    </p>
                  </div>

                  <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#0D9488]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>Agente 3 — Evidências</span>
                    </div>
                    <p className="mt-2 text-2xl font-extrabold text-teal-950">
                      {consultaAtual.sugestoes_aprovadas.length}
                    </p>
                    <p className="mt-0.5 text-xs text-teal-900/80">
                      {totalPendentesDecisao > 0
                        ? `${totalPendentesDecisao} pendente(s) de decisão médica`
                        : "condutas auditadas com fonte"}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#DC2626]">
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                      <span>Agente 4 — Bloqueios</span>
                    </div>
                    <p className="mt-2 text-2xl font-extrabold text-red-950">
                      {consultaAtual.sugestoes_bloqueadas.length}
                    </p>
                    <p className="mt-0.5 text-xs text-red-900/80">
                      itens retidos pelo guardrail
                    </p>
                  </div>
                </div>

                {/* Aviso de transição Etapa 1 -> Etapa 2 */}
                <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                  <p className="font-semibold text-[#0B3B60]">
                    Etapa 1 concluída — dados persistidos com segurança
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Transcrição diarizada ({consultaAtual.transcricao.segmentos.length}{" "}
                    falas), anamnese estruturada e auditoria do Agente 4 já
                    estão salvas nesta consulta. A tela completa de revisão
                    médica interativa (Etapa 2) será acoplada na próxima etapa
                    (Task 08).
                  </p>
                </div>

                <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={handleNovaConsulta}
                    className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#082C49]"
                  >
                    <PlusCircle className="h-4 w-4" />
                    Iniciar nova consulta
                  </button>
                </div>
              </section>
            ) : (
              /* ETAPA 1 — ENTRADA DA CONSULTA */
              <>
                {/* PASSO 1: IDENTIFICAÇÃO + CONSENTIMENTO LGPD */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                    <div className="flex items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0B3B60] text-sm font-bold text-white">
                        1
                      </span>
                      <div>
                        <h2 className="text-base font-bold text-[#0B3B60] sm:text-lg">
                          Identificação do paciente e consentimento
                        </h2>
                        <p className="text-xs text-slate-500">
                          Preenchimento obrigatório antes de gravar ou enviar áudio
                        </p>
                      </div>
                    </div>
                    {podeIniciarAtendimento ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1 text-xs font-semibold text-[#059669]">
                        <UserCheck className="h-3.5 w-3.5" />
                        Pronto para captura
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <label
                        htmlFor="paciente-nome"
                        className="mb-1.5 block text-sm font-medium text-slate-700"
                      >
                        Nome completo do paciente{" "}
                        <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        id="paciente-nome"
                        type="text"
                        value={pacienteNome}
                        onChange={(e) => setPacienteNome(e.target.value)}
                        placeholder="Ex.: Carlos Eduardo Mendes"
                        autoComplete="name"
                        disabled={estadoGravacao !== "ocioso" || processando}
                        className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 focus:outline-none disabled:bg-slate-100"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="paciente-whatsapp"
                        className="mb-1.5 block text-sm font-medium text-slate-700"
                      >
                        WhatsApp do paciente{" "}
                        <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        id="paciente-whatsapp"
                        type="tel"
                        inputMode="numeric"
                        value={pacienteWhatsapp}
                        onChange={(e) =>
                          setPacienteWhatsapp(formatarWhatsapp(e.target.value))
                        }
                        placeholder="(11) 98765-4321"
                        autoComplete="tel"
                        disabled={estadoGravacao !== "ocioso" || processando}
                        className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 focus:outline-none disabled:bg-slate-100"
                      />
                      {pacienteWhatsapp.length > 0 &&
                      whatsappLimpo.length < 10 ? (
                        <p className="mt-1 text-xs text-[#D97706]">
                          Informe DDD + número completo (10 ou 11 dígitos).
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {/* Card de Consentimento LGPD & CFM nº 2.454/2026 */}
                  <div className="mt-5">
                    <label
                      htmlFor="consentimento-lgpd"
                      className={`flex min-h-[48px] cursor-pointer items-start gap-3.5 rounded-xl border p-4 transition-colors ${
                        consentimentoLgpd
                          ? "border-[#A7F3D0] bg-[#ECFDF5]"
                          : "border-slate-200 bg-slate-50/80 hover:border-slate-300"
                      }`}
                    >
                      <input
                        id="consentimento-lgpd"
                        type="checkbox"
                        checked={consentimentoLgpd}
                        onChange={(e) => setConsentimentoLgpd(e.target.checked)}
                        disabled={estadoGravacao !== "ocioso" || processando}
                        className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 accent-[#059669] focus:ring-2 focus:ring-[#059669]/30"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-sm font-semibold ${
                              consentimentoLgpd
                                ? "text-emerald-950"
                                : "text-slate-900"
                            }`}
                          >
                            Consentimento LGPD &amp; Resolução CFM nº 2.454/2026
                          </span>
                          {consentimentoLgpd ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#059669] px-2 py-0.5 text-[11px] font-semibold text-white">
                              <ShieldCheck className="h-3 w-3" />
                              Autorizado
                            </span>
                          ) : null}
                        </div>
                        <p
                          className={`mt-1 text-xs leading-relaxed sm:text-sm ${
                            consentimentoLgpd
                              ? "text-emerald-900"
                              : "text-slate-600"
                          }`}
                        >
                          Declaro que o paciente foi informado e autorizou a
                          gravação e análise desta consulta pelo assistente
                          clínico Verbis, exclusivamente como apoio à decisão
                          médica, sem armazenamento permanente de áudio e com
                          link temporário de 7 dias.
                        </p>
                      </div>
                    </label>
                  </div>

                  {/* Alerta orientativo discreto enquanto guardrail estiver travado */}
                  {!podeIniciarAtendimento ? (
                    <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-amber-900">
                      <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                      <span>
                        Para liberar a captura de áudio e as simulações,
                        preencha: <strong>{pendenciasEntrada.join(", ")}</strong>.
                      </span>
                    </div>
                  ) : null}
                </section>

                {/* PASSO 2: CAPTURA DE ÁUDIO REAL (ABAS INTERATIVAS) */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
                  <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0D9488] text-sm font-bold text-white">
                      2
                    </span>
                    <div>
                      <h2 className="text-base font-bold text-[#0B3B60] sm:text-lg">
                        Captura de áudio da consulta
                      </h2>
                      <p className="text-xs text-slate-500">
                        Grave o atendimento ao vivo pelo microfone ou envie um
                        arquivo gravado
                      </p>
                    </div>
                  </div>

                  {/* Abas acessíveis */}
                  <div
                    role="tablist"
                    aria-label="Modo de entrada de áudio"
                    className="mt-5 grid grid-cols-1 gap-2 rounded-xl bg-slate-100 p-1.5 sm:grid-cols-2"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={abaCaptura === "microfone"}
                      onClick={() => setAbaCaptura("microfone")}
                      disabled={estadoGravacao !== "ocioso"}
                      className={`inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] ${
                        abaCaptura === "microfone"
                          ? "bg-white text-[#0B3B60] shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Mic className="h-4 w-4 shrink-0 text-[#0D9488]" />
                      Gravar consulta ao vivo
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={abaCaptura === "upload"}
                      onClick={() => setAbaCaptura("upload")}
                      disabled={estadoGravacao !== "ocioso"}
                      className={`inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] ${
                        abaCaptura === "upload"
                          ? "bg-white text-[#0B3B60] shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Upload className="h-4 w-4 shrink-0 text-[#0284C7]" />
                      Enviar arquivo de áudio
                    </button>
                  </div>

                  {/* Conteúdo da Aba Microfone */}
                  {abaCaptura === "microfone" ? (
                    <div className="mt-5">
                      {erroMicrofone ? (
                        <div
                          role="alert"
                          className="mb-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#DC2626]"
                        >
                          <div className="flex items-start gap-2.5">
                            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                            <div>
                              <p className="font-medium">{erroMicrofone}</p>
                              <button
                                type="button"
                                onClick={() => {
                                  setErroMicrofone(null);
                                  setAbaCaptura("upload");
                                }}
                                className="mt-3 inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-lg border border-[#FECACA] bg-white px-4 text-xs font-semibold text-[#DC2626] hover:bg-red-50"
                              >
                                <Upload className="h-4 w-4" />
                                Ir para envio de arquivo de áudio
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {estadoGravacao === "ocioso" ? (
                        <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-gradient-to-b from-slate-50/80 to-white px-5 py-8 text-center">
                          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#0B3B60]/10 text-[#0B3B60]">
                            <Mic className="h-8 w-8" />
                          </div>
                          <h3 className="mt-4 text-base font-bold text-[#0B3B60]">
                            Captação clínica por microfone
                          </h3>
                          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-600 sm:text-sm">
                            O áudio é transcrito via Whisper e diarizado entre
                            Médico e Paciente assim que você encerrar a
                            gravação.
                          </p>
                          <button
                            type="button"
                            onClick={() => void iniciarGravacao()}
                            disabled={!podeIniciarAtendimento || processando}
                            className="mt-6 inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl bg-[#0B3B60] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#082C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 sm:w-auto"
                          >
                            <Mic className="h-4 w-4" />
                            Iniciar gravação da consulta
                          </button>
                        </div>
                      ) : (
                        <div
                          className={`rounded-2xl border p-5 sm:p-6 ${
                            estadoGravacao === "gravando"
                              ? "border-[#FECACA] bg-[#FEF2F2]/60"
                              : "border-[#FDE68A] bg-[#FFFBEB]/70"
                          }`}
                        >
                          <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
                            <div className="flex items-center gap-3">
                              <span
                                className={`relative flex h-3.5 w-3.5 shrink-0 ${
                                  estadoGravacao === "gravando"
                                    ? "text-[#DC2626]"
                                    : "text-[#D97706]"
                                }`}
                              >
                                {estadoGravacao === "gravando" ? (
                                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#DC2626] opacity-75" />
                                ) : null}
                                <span
                                  className={`relative inline-flex h-3.5 w-3.5 rounded-full ${
                                    estadoGravacao === "gravando"
                                      ? "bg-[#DC2626]"
                                      : "bg-[#D97706]"
                                  }`}
                                />
                              </span>
                              <div>
                                <p
                                  className={`text-sm font-bold ${
                                    estadoGravacao === "gravando"
                                      ? "text-[#DC2626]"
                                      : "text-amber-900"
                                  }`}
                                >
                                  {estadoGravacao === "gravando"
                                    ? "Gravando consulta ao vivo"
                                    : "Gravação pausada"}
                                </p>
                                <p className="text-xs text-slate-600">
                                  Paciente: {pacienteNome.trim()}
                                </p>
                              </div>
                            </div>

                            <div className="font-mono text-2xl font-bold tracking-wider text-slate-900 tabular-nums">
                              {formatarCronometro(segundosGravacao)}
                            </div>
                          </div>

                          {/* Visualizador de ondas sonoras */}
                          <div
                            aria-hidden="true"
                            className="my-5 flex h-12 items-center justify-center gap-1.5 rounded-xl bg-white/80 px-4"
                          >
                            {BARRAS_ONDA.map((idx) => (
                              <span
                                key={idx}
                                style={{
                                  animationDelay: `${idx * 0.09}s`,
                                  animationPlayState:
                                    estadoGravacao === "gravando"
                                      ? "running"
                                      : "paused",
                                }}
                                className={`verbis-wave-bar h-8 w-1.5 rounded-full ${
                                  estadoGravacao === "gravando"
                                    ? "bg-gradient-to-t from-[#0B3B60] to-[#0D9488]"
                                    : "bg-amber-400"
                                }`}
                              />
                            ))}
                          </div>

                          {/* Botões de controle: empilhados no mobile, horizontais em sm+ */}
                          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex flex-col gap-2.5 sm:flex-row">
                              {estadoGravacao === "gravando" ? (
                                <button
                                  type="button"
                                  onClick={pausarGravacao}
                                  className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50"
                                >
                                  <Pause className="h-4 w-4 text-[#D97706]" />
                                  Pausar
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={retomarGravacao}
                                  className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-amber-300 bg-white px-4 text-sm font-semibold text-amber-900 transition-colors hover:bg-amber-50"
                                >
                                  <Play className="h-4 w-4 text-[#0D9488]" />
                                  Retomar
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={descartarGravacao}
                                className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#FECACA] bg-white px-4 text-sm font-semibold text-[#DC2626] transition-colors hover:bg-red-50"
                              >
                                <Trash2 className="h-4 w-4" />
                                Descartar
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={encerrarEProcessarGravacao}
                              className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#082C49]"
                            >
                              <Square className="h-4 w-4 fill-current" />
                              Encerrar e processar consulta
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    /* Conteúdo da Aba Upload de Áudio */
                    <div className="mt-5 space-y-4">
                      <input
                        ref={inputArquivoRef}
                        type="file"
                        accept=".mp3,.wav,.ogg,.m4a,.webm,audio/*"
                        onChange={handleInputArquivo}
                        className="sr-only"
                        disabled={!podeIniciarAtendimento || processando}
                      />

                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (podeIniciarAtendimento) setArrastandoArquivo(true);
                        }}
                        onDragLeave={() => setArrastandoArquivo(false)}
                        onDrop={handleDropArquivo}
                        onClick={() => {
                          if (podeIniciarAtendimento && !processando) {
                            inputArquivoRef.current?.click();
                          }
                        }}
                        role="button"
                        tabIndex={podeIniciarAtendimento ? 0 : -1}
                        onKeyDown={(e) => {
                          if (
                            (e.key === "Enter" || e.key === " ") &&
                            podeIniciarAtendimento &&
                            !processando
                          ) {
                            e.preventDefault();
                            inputArquivoRef.current?.click();
                          }
                        }}
                        aria-disabled={!podeIniciarAtendimento || processando}
                        className={`flex min-h-[156px] flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-7 text-center transition-colors ${
                          !podeIniciarAtendimento
                            ? "cursor-not-allowed border-slate-200 bg-slate-50 opacity-60"
                            : arrastandoArquivo
                              ? "cursor-pointer border-[#0284C7] bg-sky-50"
                              : "cursor-pointer border-slate-300 bg-slate-50/70 hover:border-[#0284C7] hover:bg-sky-50/40"
                        }`}
                      >
                        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#0284C7]/10 text-[#0284C7]">
                          <Upload className="h-6 w-6" />
                        </div>
                        <p className="mt-3 text-sm font-semibold text-[#0B3B60]">
                          Arraste o arquivo de áudio aqui ou toque para selecionar
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Formatos aceitos: MP3, WAV, OGG, M4A ou WEBM
                        </p>
                      </div>

                      {arquivoUpload ? (
                        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0B3B60] text-white">
                              <FileAudio className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-slate-900">
                                {arquivoUpload.name}
                              </p>
                              <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                                <span className="rounded bg-slate-200 px-1.5 py-0.5 font-semibold text-slate-700">
                                  {extensaoArquivoUpload}
                                </span>
                                <span>
                                  {formatarTamanhoMB(arquivoUpload.size)}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setArquivoUpload(null)}
                              className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <Trash2 className="h-4 w-4 text-[#DC2626]" />
                              Remover
                            </button>
                            <button
                              type="button"
                              onClick={handleProcessarUpload}
                              disabled={!podeIniciarAtendimento || processando}
                              className="inline-flex min-h-[48px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#082C49] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 sm:flex-none"
                            >
                              Processar arquivo de áudio
                              <ArrowRight className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )}
                </section>

                {/* PASSO 3: DEMONSTRAÇÃO CLÍNICA EM 1 CLIQUE */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
                  <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0284C7] text-sm font-bold text-white">
                        3
                      </span>
                      <div>
                        <h2 className="text-base font-bold text-[#0B3B60] sm:text-lg">
                          Demonstração clínica em 1 clique
                        </h2>
                        <p className="text-xs text-slate-500">
                          Executa o pipeline real dos 4 agentes, RAG e guardrail
                          com casos ambulatoriais simulados
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => preencherDadosExemplo()}
                      disabled={estadoGravacao !== "ocioso" || processando}
                      className="inline-flex min-h-[48px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#0284C7]/40 bg-sky-50 px-4 text-xs font-semibold text-[#0B3B60] transition-colors hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Sparkles className="h-4 w-4 text-[#0284C7]" />
                      Preencher dados exemplo
                    </button>
                  </div>

                  {carregandoSimulacoes ? (
                    <div
                      className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3"
                      aria-busy="true"
                    >
                      {[1, 2, 3].map((item) => (
                        <div
                          key={item}
                          className="h-48 animate-pulse rounded-xl border border-slate-200 bg-slate-100"
                        />
                      ))}
                    </div>
                  ) : erroSimulacoes ? (
                    <div className="mt-5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#DC2626]">
                      <div className="flex items-start gap-2.5">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <p className="font-medium">{erroSimulacoes}</p>
                          <button
                            type="button"
                            onClick={() => void buscarSimulacoes()}
                            className="mt-3 inline-flex min-h-[48px] cursor-pointer items-center rounded-lg border border-[#FECACA] bg-white px-4 text-xs font-semibold text-[#DC2626] hover:bg-red-50"
                          >
                            Recarregar casos
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : simulacoes.length === 0 ? (
                    <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600">
                      Nenhum caso de simulação encontrado no backend.
                    </div>
                  ) : (
                    <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
                      {simulacoes.map((caso) => {
                        const IconeCaso = obterIconeSimulacao(caso.id);
                        return (
                          <button
                            key={caso.id}
                            type="button"
                            onClick={() => void handleExecutarSimulacao(caso)}
                            disabled={
                              !podeIniciarAtendimento ||
                              processando ||
                              estadoGravacao !== "ocioso"
                            }
                            className="group flex min-h-[48px] flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-[#0B3B60]/50 hover:bg-slate-50/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:opacity-55"
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0B3B60]/10 text-[#0B3B60] transition-colors group-hover:bg-[#0B3B60] group-hover:text-white">
                                  <IconeCaso className="h-4 w-4" />
                                </div>
                                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
                                  {caso.paciente_exemplo}
                                </span>
                              </div>
                              <h3 className="mt-3 text-sm font-bold text-slate-900">
                                {caso.titulo}
                              </h3>
                              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                                {caso.descricao}
                              </p>
                            </div>

                            <div className="mt-4 flex items-center gap-1.5 text-xs font-semibold text-[#0284C7]">
                              <span>Executar caso clínico</span>
                              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>

          {/* COLUNA LATERAL (4 colunas no desktop) */}
          <div className="lg:col-span-4">
            <PainelArquiteturaVerbis />
          </div>
        </div>
      </main>
    </div>
  );
}
