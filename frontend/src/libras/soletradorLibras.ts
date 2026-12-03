import type { LeituraFormaMao } from "./formasMaoLibras";

/**
 * Transforma leituras quadro a quadro em letras, palavras e respostas.
 *
 * - Uma letra é aceita quando a mesma forma fica parada por ~0,45 s.
 * - Para repetir a mesma letra (ex.: "SS"), a mão precisa mudar de forma
 *   (ou sair do quadro) por um instante antes.
 * - Pausa curta (~1,3 s sem nova letra) fecha a palavra; pausa longa (~3,5 s)
 *   ou o botão "Enviar resposta" entregam a resposta ao médico.
 * - Sinais dinâmicos reconhecidos: SIM (mão fechada balançando para cima e
 *   para baixo) e NÃO (indicador para cima balançando para os lados).
 */

export interface AmostraSoletrador {
  t: number;
  maoPresente: boolean;
  forma: LeituraFormaMao | null;
  /** Ponta do indicador e pulso no quadro (x já multiplicado pelo aspecto). */
  pontaIndicador?: { x: number; y: number };
  pulso?: { x: number; y: number };
}

export type EventoSoletrador =
  | { tipo: "letra"; letra: string }
  | { tipo: "resposta"; texto: string };

export interface EstadoSoletrador {
  letraCandidata: string | null;
  /** 0..1: quanto falta para a letra candidata ser aceita. */
  progressoCandidata: number;
  textoEmConstrucao: string;
}

export const CONFIG_SOLETRADOR = {
  tempoLetraEstavelMs: 450,
  tempoParaRepetirLetraMs: 250,
  toleranciaRuidoMs: 160,
  movimentoMaximoPorQuadro: 0.09,
  pausaPalavraMs: 1300,
  pausaRespostaMs: 3500,
  janelaGestoMs: 1600,
  inversoesGesto: 3,
  amplitudeNaoPalmas: 0.4,
  amplitudeSimPalmas: 0.3,
  esperaAposGestoMs: 1500,
} as const;

interface PontoHistorico {
  t: number;
  x: number;
  y: number;
  palma: number;
  indicadorIsolado: boolean;
  maoFechada: boolean;
}

/** Conta inversões de sentido de uma série, ignorando oscilações menores que a histerese. */
export function contarInversoes(valores: number[], histerese: number): number {
  if (valores.length < 2) return 0;
  let inversoes = 0;
  let sentido = 0;
  let referencia = valores[0];
  for (let i = 1; i < valores.length; i += 1) {
    const valor = valores[i];
    if (sentido === 0) {
      if (valor - referencia > histerese) {
        sentido = 1;
        referencia = valor;
      } else if (referencia - valor > histerese) {
        sentido = -1;
        referencia = valor;
      }
    } else if (sentido === 1) {
      if (valor > referencia) {
        referencia = valor;
      } else if (referencia - valor > histerese) {
        inversoes += 1;
        sentido = -1;
        referencia = valor;
      }
    } else if (valor < referencia) {
      referencia = valor;
    } else if (valor - referencia > histerese) {
      inversoes += 1;
      sentido = 1;
      referencia = valor;
    }
  }
  return inversoes;
}

export class SoletradorLibras {
  private letras: string[] = [];
  private letrasAceitasEm: number[] = [];
  private palavras: string[] = [];
  private candidata: string | null = null;
  private candidataDesde = 0;
  private leituraAtual: string | null = null;
  private leituraDesde = 0;
  private ultimaAceita: string | null = null;
  private liberadaParaRepetir = true;
  private diferenteDesde: number | null = null;
  private ultimaLetraEm = 0;
  private pulsoAnterior: { x: number; y: number } | null = null;
  private historico: PontoHistorico[] = [];
  private gestoBloqueadoAte = 0;
  private agora = 0;

