/**
 * Classificação local (sem rede) das letras PARADAS do alfabeto manual da Libras
 * a partir dos 21 pontos da mão do MediaPipe Hand Landmarker.
 *
 * Letras com movimento (Ç, H, J, K, X, Y, Z) não são reconhecidas aqui.
 * As regras são geométricas (dedos estendidos/dobrados, contatos e direção),
 * então letras muito parecidas (A/S/E, F/T, M/N, G/Q) podem ser confundidas:
 * o médico sempre pode corrigir o texto na linha do tempo.
 */

export interface PontoMao {
  x: number;
  y: number;
  z: number;
}

export type LetraEstatica =
  | "A"
  | "B"
  | "C"
  | "D"
  | "E"
  | "F"
  | "G"
  | "I"
  | "L"
  | "M"
  | "N"
  | "O"
  | "P"
  | "Q"
  | "R"
  | "S"
  | "T"
  | "U"
  | "V"
  | "W";

export const LETRAS_ESTATICAS_SUPORTADAS: readonly LetraEstatica[] = [
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "I",
  "L",
  "M",
  "N",
  "O",
  "P",
  "Q",
  "R",
  "S",
  "T",
  "U",
  "V",
  "W",
];

export interface LeituraFormaMao {
  letra: LetraEstatica | null;
  /** Só o indicador estendido (base do sinal NÃO). */
  indicadorIsolado: boolean;
  /** Mão fechada, nenhum dedo estendido (base do sinal SIM). */
  maoFechada: boolean;
  /** Tamanho da palma no quadro (unidades normalizadas, já corrigidas pelo aspecto). */
  palmaImagem: number;
}

export const PONTO = {
  PULSO: 0,
  POL_CMC: 1,
  POL_MCP: 2,
  POL_IP: 3,
  POL_PONTA: 4,
  IND_MCP: 5,
  IND_PIP: 6,
  IND_DIP: 7,
  IND_PONTA: 8,
  MED_MCP: 9,
  MED_PIP: 10,
  MED_DIP: 11,
  MED_PONTA: 12,
  ANE_MCP: 13,
  ANE_PIP: 14,
  ANE_DIP: 15,
  ANE_PONTA: 16,
  MIN_MCP: 17,
  MIN_PIP: 18,
  MIN_DIP: 19,
  MIN_PONTA: 20,
} as const;

type EstadoDedo = "estendido" | "dobrado" | "fechado";
type Direcao = "cima" | "baixo" | "lado";

