import {
  AlertCircle,
  ArrowRight,
  Captions,
  FileAudio,
  Hand,
  Info,
  Mic,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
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
import {
  CapturadorLibrasPaciente,
  type CapturadorLibrasPacienteHandle,
} from "../components/CapturadorLibrasPaciente";
import {
  PainelLegendasAoVivo,
  ROTULO_STATUS_VLIBRAS,
} from "../components/PainelLegendasAoVivo";
import { PainelArquiteturaVerbis } from "../components/PainelArquiteturaVerbis";
import { PipelineProgressoModal } from "../components/PipelineProgressoModal";
import { RevisaoMedicaPanel } from "../components/RevisaoMedicaPanel";
import {
  type StatusVLibras,
  VLibrasController,
} from "../components/VLibrasController";
import {
  type FraseTranscritaAoVivo,
  navegadorSuportaLegendaInstantanea,
  useTranscricaoTempoReal,
} from "../hooks/useTranscricaoTempoReal";
import {
  ApiError,
  formatarCpf,
  normalizarCpf,
  obterConsulta,
  processarAudio,
} from "../services/api";
import type {
  ConsultaProcessadaResponse,
  TurnoLibrasPacienteAoVivo,
  TurnoLibrasPacienteSerializado,
} from "../types/consulta";

type AbaCaptura = "microfone" | "upload";
type EstadoGravacao = "ocioso" | "gravando" | "pausado";

// Áudio (e respostas em Libras) de um envio que falhou: permite reprocessar
// sem gravar a consulta de novo quando a IA está sobrecarregada.
interface EnvioAudioPendente {
  arquivo: File;
  transcricaoLibrasPaciente?: string;
}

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

export function ConsultaPage() {
  const navigate = useNavigate();
  const { uuid: uuidRota } = useParams<{ uuid?: string }>();

  // Passo 1 — Identificação & Consentimento LGPD
  const [pacienteNome, setPacienteNome] = useState("");
  const [pacienteCpf, setPacienteCpf] = useState("");
  const [pacienteWhatsapp, setPacienteWhatsapp] = useState("");
  const [consentimentoLgpd, setConsentimentoLgpd] = useState(false);
  const [acessibilidadeLibras, setAcessibilidadeLibras] = useState(false);

  // Acessibilidade em Libras: última frase enviada ao avatar VLibras
  const [ultimaFraseLibras, setUltimaFraseLibras] = useState<{
    texto: string;
    chave: string;
    fraseId: string;
  } | null>(null);
  const [statusVLibras, setStatusVLibras] = useState<StatusVLibras>("inativo");

  // Diálogo bidirecional: respostas do paciente em Libras (câmera -> texto)
  const [turnosLibrasPaciente, setTurnosLibrasPaciente] = useState<
    TurnoLibrasPacienteAoVivo[]
  >([]);
  const [sessaoDialogoLibras, setSessaoDialogoLibras] = useState(0);
  const sessaoDialogoLibrasRef = useRef(0);
  const turnosLibrasRef = useRef<TurnoLibrasPacienteAoVivo[]>([]);
  const contadorTurnosLibrasRef = useRef(0);
  const inicioGravacaoRef = useRef(0);
  const capturadorLibrasRef = useRef<CapturadorLibrasPacienteHandle | null>(null);

  // Passo 2 — Captura de Áudio Real
  const [abaCaptura, setAbaCaptura] = useState<AbaCaptura>("microfone");
  const [estadoGravacao, setEstadoGravacao] =
    useState<EstadoGravacao>("ocioso");
  const [segundosGravacao, setSegundosGravacao] = useState(0);
  const [erroMicrofone, setErroMicrofone] = useState<string | null>(null);
  const [arquivoUpload, setArquivoUpload] = useState<File | null>(null);
  const [arrastandoArquivo, setArrastandoArquivo] = useState(false);

  // Processamento & Consulta Carregada (Transição Etapa 1 -> Etapa 2)
  const [processando, setProcessando] = useState(false);
  const [modoProcessamento, setModoProcessamento] = useState<
    "audio" | "simulacao"
  >("audio");
  const [carregandoConsultaUrl, setCarregandoConsultaUrl] = useState(false);
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [envioPendente, setEnvioPendente] =
    useState<EnvioAudioPendente | null>(null);
  const [consultaAtual, setConsultaAtual] =
    useState<ConsultaProcessadaResponse | null>(null);

  // Refs do MediaRecorder, timers e controle de requisições/navegação
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const descartandoRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const inputArquivoRef = useRef<HTMLInputElement | null>(null);
  const consultaAbortRef = useRef<AbortController | null>(null);
  const consultaAtualUuidRef = useRef<string | null>(null);
  const navegandoParaNovaRef = useRef(false);
  const formatoGravacaoRef = useRef<{ mimeType: string; extensao: string }>({
    mimeType: "",
    extensao: "webm",
  });

  const etapa: 1 | 2 = consultaAtual || carregandoConsultaUrl ? 2 : 1;
  const suportaLegendaInstantanea = useMemo(
    () => navegadorSuportaLegendaInstantanea(),
    []
  );

  // Motor híbrido de legendas: roda SOMENTE com Libras ativo e gravação em curso
  const obterStreamGravacao = useCallback(() => streamRef.current, []);
  const handleFraseFinalizada = useCallback((frase: FraseTranscritaAoVivo) => {
    setUltimaFraseLibras({
      texto: frase.texto,
      chave: frase.id,
      fraseId: frase.id,
    });
  }, []);
  const {
    frasesTranscritasAoVivo,
    textoParcialAoVivo,
    modo: modoLegendaAoVivo,
    aviso: avisoLegendaAoVivo,
    parar: pararLegendasAoVivo,
    limpar: limparLegendasAoVivo,
  } = useTranscricaoTempoReal({
    ativo:
      acessibilidadeLibras && estadoGravacao === "gravando" && etapa === 1,
    obterStream: obterStreamGravacao,
    onFraseFinalizada: handleFraseFinalizada,
  });

  const sinalizarFraseNovamente = useCallback(
    (frase: FraseTranscritaAoVivo) => {
      setUltimaFraseLibras({
        texto: frase.texto,
        chave: `${frase.id}-${Date.now()}`,
        fraseId: frase.id,
      });
    },
    []
  );

  // Diálogo bidirecional ocupa a largura toda enquanto a gravação com Libras estiver ativa
  const dialogoLibrasVisivel =
    acessibilidadeLibras && estadoGravacao !== "ocioso" && etapa === 1;

  // Última fala do médico: contexto para interpretar a resposta em Libras
  const ultimaFalaMedico =
    frasesTranscritasAoVivo.length > 0
      ? frasesTranscritasAoVivo[frasesTranscritasAoVivo.length - 1].texto
      : null;

  const novaSessaoDialogoLibras = useCallback(() => {
    sessaoDialogoLibrasRef.current += 1;
    setSessaoDialogoLibras(sessaoDialogoLibrasRef.current);
    turnosLibrasRef.current = [];
    setTurnosLibrasPaciente([]);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  // Recriado a cada sessão: respostas atrasadas de uma consulta descartada são ignoradas
  const handleSinalTranscrito = useCallback(
    (texto: string, contextoMedico: string | null) => {
      if (sessaoDialogoLibrasRef.current !== sessaoDialogoLibras) return;
      const limpo = texto.replace(/\s+/g, " ").trim();
      if (!limpo) return;
      const agora = Date.now();
      const contexto = contextoMedico?.trim() || null;
      // Uma mesma sequência dividida em duas rajadas não vira resposta duplicada
      const anterior = turnosLibrasRef.current[turnosLibrasRef.current.length - 1];
      if (
        anterior &&
        anterior.textoOriginal.toLowerCase() === limpo.toLowerCase() &&
        anterior.contextoMedico === contexto &&
        agora - anterior.criadoEm < 8000
      ) {
        return;
      }
      contadorTurnosLibrasRef.current += 1;
      const turno: TurnoLibrasPacienteAoVivo = {
        id: `paciente-${agora}-${contadorTurnosLibrasRef.current}`,
        texto: limpo,
        textoOriginal: limpo,
        contextoMedico: contexto,
        criadoEm: agora,
        editado: false,
      };
      turnosLibrasRef.current = [...turnosLibrasRef.current, turno];
      setTurnosLibrasPaciente(turnosLibrasRef.current);
    },
    [sessaoDialogoLibras]
  );

  const handleEditarTurnoPaciente = useCallback((id: string, texto: string) => {
    turnosLibrasRef.current = turnosLibrasRef.current.map((turno) =>
      turno.id === id
        ? { ...turno, texto, editado: texto !== turno.textoOriginal }
        : turno
    );
    setTurnosLibrasPaciente(turnosLibrasRef.current);
  }, []);

  // Ao encerrar: serializa as respostas em Libras para o pipeline da anamnese
  const serializarTurnosLibras = useCallback((): string | undefined => {
    const turnos = turnosLibrasRef.current;
    if (turnos.length === 0) return undefined;
    const serializados: TurnoLibrasPacienteSerializado[] = turnos.map((turno) => ({
      texto: turno.texto,
      contexto_medico: turno.contextoMedico,
      registrado_em_ms: Math.max(0, turno.criadoEm - inicioGravacaoRef.current),
    }));
    return JSON.stringify(serializados);
  }, []);

  const whatsappLimpo = useMemo(
    () => extrairDigitos(pacienteWhatsapp),
    [pacienteWhatsapp]
  );

  const cpfLimpo = useMemo(() => normalizarCpf(pacienteCpf), [pacienteCpf]);

  const cpfIncompleto = cpfLimpo.length > 0 && cpfLimpo.length !== 11;

  const podeIniciarAtendimento = useMemo(
    () =>
      consentimentoLgpd &&
      pacienteNome.trim().length >= 2 &&
      whatsappLimpo.length >= 10 &&
      whatsappLimpo.length <= 11 &&
      !cpfIncompleto,
    [consentimentoLgpd, pacienteNome, whatsappLimpo, cpfIncompleto]
  );

  const pendenciasEntrada = useMemo(() => {
    const faltando: string[] = [];
    if (pacienteNome.trim().length < 2) {
      faltando.push("nome completo do paciente");
    }
    if (cpfIncompleto) {
      faltando.push("CPF completo (11 dígitos) ou deixe em branco");
    }
    if (whatsappLimpo.length < 10) {
      faltando.push("WhatsApp com DDD (10 ou 11 dígitos)");
    }
    if (!consentimentoLgpd) {
      faltando.push("autorização LGPD/CFM");
    }
    return faltando;
  }, [pacienteNome, cpfIncompleto, whatsappLimpo, consentimentoLgpd]);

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

  const resetarEstadoConsulta = useCallback(() => {
    consultaAbortRef.current?.abort();
    consultaAbortRef.current = null;
    consultaAtualUuidRef.current = null;

    pararLegendasAoVivo();
    limparLegendasAoVivo();
    novaSessaoDialogoLibras();

    descartandoRef.current = true;
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    }
    liberarMicrofone();

    setConsultaAtual(null);
    setPacienteNome("");
    setPacienteCpf("");
    setPacienteWhatsapp("");
    setConsentimentoLgpd(false);
    setAcessibilidadeLibras(false);
    setUltimaFraseLibras(null);
    setAbaCaptura("microfone");
    setEstadoGravacao("ocioso");
    setSegundosGravacao(0);
    setErroMicrofone(null);
    setArquivoUpload(null);
    setArrastandoArquivo(false);
    setProcessando(false);
    setCarregandoConsultaUrl(false);
    setErroGeral(null);
    setEnvioPendente(null);
  }, [
    liberarMicrofone,
    pararLegendasAoVivo,
    limparLegendasAoVivo,
    novaSessaoDialogoLibras,
  ]);

  // Limpa recursos de áudio e requisições em andamento ao desmontar
  useEffect(() => {
    return () => {
      consultaAbortRef.current?.abort();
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

  // Sincroniza o estado da página estritamente com o :uuid da URL
  useEffect(() => {
    if (!uuidRota) {
      navegandoParaNovaRef.current = false;
      resetarEstadoConsulta();
      return;
    }

    if (navegandoParaNovaRef.current) {
      return;
    }

    if (consultaAtualUuidRef.current === uuidRota) {
      return;
    }

    let ativo = true;
    consultaAbortRef.current?.abort();
    const controller = new AbortController();
    consultaAbortRef.current = controller;

    setCarregandoConsultaUrl(true);
    setErroGeral(null);

    obterConsulta(uuidRota, controller.signal)
      .then((dados) => {
        if (ativo && !controller.signal.aborted) {
          consultaAtualUuidRef.current = dados.uuid;
          setConsultaAtual(dados);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (ativo && !controller.signal.aborted) {
          const msg =
            err instanceof ApiError
              ? err.detail
              : "Não foi possível carregar os dados desta consulta.";
          setErroGeral(msg);
          consultaAtualUuidRef.current = null;
          setConsultaAtual(null);
        }
      })
      .finally(() => {
        if (ativo && !controller.signal.aborted) {
          setCarregandoConsultaUrl(false);
        }
      });

    return () => {
      ativo = false;
      controller.abort();
    };
  }, [uuidRota, resetarEstadoConsulta]);

  const handleNovaConsulta = useCallback(() => {
    if (uuidRota) {
      navegandoParaNovaRef.current = true;
    }
    resetarEstadoConsulta();
    navigate("/", { replace: false });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [uuidRota, resetarEstadoConsulta, navigate]);

  const enviarFormDataAudio = useCallback(
    async (arquivo: File, transcricaoLibrasPaciente?: string) => {
      setErroGeral(null);
      setModoProcessamento("audio");
      setProcessando(true);
      try {
        const formData = new FormData();
        formData.append("paciente_nome", pacienteNome.trim());
        if (cpfLimpo.length === 11) {
          formData.append("paciente_cpf", cpfLimpo);
        }
        formData.append("paciente_whatsapp", whatsappLimpo);
        formData.append("consentimento_lgpd", String(consentimentoLgpd));
        formData.append("audio", arquivo, arquivo.name);

        const dados = await processarAudio(formData, {
          acessibilidadeLibras,
          transcricao_libras_paciente:
            acessibilidadeLibras && transcricaoLibrasPaciente
              ? transcricaoLibrasPaciente
              : undefined,
        });
        navegandoParaNovaRef.current = false;
        consultaAtualUuidRef.current = dados.uuid;
        setEnvioPendente(null);
        setConsultaAtual(dados);
        navigate(`/consulta/${dados.uuid}`);
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.detail
            : "Falha ao processar o áudio da consulta. Confirme se o backend local está ativo.";
        // Mantém a gravação para reprocessar sem pedir que a consulta seja refeita
        setEnvioPendente({ arquivo, transcricaoLibrasPaciente });
        setErroGeral(msg);
      } finally {
        setProcessando(false);
      }
    },
    [
      acessibilidadeLibras,
      consentimentoLgpd,
      cpfLimpo,
      navigate,
      pacienteNome,
      whatsappLimpo,
    ]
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
      limparLegendasAoVivo();
      setUltimaFraseLibras(null);
      novaSessaoDialogoLibras();
      inicioGravacaoRef.current = Date.now();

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

        // Com Libras, inclui as respostas soletradas pelo paciente
        void enviarFormDataAudio(
          arquivoGravado,
          acessibilidadeLibras ? serializarTurnosLibras() : undefined
        );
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
    pararLegendasAoVivo();
    limparLegendasAoVivo();
    setUltimaFraseLibras(null);
    novaSessaoDialogoLibras();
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
    pararLegendasAoVivo();
    // Entrega a resposta que o paciente ainda estava soletrando
    capturadorLibrasRef.current?.finalizarSequenciaAtual();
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

  const reprocessarEnvioPendente = () => {
    if (!envioPendente || processando) return;
    void enviarFormDataAudio(
      envioPendente.arquivo,
      envioPendente.transcricaoLibrasPaciente
    );
  };

  const descartarEnvioPendente = () => {
    setEnvioPendente(null);
    setErroGeral(null);
  };

  // A falha costuma acontecer com a página rolada até a gravação: traz o aviso
  // (e o botão de reprocessar) para a vista do médico.
  const alertaErroRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!erroGeral || !envioPendente) return;
    const reduzirMovimento =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    alertaErroRef.current?.scrollIntoView({
      behavior: reduzirMovimento ? "auto" : "smooth",
      block: "center",
    });
  }, [erroGeral, envioPendente]);

  const extensaoArquivoUpload = useMemo(() => {
    if (!arquivoUpload) return "";
    const partes = arquivoUpload.name.split(".");
    return partes.length > 1 ? partes[partes.length - 1].toUpperCase() : "ÁUDIO";
  }, [arquivoUpload]);

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#F8FAFC] text-slate-900">
      <HeaderVerbis onNovaConsulta={handleNovaConsulta} />

      <PipelineProgressoModal visivel={processando} modo={modoProcessamento} />

      <main className="vlibras-ignore mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8 print:max-w-none print:p-0">
        {/* Cabeçalho contextual da página */}
        <div className="no-print mb-6 flex flex-col gap-3 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#0B3B60] sm:text-3xl">
              {consultaAtual
                ? "Revisão médica da consulta"
                : "Novo atendimento clínico"}
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-slate-600 sm:text-base">
              {consultaAtual
                ? "Revise e edite a anamnese, avalie as lacunas e condutas auditadas pelo Agente 4 e aprove o documento antes de liberar ao paciente."
                : "Identifique o paciente, registre o consentimento LGPD e capture o áudio da consulta para estruturar a anamnese com auditoria baseada em evidências."}
            </p>
          </div>
        </div>

        {/* Erro global amigável */}
        {erroGeral ? (
          <div
            ref={alertaErroRef}
            role="alert"
            className="mb-6 scroll-mt-24 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#DC2626]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                <p className="font-medium">{erroGeral}</p>
              </div>
              {envioPendente ? null : (
                <button
                  type="button"
                  onClick={() => setErroGeral(null)}
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-red-100"
                  aria-label="Fechar aviso de erro"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {envioPendente ? (
              <div className="mt-3 flex flex-col gap-3 border-t border-[#FECACA] pt-3 lg:flex-row lg:items-center lg:justify-between">
                <p className="text-sm text-slate-700 lg:max-w-xl">
                  O áudio ({formatarTamanhoMB(envioPendente.arquivo.size)})
                  {envioPendente.transcricaoLibrasPaciente
                    ? " e as respostas em Libras continuam"
                    : " continua"}{" "}
                  neste navegador. Processe de novo sem repetir a consulta.
                </p>
                <div className="flex flex-col gap-2 sm:flex-row sm:shrink-0">
                  <button
                    type="button"
                    onClick={reprocessarEnvioPendente}
                    disabled={processando || !podeIniciarAtendimento}
                    className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#082C49] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Processar novamente
                  </button>
                  <button
                    type="button"
                    onClick={descartarEnvioPendente}
                    disabled={processando}
                    className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3B60] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Trash2 className="h-4 w-4" />
                    Descartar áudio
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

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
          /* ETAPA 2 — PAINEL DE REVISÃO MÉDICA (HUMAN-IN-THE-LOOP) */
          <RevisaoMedicaPanel
            key={consultaAtual.uuid}
            consulta={consultaAtual}
            onNovaConsulta={handleNovaConsulta}
            onConsultaAprovada={(atualizada) => {
              consultaAtualUuidRef.current = atualizada.uuid;
              setConsultaAtual(atualizada);
            }}
            onConsultaAtualizada={(atualizada) => {
              consultaAtualUuidRef.current = atualizada.uuid;
              setConsultaAtual(atualizada);
            }}
          />
        ) : (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* COLUNA PRINCIPAL (8 colunas no desktop) */}
            <div
              className={`space-y-6 ${
                dialogoLibrasVisivel ? "lg:col-span-12" : "lg:col-span-8"
              }`}
            >
              {/* ETAPA 1 — ENTRADA DA CONSULTA */}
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
                    <div className="md:col-span-2">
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
                        htmlFor="paciente-cpf"
                        className="mb-1.5 flex items-center justify-between text-sm font-medium text-slate-700"
                      >
                        <span>CPF do paciente</span>
                        <span className="text-xs font-normal text-slate-400">
                          Opcional
                        </span>
                      </label>
                      <input
                        id="paciente-cpf"
                        type="text"
                        inputMode="numeric"
                        maxLength={14}
                        value={pacienteCpf}
                        onChange={(e) =>
                          setPacienteCpf(formatarCpf(e.target.value))
                        }
                        placeholder="000.000.000-00"
                        autoComplete="off"
                        aria-invalid={cpfIncompleto}
                        aria-describedby={
                          cpfIncompleto ? "paciente-cpf-erro" : undefined
                        }
                        disabled={estadoGravacao !== "ocioso" || processando}
                        className={`min-h-[48px] w-full rounded-xl border bg-white px-4 text-base tabular-nums text-slate-900 placeholder:text-slate-400 transition-colors focus:ring-2 focus:outline-none disabled:bg-slate-100 ${
                          cpfIncompleto
                            ? "border-[#D97706] focus:border-[#D97706] focus:ring-[#D97706]/20"
                            : "border-slate-300 focus:border-[#0284C7] focus:ring-[#0284C7]/20"
                        }`}
                      />
                      {cpfIncompleto ? (
                        <p
                          id="paciente-cpf-erro"
                          className="mt-1 text-xs text-[#D97706]"
                        >
                          Informe os 11 dígitos completos do CPF ou deixe o campo
                          em branco.
                        </p>
                      ) : null}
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
                        className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-4 text-base tabular-nums text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 focus:outline-none disabled:bg-slate-100"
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

                  {/* Card opcional: Acessibilidade em Libras (Task 25) */}
                  <div className="mt-3">
                    <label
                      htmlFor="acessibilidade-libras"
                      className={`flex min-h-[48px] cursor-pointer items-start gap-3.5 rounded-xl border p-4 transition-colors has-[:disabled]:cursor-not-allowed has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#0D9488]/40 ${
                        acessibilidadeLibras
                          ? "border-[#99F6E4] bg-[#F0FDFA]"
                          : "border-slate-200 bg-white hover:border-slate-300"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors sm:flex ${
                          acessibilidadeLibras
                            ? "bg-[#0D9488] text-white"
                            : "bg-[#0D9488]/10 text-[#0D9488]"
                        }`}
                      >
                        <Hand className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-semibold text-slate-900">
                            Atendimento com Acessibilidade em Libras (Transcrição
                            ao Vivo + Avatar VLibras)
                          </span>
                          <span className="text-xs text-slate-400">Opcional</span>
                        </div>
                        <p
                          id="acessibilidade-libras-descricao"
                          className="mt-1 text-xs leading-relaxed text-slate-600 sm:text-sm"
                        >
                          Ativa legendas em tempo real durante a gravação e
                          habilita o intérprete virtual VLibras nesta consulta e
                          no documento final do paciente.
                        </p>
                        {acessibilidadeLibras ? (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs text-teal-900">
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#99F6E4] bg-white px-2 py-0.5 font-medium">
                              <Captions className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              {suportaLegendaInstantanea
                                ? "Legenda instantânea do navegador"
                                : "Legenda por trechos de 5 s via servidor"}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border bg-white px-2 py-0.5 font-medium ${
                                statusVLibras === "erro"
                                  ? "border-[#FECACA] text-[#DC2626]"
                                  : "border-[#99F6E4]"
                              }`}
                            >
                              <Hand className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              {ROTULO_STATUS_VLIBRAS[statusVLibras]}
                            </span>
                          </div>
                        ) : null}
                      </div>
                      <span className="relative mt-1.5 inline-flex shrink-0">
                        <input
                          id="acessibilidade-libras"
                          type="checkbox"
                          role="switch"
                          checked={acessibilidadeLibras}
                          onChange={(e) =>
                            setAcessibilidadeLibras(e.target.checked)
                          }
                          disabled={estadoGravacao !== "ocioso" || processando}
                          aria-describedby="acessibilidade-libras-descricao"
                          className="peer sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className="block h-7 w-12 rounded-full bg-slate-300 transition-colors peer-checked:bg-[#0D9488] peer-disabled:opacity-50"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute top-1 left-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-5"
                        />
                      </span>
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

                          {/* Botões de controle: empilhados no mobile, flex-wrap em sm+ */}
                          <div className="flex flex-col flex-wrap gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex flex-col flex-wrap gap-2.5 sm:flex-row">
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

                      {dialogoLibrasVisivel ? (
                        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                          <CapturadorLibrasPaciente
                            ref={capturadorLibrasRef}
                            ativo={estadoGravacao === "gravando"}
                            ultimaFalaMedico={ultimaFalaMedico}
                            onSinalTranscrito={handleSinalTranscrito}
                          />
                          <PainelLegendasAoVivo
                            frases={frasesTranscritasAoVivo}
                            turnosPaciente={turnosLibrasPaciente}
                            textoParcial={textoParcialAoVivo}
                            modo={modoLegendaAoVivo}
                            aviso={avisoLegendaAoVivo}
                            pausado={estadoGravacao === "pausado"}
                            statusVLibras={statusVLibras}
                            fraseEmSinalizacaoId={ultimaFraseLibras?.fraseId ?? null}
                            onSinalizarFrase={sinalizarFraseNovamente}
                            onEditarTurnoPaciente={handleEditarTurnoPaciente}
                          />
                        </div>
                      ) : null}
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
                        <div className="flex flex-col flex-wrap gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex min-w-0 flex-1 items-center gap-3">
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

                          <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
                            <button
                              type="button"
                              onClick={() => setArquivoUpload(null)}
                              className="inline-flex min-h-[48px] max-w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <Trash2 className="h-4 w-4 shrink-0 text-[#DC2626]" />
                              Remover
                            </button>
                            <button
                              type="button"
                              onClick={handleProcessarUpload}
                              disabled={!podeIniciarAtendimento || processando}
                              className="inline-flex min-h-[48px] max-w-full flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B3B60] px-5 text-center text-sm font-semibold whitespace-normal text-white transition-colors hover:bg-[#082C49] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 sm:flex-none"
                            >
                              <span>Processar arquivo de áudio</span>
                              <ArrowRight className="h-4 w-4 shrink-0" />
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )}
                </section>


            </div>

            {/* COLUNA LATERAL (4 colunas no desktop) */}
            <div className={dialogoLibrasVisivel ? "hidden" : "lg:col-span-4"}>
              <PainelArquiteturaVerbis />
            </div>
          </div>
        )}
      </main>

      <VLibrasController
        ativo={acessibilidadeLibras && etapa === 1}
        textoParaSinalizar={ultimaFraseLibras?.texto ?? null}
        chaveSinalizacao={ultimaFraseLibras?.chave ?? null}
        onStatusChange={setStatusVLibras}
      />
    </div>
  );
}
