import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";

/**
 * Controlador singleton do avatar VLibras (Task 26).
 *
 * - O script oficial só é injetado (uma única vez) quando algum controlador
 *   fica `ativo`. Consultas padrão nunca carregam nem exibem o widget.
 * - Quando `ativo === false`, o botão flutuante e o painel do avatar ficam
 *   ocultos via `html.verbis-vlibras-desativado` (ver index.css).
 * - Sempre que `textoParaSinalizar` (ou `chaveSinalizacao`) muda, ou quando
 *   `sinalizarTexto()` é chamado pela ref, o controlador garante o painel
 *   aberto e envia o texto ao avatar.
 */

const VLIBRAS_SCRIPT_SRC = "https://vlibras.gov.br/app/vlibras-plugin.js";
const VLIBRAS_ROOT_PATH = "https://vlibras.gov.br/app";
const CLASSE_VLIBRAS_DESATIVADO = "verbis-vlibras-desativado";
const TEMPO_MAXIMO_ABERTURA_MS = 20000;
const TEMPO_TOLERANCIA_SEM_ESTADO_ABERTO_MS = 4000;

// Atributos oficiais do VLibras (não tipados pelo React)
const ATRIBUTO_VW: Record<string, string> = { vw: "" };
const ATRIBUTO_VW_BOTAO: Record<string, string> = { "vw-access-button": "" };
const ATRIBUTO_VW_PLUGIN: Record<string, string> = { "vw-plugin-wrapper": "" };

type FuncaoTraducao = (texto: string) => unknown;

interface JanelaVLibras {
  VLibras?: { Widget: new (rootPath: string) => unknown };
  vlibras?: {
    translate?: FuncaoTraducao;
    translateAndPlay?: FuncaoTraducao;
  };
  plugin?: { translate?: FuncaoTraducao };
}

function janelaVLibras(): JanelaVLibras {
  return window as unknown as JanelaVLibras;
}

let carregamentoVLibras: Promise<void> | null = null;
let widgetInstanciado = false;

function carregarVLibras(): Promise<void> {
  if (widgetInstanciado) return Promise.resolve();
  if (carregamentoVLibras) return carregamentoVLibras;

  carregamentoVLibras = new Promise<void>((resolve, reject) => {
    const instanciar = () => {
      try {
        const Widget = janelaVLibras().VLibras?.Widget;
        if (!Widget) {
          reject(new Error("VLibras não disponível após carregar o script."));
          return;
        }
        if (!widgetInstanciado) {
          new Widget(VLIBRAS_ROOT_PATH);
          widgetInstanciado = true;
        }
        resolve();
      } catch (erro) {
        reject(erro instanceof Error ? erro : new Error(String(erro)));
      }
    };

    if (janelaVLibras().VLibras?.Widget) {
      instanciar();
      return;
    }

    document
      .querySelectorAll('script[data-verbis-vlibras="true"]')
      .forEach((antigo) => antigo.parentNode?.removeChild(antigo));

    const script = document.createElement("script");
    script.src = VLIBRAS_SCRIPT_SRC;
    script.async = true;
    script.dataset.verbisVlibras = "true";
    script.addEventListener("load", instanciar, { once: true });
    script.addEventListener(
      "error",
      () => {
        script.parentNode?.removeChild(script);
        reject(new Error("Falha ao baixar o script do VLibras."));
      },
      { once: true }
    );
    document.body.appendChild(script);
  }).catch((erro: unknown) => {
    carregamentoVLibras = null;
    throw erro;
  });

  return carregamentoVLibras;
}

function painelVLibrasAberto(): boolean {
  const raiz = document.getElementById("vlibras-app-root");
  if (raiz?.dataset.active === "true") return true;
  // Compatibilidade com versões anteriores do plugin ([vw-plugin-wrapper].active)
  return Boolean(document.querySelector("[vw-plugin-wrapper].active"));
}

function obterFuncaoTraducao(): FuncaoTraducao | null {
  const janela = janelaVLibras();
  const api = janela.vlibras;
  if (api?.translateAndPlay) return (texto) => api.translateAndPlay?.(texto);
  if (api?.translate) return (texto) => api.translate?.(texto);
  const plugin = janela.plugin;
  if (plugin?.translate) return (texto) => plugin.translate?.(texto);
  return null;
}

function acionarBotaoAcesso(): void {
  const botaoAtual = document
    .getElementById("vlibras-access-wrapper")
    ?.shadowRoot?.querySelector<HTMLElement>("#vlibras-button");
  if (botaoAtual) {
    botaoAtual.click();
    return;
  }
  document.querySelector<HTMLElement>("[vw-access-button]")?.click();
}

function fecharPainelVLibras(): void {
  const raiz = document.getElementById("vlibras-app-root");
  if (raiz?.dataset.active === "true") {
    raiz.dataset.active = "false";
  }
}

