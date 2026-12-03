import { useCallback, useEffect, useRef, useState } from "react";
import { transcreverTempoReal } from "../services/api";

/**
 * Motor híbrido de legendas ao vivo (Task 25).
 *
 * - Camada instantânea: Web Speech API (pt-BR, contínua, com resultados parciais).
 * - Camada de fallback: trechos curtos (~5 s) gravados num MediaRecorder paralelo
 *   e enviados a POST /api/consultas/transcrever-tempo-real (Groq Whisper).
 *
 * O MediaRecorder paralelo apenas lê o mesmo MediaStream; ele nunca toca no
 * MediaRecorder principal que gera o áudio completo enviado ao pipeline.
 */

export type OrigemFrase = "navegador" | "servidor";
export type ModoLegendaAoVivo = "inativo" | "navegador" | "servidor";

export interface FraseTranscritaAoVivo {
  id: string;
  texto: string;
  origem: OrigemFrase;
  /** Momento (Date.now) em que a frase foi finalizada. */
  criadoEm: number;
}

interface ResultadoReconhecimentoLike {
  readonly isFinal: boolean;
  readonly length: number;
  [indice: number]: { readonly transcript: string };
}

interface EventoReconhecimentoLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [indice: number]: ResultadoReconhecimentoLike;
  };
}

interface EventoErroReconhecimentoLike {
  readonly error: string;
}

