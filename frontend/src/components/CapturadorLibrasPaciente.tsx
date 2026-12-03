import {
  Camera,
  CameraOff,
  Delete,
  RefreshCw,
  Send,
  ShieldCheck,
  SwitchCamera,
} from "lucide-react";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  abrirCameraEmFila,
  detalheTecnicoErro,
  mensagemErroCamera,
} from "../libras/cameraPaciente";
import {
  CONEXOES_MAO,
  carregarDetectorMaos,
  type DetectorMaos,
  type MaoDetectada,
} from "../libras/detectorMaosMediaPipe";
import { classificarFormaMao, PONTO, type PontoMao } from "../libras/formasMaoLibras";
import {
  SoletradorLibras,
  type EstadoSoletrador,
  type EventoSoletrador,
} from "../libras/soletradorLibras";

/**
 * Câmera do paciente surdo + leitura LOCAL da soletração em Libras (Task 28).
 *
 * - Sem API e sem modelos de IA do projeto: o MediaPipe Hand Landmarker roda
 *   neste navegador e só os 21 pontos da mão são analisados.
 * - Reconhece as letras paradas do alfabeto manual e os sinais SIM e NÃO.
 * - Privacidade/LGPD: nenhuma imagem sai do computador nem é gravada.
 */

const INTERVALO_ANALISE_MS = 80;

type StatusCaptura =
  | "iniciando"
  | "carregando-leitor"
  | "aguardando"
  | "captando"
  | "camera-pausada"
  | "consulta-pausada"
  | "erro"
  | "leitor-erro";

const ROTULO_STATUS: Record<StatusCaptura, string> = {
  iniciando: "Ligando a câmera...",
  "carregando-leitor": "Carregando leitor de Libras...",
  aguardando: "Aguardando sinais do paciente...",
  captando: "Captando sinais em Libras...",
  "camera-pausada": "Câmera pausada",
  "consulta-pausada": "Leitura pausada junto com a gravação",
  erro: "Câmera indisponível",
  "leitor-erro": "Leitor de Libras indisponível",
};

const ESTILO_STATUS: Record<StatusCaptura, string> = {
  iniciando: "border-slate-200 bg-slate-50 text-slate-600",
  "carregando-leitor": "border-slate-200 bg-slate-50 text-slate-600",
  aguardando: "border-slate-200 bg-slate-50 text-slate-700",
  captando: "border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1]",
  "camera-pausada": "border-[#FDE68A] bg-[#FFFBEB] text-amber-900",
  "consulta-pausada": "border-[#FDE68A] bg-[#FFFBEB] text-amber-900",
  erro: "border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]",
  "leitor-erro": "border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]",
};

const ESTADO_INICIAL: EstadoSoletrador = {
  letraCandidata: null,
  progressoCandidata: 0,
  textoEmConstrucao: "",
};

export interface CapturadorLibrasPacienteHandle {
  /** Entrega já a resposta em construção (usado ao encerrar a gravação). */
  finalizarSequenciaAtual: () => void;
}

interface CapturadorLibrasPacienteProps {
  /** Leitura ligada (gravação em andamento). A câmera segue aberta quando false. */
  ativo: boolean;
  ultimaFalaMedico: string | null;
  /** Recebe a resposta soletrada e a fala do médico que serviu de contexto. */
  onSinalTranscrito: (texto: string, contextoMedico: string | null) => void;
}

export const CapturadorLibrasPaciente = forwardRef<
  CapturadorLibrasPacienteHandle,
  CapturadorLibrasPacienteProps
