/**
 * Abertura robusta da câmera do paciente (sem gravar nada).
 */

function esperar(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function nomeErro(erro: unknown): string {
  if (erro instanceof DOMException || erro instanceof Error) return erro.name;
  return "";
}

export function detalheTecnicoErro(erro: unknown): string {
  if (erro instanceof DOMException || erro instanceof Error) {
    return [erro.name, erro.message].filter(Boolean).join(": ");
  }
  return String(erro ?? "erro desconhecido");
}

export function mensagemErroCamera(erro: unknown): string {
  const nome = nomeErro(erro);
  const continua = " A gravação da consulta continua normalmente.";
  if (nome === "NotAllowedError" || nome === "PermissionDeniedError") {
    return (
      "O acesso à câmera foi bloqueado. Confira a permissão no cadeado da barra de endereço e, no Windows, em Configurações > Privacidade e segurança > Câmera (inclusive “Permitir que aplicativos da área de trabalho acessem a câmera”)." +
      continua
    );
  }
  if (nome === "NotFoundError" || nome === "DevicesNotFoundError") {
    return "Nenhuma câmera foi encontrada neste dispositivo. Conecte uma webcam e tente de novo." + continua;
  }
  if (nome === "NotReadableError" || nome === "TrackStartError") {
    return (
      "A câmera não pôde ser iniciada: ela pode estar em uso por outro programa (Teams, Zoom, OBS, app Câmera) ou por outra aba. Feche-os e tente de novo." +
      continua
    );
  }
  if (nome === "AbortError") {
    return (
      "A câmera não respondeu a tempo. Feche outros programas ou abas que estejam usando a câmera e tente de novo." +
      continua
    );
  }
  return "Não foi possível ligar a câmera do paciente. Tente de novo." + continua;
}

// Erros que nenhuma nova tentativa resolve (decisão do usuário ou do sistema)
const ERROS_DEFINITIVOS_CAMERA = new Set([
  "NotAllowedError",
  "PermissionDeniedError",
  "SecurityError",
]);

async function abrirCameraComFallback(deviceId: string | null): Promise<MediaStream> {
  const ideal = { width: { ideal: 1280 }, height: { ideal: 720 } };
  const restricoes: Array<MediaTrackConstraints | true> = deviceId
    ? [{ ...ideal, deviceId: { exact: deviceId } }, { deviceId: { exact: deviceId } }]
    : [{ ...ideal, facingMode: "user" }, true];

  let ultimoErro: unknown = null;
  for (let indice = 0; indice < restricoes.length; indice += 1) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: restricoes[indice],
      });
    } catch (erro) {
      ultimoErro = erro;
      if (ERROS_DEFINITIVOS_CAMERA.has(nomeErro(erro))) throw erro;
      // Drivers do Windows podem levar alguns instantes para liberar a câmera
      await esperar(400 * (indice + 1));
    }
  }

  // Último recurso: tenta cada câmera listada, uma por vez
  let outrasCameras: MediaDeviceInfo[] = [];
  try {
    outrasCameras = (await navigator.mediaDevices.enumerateDevices()).filter(
      (item) => item.kind === "videoinput" && item.deviceId && item.deviceId !== deviceId
    );
  } catch {
    outrasCameras = [];
  }
  for (const camera of outrasCameras) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { deviceId: { exact: camera.deviceId } },
      });
    } catch (erro) {
      ultimoErro = erro;
      if (ERROS_DEFINITIVOS_CAMERA.has(nomeErro(erro))) throw erro;
    }
  }

  throw ultimoErro ?? new Error("Câmera indisponível");
}

/**
 * Fila única de abertura da câmera. Duas chamadas simultâneas ao mesmo
 * dispositivo (React StrictMode em desenvolvimento monta o componente duas
 * vezes; trocas rápidas de câmera) costumam falhar no Windows. Tentativas que
 * ficaram obsoletas são descartadas sem abrir a câmera, e um stream obtido
 * tarde demais é liberado ainda dentro da fila.
 */
let filaAberturaCamera: Promise<unknown> = Promise.resolve();

export function abrirCameraEmFila(
  deviceId: string | null,
  aindaNecessaria: () => boolean
): Promise<MediaStream | null> {
  const execucao = filaAberturaCamera
    .catch(() => undefined)
    .then(async () => {
      if (!aindaNecessaria()) return null;
      const stream = await abrirCameraComFallback(deviceId);
      if (!aindaNecessaria()) {
        stream.getTracks().forEach((track) => track.stop());
        await esperar(150);
        return null;
      }
      return stream;
    });
  filaAberturaCamera = execucao.catch(() => undefined);
  return execucao;
}