  processar(amostra: AmostraSoletrador): EventoSoletrador[] {
    const eventos: EventoSoletrador[] = [];
    const { t } = amostra;
    this.agora = t;

    const forma = amostra.maoPresente ? amostra.forma : null;
    if (!forma) {
      // Mão fora do quadro: libera repetir a mesma letra e conta como pausa
      this.candidata = null;
      this.leituraAtual = null;
      this.liberadaParaRepetir = true;
      this.diferenteDesde = null;
      this.pulsoAnterior = null;
      this.historico = [];
      this.fecharPorPausa(t, eventos);
      return eventos;
    }

    // Sinais dinâmicos (SIM / NÃO)
    if (amostra.pontaIndicador && amostra.pulso && forma.palmaImagem > 0) {
      this.historico.push({
        t,
        x: amostra.pontaIndicador.x,
        y: amostra.pulso.y,
        palma: forma.palmaImagem,
        indicadorIsolado: forma.indicadorIsolado,
        maoFechada: forma.maoFechada,
      });
      this.historico = this.historico.filter(
        (ponto) => t - ponto.t <= CONFIG_SOLETRADOR.janelaGestoMs
      );
      const gesto = this.detectarGesto(t);
      if (gesto) {
        this.entregarGesto(gesto, eventos);
        return eventos;
      }
    }

    // Letras exigem a mão parada
    let movimento = 0;
    if (amostra.pulso && this.pulsoAnterior && forma.palmaImagem > 0) {
      movimento =
        Math.hypot(
          amostra.pulso.x - this.pulsoAnterior.x,
          amostra.pulso.y - this.pulsoAnterior.y
        ) / forma.palmaImagem;
    }
    this.pulsoAnterior = amostra.pulso ?? null;

    // Mão em movimento conta como "sem letra"
    const letra =
      movimento > CONFIG_SOLETRADOR.movimentoMaximoPorQuadro ? null : forma.letra;

    // Repetir a mesma letra só depois de a forma mudar por um instante
    if (letra !== this.ultimaAceita) {
      if (this.diferenteDesde === null) this.diferenteDesde = t;
      if (t - this.diferenteDesde >= CONFIG_SOLETRADOR.tempoParaRepetirLetraMs) {
        this.liberadaParaRepetir = true;
      }
    } else {
      this.diferenteDesde = null;
    }

    // Leitura atual (sequência de quadros iguais) e letra candidata
    if (letra !== this.leituraAtual) {
      this.leituraAtual = letra;
      this.leituraDesde = t;
    }
    if (
      letra !== this.candidata &&
      (this.candidata === null ||
        t - this.leituraDesde > CONFIG_SOLETRADOR.toleranciaRuidoMs)
    ) {
      // A nova leitura firmou (não foi ruído de um ou dois quadros)
      this.candidata = letra;
      this.candidataDesde = this.leituraDesde;
    }

    if (
      letra !== null &&
      letra === this.candidata &&
      t - this.candidataDesde >= CONFIG_SOLETRADOR.tempoLetraEstavelMs &&
      (letra !== this.ultimaAceita || this.liberadaParaRepetir)
    ) {
      this.letras.push(letra);
      this.letrasAceitasEm.push(t);
      this.ultimaAceita = letra;
      this.liberadaParaRepetir = false;
      this.diferenteDesde = null;
      this.ultimaLetraEm = t;
      eventos.push({ tipo: "letra", letra });
      return eventos;
    }

    this.fecharPorPausa(t, eventos);
    return eventos;
  }

  /** Entrega já o que foi soletrado (botão "Enviar resposta" ou fim da gravação). */
  finalizar(): EventoSoletrador[] {
    this.fecharPalavra();
    const texto = this.palavras.join(" ").trim();
    this.reiniciar();
    return texto ? [{ tipo: "resposta", texto }] : [];
  }

  apagarUltimaLetra(): void {
    if (this.letras.length > 0) {
      this.letras.pop();
      this.letrasAceitasEm.pop();
    } else if (this.palavras.length > 0) {
      const ultima = this.palavras.pop() ?? "";
      this.letras = ultima.split("").slice(0, -1);
      this.letrasAceitasEm = this.letras.map(() => this.agora);
    }
    this.ultimaAceita = null;
    this.liberadaParaRepetir = true;
    this.ultimaLetraEm = this.agora;
  }

