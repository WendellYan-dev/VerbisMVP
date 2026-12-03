import type { PontoMao } from "./formasMaoLibras";

/**
 * Carrega o MediaPipe Hand Landmarker (Google, Apache-2.0) direto no navegador.
 *
 * - A biblioteca, o WebAssembly e o modelo são baixados de CDNs públicas na
 *   primeira vez; depois a leitura roda 100% localmente: nenhuma imagem da
 *   câmera sai do computador.
 * - Singleton: um único detector para toda a sessão da página.
 */

const VERSAO_MEDIAPIPE = "1.2.3";
const BASE_MEDIAPIPE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSAO_MEDIAPIPE}`;
const URL_BUNDLE = `${BASE_MEDIAPIPE}/vision_bundle.mjs`;
const URL_WASM = `${BASE_MEDIAPIPE}/wasm`;
const URLS_MODELO = [
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
  "https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full/resolve/main/hand_landmarker.task",
];

interface CategoriaMediaPipe {
  categoryName: string;
  score: number;
}

interface ResultadoHandLandmarker {
  landmarks: PontoMao[][];
  worldLandmarks?: PontoMao[][];
  handedness?: CategoriaMediaPipe[][];
}

interface HandLandmarkerMediaPipe {
  detectForVideo(video: HTMLVideoElement, timestamp: number): ResultadoHandLandmarker;
  close(): void;
}

interface ModuloVisionMediaPipe {
  FilesetResolver: {
    forVisionTasks(basePath: string): Promise<unknown>;
  };
  HandLandmarker: {
    createFromOptions(
      fileset: unknown,
      opcoes: {
        baseOptions: { modelAssetPath: string; delegate?: "CPU" | "GPU" };
        runningMode: "IMAGE" | "VIDEO";
        numHands?: number;
        minHandDetectionConfidence?: number;
        minHandPresenceConfidence?: number;
        minTrackingConfidence?: number;
      }
    ): Promise<HandLandmarkerMediaPipe>;
  };
}

export interface MaoDetectada {
  imagem: PontoMao[];
  mundo: PontoMao[] | null;
}

export interface DetectorMaos {
  /** Detecta a mão mais confiável do quadro atual do vídeo (ou null). */
  detectar(video: HTMLVideoElement): MaoDetectada | null;
}

let carregamento: Promise<DetectorMaos> | null = null;
let ultimoTimestamp = 0;

async function criarHandLandmarker(
  modulo: ModuloVisionMediaPipe,
  fileset: unknown
): Promise<HandLandmarkerMediaPipe> {
  let ultimoErro: unknown = null;
  for (const modelAssetPath of URLS_MODELO) {
    for (const delegate of ["GPU", "CPU"] as const) {
      try {
        return await modulo.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath, delegate },
          runningMode: "VIDEO",
          numHands: 1,
          minHandDetectionConfidence: 0.6,
          minHandPresenceConfidence: 0.6,
          minTrackingConfidence: 0.5,
        });
      } catch (erro) {
        ultimoErro = erro;
      }
    }
  }
  throw ultimoErro ?? new Error("Não foi possível criar o detector de mãos.");
}

export function carregarDetectorMaos(): Promise<DetectorMaos> {
  if (carregamento) return carregamento;

  carregamento = (async () => {
    // URL em variável + @vite-ignore: o Vite não tenta empacotar a biblioteca da CDN
    const urlBundle = URL_BUNDLE;
    const modulo = (await import(/* @vite-ignore */ urlBundle)) as ModuloVisionMediaPipe;
    const fileset = await modulo.FilesetResolver.forVisionTasks(URL_WASM);
    const handLandmarker = await criarHandLandmarker(modulo, fileset);

    return {
      detectar(video: HTMLVideoElement): MaoDetectada | null {
        // O modo VIDEO exige timestamps sempre crescentes
        const agora = Math.max(performance.now(), ultimoTimestamp + 1);
        ultimoTimestamp = agora;
        const resultado = handLandmarker.detectForVideo(video, agora);
        const imagem = resultado.landmarks?.[0];
        if (!imagem || imagem.length !== 21) return null;
        const mundo = resultado.worldLandmarks?.[0];
        return { imagem, mundo: mundo && mundo.length === 21 ? mundo : null };
      },
    };
  })().catch((erro: unknown) => {
    carregamento = null;
    throw erro;
  });

  return carregamento;
}

export const CONEXOES_MAO: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];