>(function CapturadorLibrasPaciente({ ativo, ultimaFalaMedico, onSinalTranscrito }, ref) {
  const [erroCamera, setErroCamera] = useState<{ mensagem: string; detalhe: string } | null>(
    null
  );
  const [erroLeitor, setErroLeitor] = useState<string | null>(null);
  const [cameraLigada, setCameraLigada] = useState(false);
  const [cameraPausada, setCameraPausada] = useState(false);
  const [leitorPronto, setLeitorPronto] = useState(false);
  const [dispositivos, setDispositivos] = useState<MediaDeviceInfo[]>([]);
  const [deviceIdAtual, setDeviceIdAtual] = useState<string | null>(null);
  const [leitura, setLeitura] = useState<EstadoSoletrador>(ESTADO_INICIAL);
  const [ultimaEntregue, setUltimaEntregue] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sobreposicaoRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const tentativaCameraRef = useRef(0);
  const montadoRef = useRef(false);
  const detectorRef = useRef<DetectorMaos | null>(null);
  const soletradorRef = useRef(new SoletradorLibras());
  const ultimoTempoVideoRef = useRef(-1);
  const desenhouMaoRef = useRef(false);
  const contextoRespostaRef = useRef<string | null | undefined>(undefined);

  const ativoRef = useRef(ativo);
  const cameraPausadaRef = useRef(false);
  const contextoRef = useRef<string | null>(ultimaFalaMedico);
  const onSinalRef = useRef(onSinalTranscrito);

  useEffect(() => {
    contextoRef.current = ultimaFalaMedico;
  }, [ultimaFalaMedico]);
  useEffect(() => {
    onSinalRef.current = onSinalTranscrito;
  }, [onSinalTranscrito]);

  const atualizarLeitura = useCallback(() => {
    const novo = soletradorRef.current.estado();
    setLeitura((atual) =>
      atual.letraCandidata === novo.letraCandidata &&
      atual.textoEmConstrucao === novo.textoEmConstrucao &&
      Math.abs(atual.progressoCandidata - novo.progressoCandidata) < 0.05
        ? atual
        : novo
    );
  }, []);

  const tratarEventos = useCallback((eventos: EventoSoletrador[]) => {
    for (const evento of eventos) {
      if (evento.tipo === "letra") {
        if (contextoRespostaRef.current === undefined) {
          contextoRespostaRef.current = contextoRef.current;
        }
        continue;
      }
      const contexto =
        contextoRespostaRef.current === undefined
          ? contextoRef.current
          : contextoRespostaRef.current;
      contextoRespostaRef.current = undefined;
      onSinalRef.current(evento.texto, contexto);
      if (montadoRef.current) setUltimaEntregue(evento.texto);
    }
  }, []);

  const limparSobreposicao = useCallback(() => {
    if (!desenhouMaoRef.current) return;
    const canvas = sobreposicaoRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    desenhouMaoRef.current = false;
  }, []);

  const desenharMao = useCallback(
    (pontos: PontoMao[] | null, video: HTMLVideoElement) => {
      const canvas = sobreposicaoRef.current;
      if (!canvas) return;
      if (!pontos) {
        limparSobreposicao();
        return;
      }
      const largura = video.videoWidth || 640;
      const altura = video.videoHeight || 360;
      if (canvas.width !== largura || canvas.height !== altura) {
        canvas.width = largura;
        canvas.height = altura;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, largura, altura);
      const escala = Math.max(1, largura / 640);
      ctx.lineWidth = 2.5 * escala;
      ctx.strokeStyle = "rgba(94, 234, 212, 0.85)";
      ctx.beginPath();
      for (const [a, b] of CONEXOES_MAO) {
        ctx.moveTo(pontos[a].x * largura, pontos[a].y * altura);
        ctx.lineTo(pontos[b].x * largura, pontos[b].y * altura);
      }
      ctx.stroke();
      ctx.fillStyle = "#FFFFFF";
      for (const ponto of pontos) {
        ctx.beginPath();
        ctx.arc(ponto.x * largura, ponto.y * altura, 3 * escala, 0, Math.PI * 2);
        ctx.fill();
      }
      desenhouMaoRef.current = true;
    },
    [limparSobreposicao]
  );

  const pararCamera = useCallback(() => {
    tentativaCameraRef.current += 1;
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    const video = videoRef.current;
    if (video) video.srcObject = null;
    ultimoTempoVideoRef.current = -1;
    limparSobreposicao();
    if (montadoRef.current) setCameraLigada(false);
  }, [limparSobreposicao]);

  const iniciarCamera = useCallback(
    async (deviceId?: string | null) => {
      pararCamera();
      const tentativa = tentativaCameraRef.current;
      setErroCamera(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        setErroCamera({
          mensagem:
            "Este navegador não liberou acesso à câmera neste endereço. Use localhost ou HTTPS. A gravação da consulta continua normalmente.",
          detalhe: "navigator.mediaDevices indisponível (contexto inseguro)",
        });
        return;
      }

      const aindaNecessaria = () =>
        tentativa === tentativaCameraRef.current && montadoRef.current;

      let stream: MediaStream | null;
      try {
        stream = await abrirCameraEmFila(deviceId ?? null, aindaNecessaria);
      } catch (erro) {
        if (aindaNecessaria()) {
          console.error("[Verbis] Falha ao abrir a câmera do paciente:", erro);
          setErroCamera({
            mensagem: mensagemErroCamera(erro),
            detalhe: detalheTecnicoErro(erro),
          });
        }
        return;
      }

      if (!stream) return;
      if (!aindaNecessaria()) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        try {
          await video.play();
        } catch {
          // Autoplay é permitido para vídeo sem áudio; ignorado se o navegador recusar
        }
      }
      setCameraLigada(true);

      const trilha = stream.getVideoTracks()[0];
      setDeviceIdAtual(trilha?.getSettings().deviceId ?? deviceId ?? null);
      try {
        const lista = await navigator.mediaDevices.enumerateDevices();
        if (montadoRef.current) {
          setDispositivos(lista.filter((item) => item.kind === "videoinput"));
        }
      } catch {
        // Sem lista de dispositivos: o botão de trocar câmera fica oculto
      }
    },
    [pararCamera]
  );

  const carregarLeitor = useCallback(() => {
    setErroLeitor(null);
    carregarDetectorMaos()
      .then((detector) => {
        detectorRef.current = detector;
        if (montadoRef.current) setLeitorPronto(true);
      })
      .catch((erro: unknown) => {
        console.error("[Verbis] Falha ao carregar o leitor de Libras:", erro);
        if (montadoRef.current) {
          setErroLeitor(
            `Não foi possível carregar o leitor de Libras. Na primeira vez ele é baixado de cdn.jsdelivr.net e storage.googleapis.com; confira a conexão e tente de novo. (${detalheTecnicoErro(erro)})`
          );
        }
      });
  }, []);

  const analisarQuadro = useCallback(() => {
    const video = videoRef.current;
    const detector = detectorRef.current;
    if (
      !detector ||
      !video ||
      !streamRef.current ||
      video.readyState < 2 ||
      cameraPausadaRef.current ||
      !ativoRef.current
    ) {
      return;
    }
    if (video.currentTime === ultimoTempoVideoRef.current) return;
    ultimoTempoVideoRef.current = video.currentTime;

    let mao: MaoDetectada | null = null;
    try {
      mao = detector.detectar(video);
    } catch (erro) {
      console.error("[Verbis] Falha na leitura da mão:", erro);
      return;
    }

    const aspecto =
      video.videoWidth > 0 && video.videoHeight > 0
        ? video.videoWidth / video.videoHeight
        : 16 / 9;
    const forma = mao ? classificarFormaMao(mao.imagem, mao.mundo, aspecto) : null;
    desenharMao(mao?.imagem ?? null, video);

    const eventos = soletradorRef.current.processar({
      t: performance.now(),
      maoPresente: Boolean(mao),
      forma,
      pontaIndicador: mao
        ? { x: mao.imagem[PONTO.IND_PONTA].x * aspecto, y: mao.imagem[PONTO.IND_PONTA].y }
        : undefined,
      pulso: mao
        ? { x: mao.imagem[PONTO.PULSO].x * aspecto, y: mao.imagem[PONTO.PULSO].y }
        : undefined,
    });
    tratarEventos(eventos);
    atualizarLeitura();
  }, [atualizarLeitura, desenharMao, tratarEventos]);

  const enviarResposta = useCallback(() => {
    tratarEventos(soletradorRef.current.finalizar());
    atualizarLeitura();
  }, [atualizarLeitura, tratarEventos]);

  const apagarLetra = () => {
    soletradorRef.current.apagarUltimaLetra();
    atualizarLeitura();
  };

  useImperativeHandle(ref, () => ({ finalizarSequenciaAtual: enviarResposta }), [
    enviarResposta,
  ]);

  // Ciclo de vida: liga câmera e leitor ao montar e SEMPRE libera as tracks ao desmontar
  useEffect(() => {
    montadoRef.current = true;
    void iniciarCamera(null);
    carregarLeitor();
    return () => {
      montadoRef.current = false;
      pararCamera();
    };
  }, [carregarLeitor, iniciarCamera, pararCamera]);

  // Laço de leitura (~12 quadros por segundo)
  useEffect(() => {
    const intervalo = window.setInterval(analisarQuadro, INTERVALO_ANALISE_MS);
    return () => window.clearInterval(intervalo);
  }, [analisarQuadro]);

  // Pausa/retomada da gravação: a câmera segue aberta, só a leitura para
  useEffect(() => {
    ativoRef.current = ativo;
    if (!ativo) limparSobreposicao();
  }, [ativo, limparSobreposicao]);

  // A confirmação "Enviado" some depois de alguns segundos
  useEffect(() => {
    if (!ultimaEntregue) return;
    const timer = window.setTimeout(() => setUltimaEntregue(null), 3500);
    return () => window.clearTimeout(timer);
  }, [ultimaEntregue]);

  const alternarPausaCamera = () => {
    if (cameraPausadaRef.current) {
      cameraPausadaRef.current = false;
      setCameraPausada(false);
      void iniciarCamera(deviceIdAtual);
      return;
    }
    cameraPausadaRef.current = true;
    setCameraPausada(true);
    pararCamera();
  };

  const trocarCamera = () => {
    if (dispositivos.length < 2) return;
    const indiceAtual = dispositivos.findIndex((item) => item.deviceId === deviceIdAtual);
    const proxima = dispositivos[(indiceAtual + 1) % dispositivos.length];
    cameraPausadaRef.current = false;
    setCameraPausada(false);
    void iniciarCamera(proxima.deviceId);
  };

  const status: StatusCaptura = erroCamera
    ? "erro"
    : cameraPausada
      ? "camera-pausada"
      : !cameraLigada
        ? "iniciando"
        : erroLeitor
          ? "leitor-erro"
          : !leitorPronto
            ? "carregando-leitor"
            : !ativo
              ? "consulta-pausada"
              : leitura.letraCandidata || leitura.textoEmConstrucao
                ? "captando"
                : "aguardando";

  const semImagem = !cameraLigada || cameraPausada || Boolean(erroCamera);
  const temTexto = leitura.textoEmConstrucao.length > 0;

  return (
    <section
      aria-labelledby="capturador-libras-titulo"
      className="no-print vlibras-ignore flex flex-col rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-[12rem] flex-1">
          <h3
            id="capturador-libras-titulo"
            className="text-sm font-bold text-[#0B3B60] sm:text-base"
          >
            Câmera do paciente
          </h3>
          <p className="text-xs text-slate-500">
            A soletração em Libras vira texto na linha do tempo.
          </p>
        </div>
        <span
          role="status"
          aria-live="polite"
          className={`inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border px-2.5 py-1 text-xs font-semibold ${ESTILO_STATUS[status]}`}
        >
          {status === "captando" ? (
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full bg-[#0284C7] motion-safe:animate-pulse"
            />
          ) : null}
          {ROTULO_STATUS[status]}
        </span>
      </div>

      <div className="relative mt-3 aspect-video w-full overflow-hidden rounded-xl bg-slate-900">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          aria-label="Pré-visualização espelhada da câmera do paciente"
          className={`h-full w-full -scale-x-100 object-cover ${semImagem ? "invisible" : ""}`}
        />
        <canvas
          ref={sobreposicaoRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 h-full w-full -scale-x-100 object-cover ${
            semImagem ? "invisible" : ""
          }`}
        />

        {!semImagem && leitorPronto && ativo ? (
          <div
            aria-hidden="true"
            className="absolute bottom-3 left-3 flex h-16 w-16 flex-col items-center justify-center overflow-hidden rounded-xl bg-[#082C49]/85 text-white shadow-lg"
          >
            <span className="font-display text-3xl leading-none font-extrabold">
              {leitura.letraCandidata ?? "·"}
            </span>
            <span className="absolute inset-x-0 bottom-0 h-1.5 bg-white/15">
              <span
                className="block h-full origin-left bg-[#38BDF8] transition-transform duration-75"
                style={{ transform: `scaleX(${leitura.progressoCandidata.toFixed(2)})` }}
              />
            </span>
          </div>
        ) : null}

        {semImagem ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-sm text-white/80">
            {cameraPausada ? (
              <>
                <CameraOff className="h-7 w-7 text-amber-300" aria-hidden="true" />
                <span>Câmera desligada. A leitura de Libras está pausada.</span>
              </>
            ) : erroCamera ? (
              <>
                <CameraOff className="h-7 w-7 text-[#FCA5A5]" aria-hidden="true" />
                <span>Sem imagem da câmera</span>
              </>
            ) : (
              <>
                <Camera className="h-7 w-7 text-white/60 motion-safe:animate-pulse" aria-hidden="true" />
                <span>Ligando a câmera do paciente...</span>
              </>
            )}
          </div>
        ) : null}
      </div>

      {erroCamera ? (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#DC2626] sm:text-sm"
        >
          <p className="font-medium">{erroCamera.mensagem}</p>
          <p className="mt-1 text-[11px] break-words text-[#B91C1C]/80">
            Detalhe técnico: {erroCamera.detalhe}
          </p>
          <button
            type="button"
            onClick={() => void iniciarCamera(deviceIdAtual)}
            className="mt-2 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-[#FECACA] bg-white px-3 text-xs font-semibold text-[#DC2626] hover:bg-red-50"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Tentar ligar a câmera
          </button>
        </div>
      ) : null}

      {erroLeitor && !erroCamera ? (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#DC2626] sm:text-sm"
        >
          <p className="font-medium break-words">{erroLeitor}</p>
          <button
            type="button"
            onClick={carregarLeitor}
            className="mt-2 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-[#FECACA] bg-white px-3 text-xs font-semibold text-[#DC2626] hover:bg-red-50"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Tentar carregar de novo
          </button>
        </div>
      ) : null}

      {/* Resposta sendo soletrada */}
      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <p className="text-xs font-medium text-slate-500">Resposta sendo soletrada</p>
        <p
          className="mt-1 min-h-[2rem] text-xl leading-snug font-bold tracking-wide break-words text-[#0B3B60]"
          aria-live="off"
        >
          {temTexto ? leitura.textoEmConstrucao : (
            <span className="text-sm font-normal tracking-normal text-slate-400">
              As letras aceitas aparecem aqui.
            </span>
          )}
        </p>
        {ultimaEntregue ? (
          <p role="status" className="mt-1 text-xs font-medium text-[#059669]">
            Enviado para a linha do tempo: {ultimaEntregue}
          </p>
        ) : null}
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <button
            type="button"
            onClick={enviarResposta}
            disabled={!temTexto}
            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0284C7] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0369A1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
          >
            <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
            Enviar resposta
          </button>
          <button
            type="button"
            onClick={apagarLetra}
            disabled={!temTexto}
            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-400"
          >
            <Delete className="h-4 w-4 shrink-0" aria-hidden="true" />
            Apagar letra
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <button
          type="button"
          onClick={alternarPausaCamera}
          disabled={!cameraLigada && !cameraPausada && !erroCamera}
          className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400"
        >
          {cameraPausada ? (
            <>
              <Camera className="h-4 w-4 shrink-0 text-[#0D9488]" aria-hidden="true" />
              Retomar câmera
            </>
          ) : (
            <>
              <CameraOff className="h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
              Pausar câmera
            </>
          )}
        </button>
        {dispositivos.length > 1 ? (
          <button
            type="button"
            onClick={trocarCamera}
            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            <SwitchCamera className="h-4 w-4 shrink-0" aria-hidden="true" />
            Trocar câmera
          </button>
        ) : null}
      </div>

      
      <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-500">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#059669]" aria-hidden="true" />
        A leitura roda neste navegador: nenhuma imagem é enviada ou gravada.
      </p>
    </section>
  );
});