  reiniciar(): void {
    this.letras = [];
    this.letrasAceitasEm = [];
    this.palavras = [];
    this.candidata = null;
    this.leituraAtual = null;
    this.ultimaAceita = null;
    this.liberadaParaRepetir = true;
    this.diferenteDesde = null;
    this.historico = [];
    this.pulsoAnterior = null;
  }

  estado(): EstadoSoletrador {
    const podeAceitar =
      this.candidata !== null &&
      (this.candidata !== this.ultimaAceita || this.liberadaParaRepetir);
    const progresso = podeAceitar
      ? Math.min(
          1,
          (this.agora - this.candidataDesde) / CONFIG_SOLETRADOR.tempoLetraEstavelMs
        )
      : 0;
    return {
      letraCandidata: this.candidata,
      progressoCandidata: progresso,
      textoEmConstrucao: [...this.palavras, this.letras.join("")]
        .filter(Boolean)
        .join(" "),
    };
  }

  private fecharPalavra(): void {
    if (this.letras.length > 0) {
      this.palavras.push(this.letras.join(""));
      this.letras = [];
      this.letrasAceitasEm = [];
    }
  }

  private fecharPorPausa(t: number, eventos: EventoSoletrador[]): void {
    const ocioso = t - this.ultimaLetraEm;
    if (this.letras.length > 0 && ocioso >= CONFIG_SOLETRADOR.pausaPalavraMs) {
      this.fecharPalavra();
    }
    if (
      this.palavras.length > 0 &&
      this.letras.length === 0 &&
      ocioso >= CONFIG_SOLETRADOR.pausaRespostaMs
    ) {
      eventos.push(...this.finalizar());
    }
  }

  private detectarGesto(t: number): "SIM" | "NÃO" | null {
    if (t < this.gestoBloqueadoAte) return null;
    const pontos = this.historico;
    if (pontos.length < 8) return null;
    const duracao = pontos[pontos.length - 1].t - pontos[0].t;
    if (duracao < CONFIG_SOLETRADOR.janelaGestoMs * 0.6) return null;

    const palma = pontos.reduce((soma, p) => soma + p.palma, 0) / pontos.length;
    const proporcao = (filtro: (p: PontoHistorico) => boolean) =>
      pontos.filter(filtro).length / pontos.length;

    if (proporcao((p) => p.indicadorIsolado) >= 0.75) {
      const xs = pontos.map((p) => p.x);
      const amplitude = Math.max(...xs) - Math.min(...xs);
      if (
        amplitude >= palma * CONFIG_SOLETRADOR.amplitudeNaoPalmas &&
        contarInversoes(xs, palma * 0.12) >= CONFIG_SOLETRADOR.inversoesGesto
      ) {
        return "NÃO";
      }
    }

    if (proporcao((p) => p.maoFechada) >= 0.75) {
      const ys = pontos.map((p) => p.y);
      const amplitude = Math.max(...ys) - Math.min(...ys);
      if (
        amplitude >= palma * CONFIG_SOLETRADOR.amplitudeSimPalmas &&
        contarInversoes(ys, palma * 0.1) >= CONFIG_SOLETRADOR.inversoesGesto
      ) {
        return "SIM";
      }
    }
    return null;
  }

  private entregarGesto(gesto: "SIM" | "NÃO", eventos: EventoSoletrador[]): void {
    this.historico = [];
    this.candidata = null;
    this.gestoBloqueadoAte = this.agora + CONFIG_SOLETRADOR.esperaAposGestoMs;
    // A forma de base do gesto (ex.: mão em S antes do SIM) não vira letra
    const inicioGesto = this.agora - CONFIG_SOLETRADOR.janelaGestoMs - 800;
    while (
      this.letrasAceitasEm.length > 0 &&
      this.letrasAceitasEm[this.letrasAceitasEm.length - 1] >= inicioGesto
    ) {
      this.letras.pop();
      this.letrasAceitasEm.pop();
    }
    this.fecharPalavra();
    if (this.palavras.length === 0) {
      eventos.push({ tipo: "resposta", texto: gesto === "SIM" ? "Sim." : "Não." });
      this.reiniciar();
      return;
    }
    this.palavras.push(gesto);
    this.ultimaLetraEm = this.agora;
  }
}