interface ReconhecimentoFalaLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((evento: EventoReconhecimentoLike) => void) | null;
  onerror: ((evento: EventoErroReconhecimentoLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type ConstrutorReconhecimentoFala = new () => ReconhecimentoFalaLike;

const INTERVALO_TRECHO_MS = 5000;
const TAMANHO_MINIMO_TRECHO_BYTES = 2048;
const LIMITE_FRASES_EXIBIDAS = 200;
const ERROS_QUE_FORCAM_FALLBACK = new Set([
  "not-allowed",
  "service-not-allowed",
  "network",
  "audio-capture",
  "language-not-supported",
]);

function obterConstrutorReconhecimento(): ConstrutorReconhecimentoFala | null {
  if (typeof window === "undefined") return null;
  const janela = window as unknown as {
    SpeechRecognition?: ConstrutorReconhecimentoFala;
    webkitSpeechRecognition?: ConstrutorReconhecimentoFala;
  };
  return janela.SpeechRecognition ?? janela.webkitSpeechRecognition ?? null;
}

function selecionarMimeTrecho(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidatos = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  return candidatos.find((tipo) => MediaRecorder.isTypeSupported(tipo)) ?? "";
}

export function navegadorSuportaLegendaInstantanea(): boolean {
  return obterConstrutorReconhecimento() !== null;
}

interface OpcoesTranscricaoTempoReal {
  ativo: boolean;
  obterStream: () => MediaStream | null;
  onFraseFinalizada?: (frase: FraseTranscritaAoVivo) => void;
}

export function useTranscricaoTempoReal({
  ativo,
  obterStream,
  onFraseFinalizada,
}: OpcoesTranscricaoTempoReal) {
  const [frasesTranscritasAoVivo, setFrasesTranscritasAoVivo] = useState<
    FraseTranscritaAoVivo[]
  >([]);
  const [textoParcialAoVivo, setTextoParcialAoVivo] = useState("");
  const [modo, setModo] = useState<ModoLegendaAoVivo>("inativo");
  const [aviso, setAviso] = useState<string | null>(null);

  const sessaoRef = useRef(0);
  const contadorFrasesRef = useRef(0);
  const reconhecimentoRef = useRef<ReconhecimentoFalaLike | null>(null);
  const reinicioTimerRef = useRef<number | null>(null);
  const trechoRecorderRef = useRef<MediaRecorder | null>(null);
  const trechoTimerRef = useRef<number | null>(null);
  const abortTrechosRef = useRef<AbortController | null>(null);
  const fallbackForcadoRef = useRef(false);

  const obterStreamRef = useRef(obterStream);
  const onFraseRef = useRef(onFraseFinalizada);
  useEffect(() => {
    obterStreamRef.current = obterStream;
    onFraseRef.current = onFraseFinalizada;
  }, [obterStream, onFraseFinalizada]);

  const adicionarFrase = useCallback((texto: string, origem: OrigemFrase) => {
    const limpo = texto.replace(/\s+/g, " ").trim();
    if (!limpo) return;
    contadorFrasesRef.current += 1;
    const agora = Date.now();
    const frase: FraseTranscritaAoVivo = {
      id: `${origem}-${agora}-${contadorFrasesRef.current}`,
      texto: limpo,
      origem,
      criadoEm: agora,
    };
    setFrasesTranscritasAoVivo((anteriores) =>
      [...anteriores, frase].slice(-LIMITE_FRASES_EXIBIDAS)
    );
    onFraseRef.current?.(frase);
  }, []);

  const parar = useCallback(() => {
    sessaoRef.current += 1;

    if (reinicioTimerRef.current !== null) {
      window.clearTimeout(reinicioTimerRef.current);
      reinicioTimerRef.current = null;
    }
    const reconhecimento = reconhecimentoRef.current;
    reconhecimentoRef.current = null;
    if (reconhecimento) {
      reconhecimento.onresult = null;
      reconhecimento.onerror = null;
      reconhecimento.onend = null;
      try {
        reconhecimento.abort();
      } catch {
        // Reconhecimento já encerrado pelo navegador
      }
    }

    if (trechoTimerRef.current !== null) {
      window.clearTimeout(trechoTimerRef.current);
      trechoTimerRef.current = null;
    }
    const recorder = trechoRecorderRef.current;
    trechoRecorderRef.current = null;
    if (recorder && recorder.state !== "inactive") {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      try {
        recorder.stop();
      } catch {
        // MediaRecorder auxiliar já finalizado
      }
    }

    abortTrechosRef.current?.abort();
    abortTrechosRef.current = null;

    setTextoParcialAoVivo("");
    setModo("inativo");
  }, []);

  const limpar = useCallback(() => {
    setFrasesTranscritasAoVivo([]);
    setTextoParcialAoVivo("");
    setAviso(null);
    fallbackForcadoRef.current = false;
  }, []);

  const iniciarTrechos = useCallback(
    (sessao: number) => {
      const stream = obterStreamRef.current();
      if (!stream || typeof MediaRecorder === "undefined") {
        setModo("inativo");
        setAviso(
          "Legendas ao vivo indisponíveis neste navegador. A gravação completa da consulta continua normalmente."
        );
        return;
      }

      setModo("servidor");
      const controller = new AbortController();
      abortTrechosRef.current = controller;
      const mimeType = selecionarMimeTrecho();
      const resultados = new Map<number, string>();
      let proximaSequencia = 0;
      let proximoParaExibir = 0;
      let falhasSeguidas = 0;

      const exibirEmOrdem = () => {
        while (resultados.has(proximoParaExibir)) {
          const texto = resultados.get(proximoParaExibir) ?? "";
          resultados.delete(proximoParaExibir);
          proximoParaExibir += 1;
          if (texto) adicionarFrase(texto, "servidor");
        }
      };

      const gravarTrecho = () => {
        if (sessaoRef.current !== sessao) return;
        const microfoneAtivo = stream
          .getAudioTracks()
          .some((faixa) => faixa.readyState === "live");
        if (!microfoneAtivo) return;

        let recorder: MediaRecorder;
        try {
          recorder = mimeType
            ? new MediaRecorder(stream, { mimeType })
            : new MediaRecorder(stream);
        } catch {
          setAviso(
            "Não foi possível capturar trechos para as legendas ao vivo. A gravação completa segue ativa."
          );
          return;
        }

        const partes: Blob[] = [];
        const sequencia = proximaSequencia;
        proximaSequencia += 1;

        recorder.ondataavailable = (evento: BlobEvent) => {
          if (evento.data && evento.data.size > 0) partes.push(evento.data);
        };

        recorder.onstop = () => {
          if (sessaoRef.current !== sessao) return;
          const blob = new Blob(partes, {
            type: recorder.mimeType || mimeType || "audio/webm",
          });
          // Inicia imediatamente o próximo trecho para não perder fala
          gravarTrecho();

          if (blob.size < TAMANHO_MINIMO_TRECHO_BYTES) {
            resultados.set(sequencia, "");
            exibirEmOrdem();
            return;
          }

          void (async () => {
            let texto = "";
            try {
              const resposta = await transcreverTempoReal(
                blob,
                controller.signal
              );
              texto = resposta.texto;
              falhasSeguidas = 0;
            } catch (erro) {
              if (erro instanceof DOMException && erro.name === "AbortError") {
                return;
              }
              falhasSeguidas += 1;
              if (falhasSeguidas >= 3 && sessaoRef.current === sessao) {
                setAviso(
                  "O servidor de legendas não está respondendo. A gravação completa continua e será processada ao encerrar."
                );
              }
            }
            if (sessaoRef.current !== sessao) return;
            resultados.set(sequencia, texto);
            exibirEmOrdem();
          })();
        };

        trechoRecorderRef.current = recorder;
        try {
          recorder.start();
        } catch {
          trechoRecorderRef.current = null;
          return;
        }
        trechoTimerRef.current = window.setTimeout(() => {
          trechoTimerRef.current = null;
          if (recorder.state !== "inactive") {
            try {
              recorder.stop();
            } catch {
              // Ignorado: o stream principal pode ter sido encerrado
            }
          }
        }, INTERVALO_TRECHO_MS);
      };

      gravarTrecho();
    },
    [adicionarFrase]
  );

  const iniciarNavegador = useCallback(
    (sessao: number): boolean => {
      const Construtor = obterConstrutorReconhecimento();
      if (!Construtor || fallbackForcadoRef.current) return false;

      let reconhecimento: ReconhecimentoFalaLike;
      try {
        reconhecimento = new Construtor();
      } catch {
        return false;
      }
      reconhecimento.lang = "pt-BR";
      reconhecimento.continuous = true;
      reconhecimento.interimResults = true;
      reconhecimento.maxAlternatives = 1;

      const migrarParaServidor = () => {
        fallbackForcadoRef.current = true;
        reconhecimento.onresult = null;
        reconhecimento.onerror = null;
        reconhecimento.onend = null;
        if (reconhecimentoRef.current === reconhecimento) {
          reconhecimentoRef.current = null;
        }
        try {
          reconhecimento.abort();
        } catch {
          // Já encerrado
        }
        setTextoParcialAoVivo("");
        setAviso(
          "Legenda instantânea do navegador indisponível. Usando transcrição por trechos no servidor."
        );
        iniciarTrechos(sessao);
      };

      reconhecimento.onresult = (evento) => {
        if (sessaoRef.current !== sessao) return;
        let parcial = "";
        for (let i = evento.resultIndex; i < evento.results.length; i += 1) {
          const resultado = evento.results[i];
          const transcrito = resultado?.[0]?.transcript ?? "";
          if (resultado?.isFinal) {
            adicionarFrase(transcrito, "navegador");
          } else {
            parcial += transcrito;
          }
        }
        setTextoParcialAoVivo(parcial.replace(/\s+/g, " ").trim());
      };

      reconhecimento.onerror = (evento) => {
        if (sessaoRef.current !== sessao) return;
        if (ERROS_QUE_FORCAM_FALLBACK.has(evento.error)) {
          migrarParaServidor();
        }
      };

      // O Chrome encerra o reconhecimento após silêncio: reinicia enquanto ativo
      reconhecimento.onend = () => {
        if (
          sessaoRef.current !== sessao ||
          reconhecimentoRef.current !== reconhecimento
        ) {
          return;
        }
        setTextoParcialAoVivo("");
        reinicioTimerRef.current = window.setTimeout(() => {
          reinicioTimerRef.current = null;
          if (
            sessaoRef.current !== sessao ||
            reconhecimentoRef.current !== reconhecimento
          ) {
            return;
          }
          try {
            reconhecimento.start();
          } catch {
            migrarParaServidor();
          }
        }, 250);
      };

      reconhecimentoRef.current = reconhecimento;
      try {
        reconhecimento.start();
      } catch {
        reconhecimentoRef.current = null;
        return false;
      }
      setModo("navegador");
      return true;
    },
    [adicionarFrase, iniciarTrechos]
  );

  useEffect(() => {
    if (!ativo) {
      parar();
      return;
    }
    const sessao = sessaoRef.current + 1;
    sessaoRef.current = sessao;
    if (!iniciarNavegador(sessao)) {
      iniciarTrechos(sessao);
    }
    return () => {
      parar();
    };
  }, [ativo, iniciarNavegador, iniciarTrechos, parar]);

  return {
    frasesTranscritasAoVivo,
    textoParcialAoVivo,
    modo,
    aviso,
    parar,
    limpar,
  };
}