function distancia(a: PontoMao, b: PontoMao): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function vetor(a: PontoMao, b: PontoMao): PontoMao {
  return { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
}

function anguloEntre(u: PontoMao, v: PontoMao): number {
  const nu = Math.hypot(u.x, u.y, u.z);
  const nv = Math.hypot(v.x, v.y, v.z);
  if (nu === 0 || nv === 0) return 0;
  const cos = (u.x * v.x + u.y * v.y + u.z * v.z) / (nu * nv);
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

function estadoDedo(m: PontoMao[], mcp: number): EstadoDedo {
  const pip = mcp + 1;
  const dip = mcp + 2;
  const ponta = mcp + 3;
  const cadeia =
    distancia(m[mcp], m[pip]) + distancia(m[pip], m[dip]) + distancia(m[dip], m[ponta]);
  if (cadeia === 0) return "fechado";
  const retidao = distancia(m[mcp], m[ponta]) / cadeia;
  const baseMcp = distancia(m[PONTO.PULSO], m[mcp]);
  const alcance = baseMcp > 0 ? distancia(m[PONTO.PULSO], m[ponta]) / baseMcp : 0;
  if (retidao > 0.84 && alcance > 1.55) return "estendido";
  if (alcance < 1.12) return "fechado";
  return "dobrado";
}

function direcaoNaImagem(a: PontoMao, b: PontoMao, aspecto: number): Direcao {
  const dx = (b.x - a.x) * aspecto;
  const dy = b.y - a.y;
  const angulo = (Math.atan2(-dy, dx) * 180) / Math.PI; // 90° = para cima
  if (angulo > 45 && angulo < 135) return "cima";
  if (angulo < -45 && angulo > -135) return "baixo";
  return "lado";
}

function polegarReto(m: PontoMao[]): boolean {
  const cadeia =
    distancia(m[PONTO.POL_MCP], m[PONTO.POL_IP]) +
    distancia(m[PONTO.POL_IP], m[PONTO.POL_PONTA]);
  const retidao = cadeia > 0 ? distancia(m[PONTO.POL_MCP], m[PONTO.POL_PONTA]) / cadeia : 0;
  return retidao > 0.85;
}

/** Polegar aberto, longe da base do indicador e do médio (ex.: L). */
function polegarEstendido(m: PontoMao[], palma: number): boolean {
  const afastamento =
    Math.min(
      distancia(m[PONTO.POL_PONTA], m[PONTO.IND_MCP]),
      distancia(m[PONTO.POL_PONTA], m[PONTO.IND_PIP]),
      distancia(m[PONTO.POL_PONTA], m[PONTO.MED_MCP]),
      distancia(m[PONTO.POL_PONTA], m[PONTO.MED_PIP])
    ) / palma;
  return polegarReto(m) && afastamento > 0.55;
}

/**
 * @param imagem pontos normalizados do quadro (x, y em 0..1; z relativo)
 * @param mundo pontos 3D em metros (worldLandmarks); se ausentes, usa `imagem`
 * @param aspecto largura/altura do vídeo, para medir direções sem distorção
 */
export function classificarFormaMao(
  imagem: PontoMao[],
  mundo: PontoMao[] | null,
  aspecto: number
): LeituraFormaMao {
  const m = mundo && mundo.length === 21 ? mundo : imagem;
  const vazio: LeituraFormaMao = {
    letra: null,
    indicadorIsolado: false,
    maoFechada: false,
    palmaImagem: 0,
  };
  if (imagem.length !== 21 || m.length !== 21) return vazio;

  const palma = distancia(m[PONTO.PULSO], m[PONTO.MED_MCP]);
  const palmaImagem = Math.hypot(
    (imagem[PONTO.MED_MCP].x - imagem[PONTO.PULSO].x) * aspecto,
    imagem[PONTO.MED_MCP].y - imagem[PONTO.PULSO].y
  );
  if (palma <= 0 || palmaImagem <= 0) return vazio;

  const ind = estadoDedo(m, PONTO.IND_MCP);
  const med = estadoDedo(m, PONTO.MED_MCP);
  const ane = estadoDedo(m, PONTO.ANE_MCP);
  const min = estadoDedo(m, PONTO.MIN_MCP);
  const polEst = polegarEstendido(m, palma);

  const est = (e: EstadoDedo) => e === "estendido";
  const rel = (a: number, b: number) => distancia(m[a], m[b]) / palma;
  const dirIndicador = direcaoNaImagem(imagem[PONTO.IND_MCP], imagem[PONTO.IND_PONTA], aspecto);
  const dirMedio = direcaoNaImagem(imagem[PONTO.MED_MCP], imagem[PONTO.MED_PONTA], aspecto);

  const nenhumEstendido = !est(ind) && !est(med) && !est(ane) && !est(min);
  const indicadorIsolado =
    est(ind) && !est(med) && !est(ane) && !est(min) && dirIndicador === "cima";
  const leitura = (letra: LetraEstatica | null): LeituraFormaMao => ({
    letra,
    indicadorIsolado,
    maoFechada: nenhumEstendido && !polEst,
    palmaImagem,
  });

  // Quatro dedos estendidos: B (polegar recolhido e dedos unidos)
  if (est(ind) && est(med) && est(ane) && est(min)) {
    const unidos =
      anguloEntre(vetor(m[PONTO.IND_MCP], m[PONTO.IND_PONTA]), vetor(m[PONTO.MED_MCP], m[PONTO.MED_PONTA])) < 14 &&
      anguloEntre(vetor(m[PONTO.MED_MCP], m[PONTO.MED_PONTA]), vetor(m[PONTO.ANE_MCP], m[PONTO.ANE_PONTA])) < 14;
    return leitura(!polEst && unidos && dirIndicador === "cima" ? "B" : null);
  }

  // Médio, anelar e mínimo estendidos, indicador dobrado: T (círculo) ou F (polegar sobre o indicador)
  if (!est(ind) && est(med) && est(ane) && est(min)) {
    const pontaComPonta = rel(PONTO.POL_PONTA, PONTO.IND_PONTA);
    const pontaComMeio = Math.min(
      rel(PONTO.POL_PONTA, PONTO.IND_DIP),
      rel(PONTO.POL_PONTA, PONTO.IND_PIP)
    );
    if (Math.min(pontaComPonta, pontaComMeio) > 0.38) return leitura(null);
    return leitura(pontaComPonta <= pontaComMeio ? "T" : "F");
  }

  // Indicador, médio e anelar estendidos: W (para cima) ou M (para baixo)
  if (est(ind) && est(med) && est(ane) && !est(min)) {
    if (dirIndicador === "cima" && dirMedio === "cima") return leitura("W");
    if (dirIndicador === "baixo" && dirMedio === "baixo") return leitura("M");
    return leitura(null);
  }

  // Indicador e médio estendidos: R, U, V, N ou P
  if (est(ind) && est(med) && !est(ane) && !est(min)) {
    const ladoBase = Math.sign(imagem[PONTO.IND_MCP].x - imagem[PONTO.MED_MCP].x);
    const ladoPonta = Math.sign(imagem[PONTO.IND_PONTA].x - imagem[PONTO.MED_PONTA].x);
    const afastamentoPontas =
      Math.abs(imagem[PONTO.IND_PONTA].x - imagem[PONTO.MED_PONTA].x) * aspecto;
    if (
      dirIndicador === "cima" &&
      ladoBase !== 0 &&
      ladoPonta !== 0 &&
      ladoBase !== ladoPonta &&
      afastamentoPontas > palmaImagem * 0.04
    ) {
      return leitura("R");
    }
    if (dirIndicador === "baixo" && dirMedio === "baixo") return leitura("N");
    if (dirIndicador === "lado" && dirMedio === "baixo") return leitura("P");
    if (dirIndicador === "cima" && dirMedio === "cima") {
      const abertura = anguloEntre(
        vetor(m[PONTO.IND_MCP], m[PONTO.IND_PONTA]),
        vetor(m[PONTO.MED_MCP], m[PONTO.MED_PONTA])
      );
      return leitura(abertura > 15 ? "V" : "U");
    }
    return leitura(null);
  }

  // Só o mínimo estendido: I (com o polegar aberto seria o Y, que tem movimento)
  if (!est(ind) && !est(med) && !est(ane) && est(min)) {
    return leitura(polEst ? null : "I");
  }

  // Só o indicador estendido: L, D, G ou Q
  if (est(ind) && !est(med) && !est(ane) && !est(min)) {
    const anguloPolegarIndicador = anguloEntre(
      vetor(m[PONTO.POL_MCP], m[PONTO.POL_PONTA]),
      vetor(m[PONTO.IND_MCP], m[PONTO.IND_PONTA])
    );
    if (dirIndicador === "cima" && rel(PONTO.POL_PONTA, PONTO.MED_PONTA) < 0.38) {
      return leitura("D");
    }
    if (polEst && anguloPolegarIndicador > 55 && dirIndicador === "cima") {
      return leitura("L");
    }
    if (polegarReto(m) && anguloPolegarIndicador < 40) {
      if (dirIndicador === "baixo") return leitura("Q");
      return leitura("G");
    }
    return leitura(null);
  }

  // Nenhum dedo estendido: O, C, E, S ou A
  if (nenhumEstendido) {
    const dobrados = [ind, med, ane, min].filter((e) => e === "dobrado").length;
    const polegarNoIndicador = rel(PONTO.POL_PONTA, PONTO.IND_PONTA);
    const polegarNoMedio = rel(PONTO.POL_PONTA, PONTO.MED_PONTA);
    const polegarAtravessado = rel(PONTO.POL_PONTA, PONTO.MIN_MCP) < 0.62;

    if (dobrados >= 3 && !polegarAtravessado) {
      if (polegarNoIndicador < 0.3 && polegarNoMedio < 0.45) return leitura("O");
      if (polegarNoIndicador >= 0.35 && polegarNoIndicador < 1.3) return leitura("C");
      return leitura(null);
    }

    const pontasSobrePolegar =
      Math.min(rel(PONTO.IND_PONTA, PONTO.POL_PONTA), rel(PONTO.IND_PONTA, PONTO.POL_IP)) < 0.4 &&
      Math.min(rel(PONTO.MED_PONTA, PONTO.POL_PONTA), rel(PONTO.MED_PONTA, PONTO.POL_IP)) < 0.45;
    if (dobrados >= 2 && polegarAtravessado && pontasSobrePolegar) return leitura("E");

    if (polEst) return leitura(null);
    const polegarNaFrente =
      rel(PONTO.POL_PONTA, PONTO.MED_PIP) < rel(PONTO.POL_PONTA, PONTO.IND_PIP);
    return leitura(polegarNaFrente ? "S" : "A");
  }

  return leitura(null);
}