function aguardar(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export type StatusVLibras = "inativo" | "carregando" | "pronto" | "erro";

export interface VLibrasControllerHandle {
  sinalizarTexto: (texto: string) => void;
}

interface VLibrasControllerProps {
  ativo: boolean;
  textoParaSinalizar?: string | null;
  /** Muda a cada novo pedido para reenviar até um texto repetido. */
  chaveSinalizacao?: string | number | null;
  onStatusChange?: (status: StatusVLibras) => void;
}

export const VLibrasController = forwardRef<
  VLibrasControllerHandle,
  VLibrasControllerProps
>(function VLibrasController(
  { ativo, textoParaSinalizar, chaveSinalizacao, onStatusChange },
  ref
) {
  const ativoRef = useRef(ativo);
  const pedidoRef = useRef(0);
  const gatilhoRef = useRef<HTMLButtonElement | null>(null);
  const onStatusRef = useRef(onStatusChange);

  useEffect(() => {
    onStatusRef.current = onStatusChange;
  }, [onStatusChange]);

  const informarStatus = useCallback((status: StatusVLibras) => {
    onStatusRef.current?.(status);
  }, []);

  const dispararGatilhoNativo = useCallback((texto: string) => {
    const gatilho = gatilhoRef.current;
    if (!gatilho) return;
    gatilho.dataset.vlibrasGloss = texto;
    gatilho.textContent = texto;
    gatilho.click();
  }, []);

  const sinalizarTexto = useCallback(
    (texto: string) => {
      const limpo = texto.replace(/\s+/g, " ").trim();
      if (!limpo || !ativoRef.current) return;
      pedidoRef.current += 1;
      const pedido = pedidoRef.current;

      void (async () => {
        try {
          await carregarVLibras();
          if (pedido !== pedidoRef.current || !ativoRef.current) return;

          if (!painelVLibrasAberto()) acionarBotaoAcesso();

          const inicio = Date.now();
          let traduzir = obterFuncaoTraducao();
          while (
            Date.now() - inicio < TEMPO_MAXIMO_ABERTURA_MS &&
            !(
              traduzir &&
              (painelVLibrasAberto() ||
                Date.now() - inicio > TEMPO_TOLERANCIA_SEM_ESTADO_ABERTO_MS)
            )
          ) {
            await aguardar(300);
            if (pedido !== pedidoRef.current || !ativoRef.current) return;
            traduzir = obterFuncaoTraducao();
          }

          if (traduzir) {
            traduzir(limpo);
          } else {
            dispararGatilhoNativo(limpo);
          }
          informarStatus("pronto");
        } catch {
          if (pedido === pedidoRef.current) informarStatus("erro");
        }
      })();
    },
    [dispararGatilhoNativo, informarStatus]
  );

  useImperativeHandle(ref, () => ({ sinalizarTexto }), [sinalizarTexto]);

  // Visibilidade estritamente condicional + carregamento sob demanda
  useEffect(() => {
    ativoRef.current = ativo;
    const raizHtml = document.documentElement;

    if (!ativo) {
      raizHtml.classList.add(CLASSE_VLIBRAS_DESATIVADO);
      fecharPainelVLibras();
      informarStatus("inativo");
      return;
    }

    raizHtml.classList.remove(CLASSE_VLIBRAS_DESATIVADO);
    informarStatus(widgetInstanciado ? "pronto" : "carregando");
    let cancelado = false;
    carregarVLibras()
      .then(() => {
        if (!cancelado) informarStatus("pronto");
      })
      .catch(() => {
        if (!cancelado) informarStatus("erro");
      });

    return () => {
      cancelado = true;
      pedidoRef.current += 1;
      raizHtml.classList.add(CLASSE_VLIBRAS_DESATIVADO);
      fecharPainelVLibras();
    };
  }, [ativo, informarStatus]);

  // Sinaliza automaticamente cada novo texto recebido por prop
  useEffect(() => {
    if (!ativo || !textoParaSinalizar) return;
    sinalizarTexto(textoParaSinalizar);
  }, [ativo, textoParaSinalizar, chaveSinalizacao, sinalizarTexto]);

  return (
    <div className="no-print verbis-vlibras-controller" aria-hidden={!ativo}>
      <div
        {...ATRIBUTO_VW}
        className={ativo ? "enabled" : "hidden"}
        style={ativo ? undefined : { display: "none" }}
      >
        <div {...ATRIBUTO_VW_BOTAO} className="active" />
        <div {...ATRIBUTO_VW_PLUGIN}>
          <div className="vw-plugin-top-wrapper" />
        </div>
      </div>

      {ativo ? (
        <button
          ref={gatilhoRef}
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          className="verbis-vlibras-gatilho"
        />
      ) : null}
    </div>
  );
});
