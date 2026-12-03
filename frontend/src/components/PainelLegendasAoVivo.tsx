import { Captions, Check, Hand, Pencil, Volume2, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import type { StatusVLibras } from "./VLibrasController";
import type {
  FraseTranscritaAoVivo,
  ModoLegendaAoVivo,
} from "../hooks/useTranscricaoTempoReal";
import type { TurnoLibrasPacienteAoVivo } from "../types/consulta";

/**
 * Linha do tempo bidirecional ao vivo (Tasks 25 e 29).
 * - MÉDICO (Voz → VLibras): legendas da fala do médico, sinalizadas pelo avatar.
 * - PACIENTE (Libras → Texto): respostas sinalizadas lidas pela câmera.
 */

interface PainelLegendasAoVivoProps {
  frases: FraseTranscritaAoVivo[];
  turnosPaciente: TurnoLibrasPacienteAoVivo[];
  textoParcial: string;
  modo: ModoLegendaAoVivo;
  aviso: string | null;
  pausado: boolean;
  statusVLibras: StatusVLibras;
  fraseEmSinalizacaoId?: string | null;
  onSinalizarFrase: (frase: FraseTranscritaAoVivo) => void;
  onEditarTurnoPaciente: (id: string, texto: string) => void;
}

type ItemLinhaDoTempo =
  | { tipo: "medico"; criadoEm: number; frase: FraseTranscritaAoVivo }
  | { tipo: "paciente"; criadoEm: number; turno: TurnoLibrasPacienteAoVivo };

const ROTULO_MODO: Record<ModoLegendaAoVivo, string> = {
  inativo: "Legendas em espera",
  navegador: "Legenda instantânea do navegador",
  servidor: "Trechos de 5 s transcritos no servidor",
};

export const ROTULO_STATUS_VLIBRAS: Record<StatusVLibras, string> = {
  inativo: "Avatar VLibras desligado",
  carregando: "Carregando avatar VLibras",
  pronto: "Avatar VLibras pronto",
  erro: "Avatar VLibras indisponível. Verifique a conexão.",
};

function sintetizadorDisponivel(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function PainelLegendasAoVivo({
  frases,
  turnosPaciente,
  textoParcial,
  modo,
  aviso,
  pausado,
  statusVLibras,
  fraseEmSinalizacaoId,
  onSinalizarFrase,
  onEditarTurnoPaciente,
}: PainelLegendasAoVivoProps) {
  const rolagemRef = useRef<HTMLDivElement | null>(null);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState("");
  const [falandoId, setFalandoId] = useState<string | null>(null);
  const podeOuvir = useMemo(() => sintetizadorDisponivel(), []);

  const itens = useMemo<ItemLinhaDoTempo[]>(() => {
    const lista: ItemLinhaDoTempo[] = [
      ...frases.map((frase) => ({
        tipo: "medico" as const,
        criadoEm: frase.criadoEm,
        frase,
      })),
      ...turnosPaciente.map((turno) => ({
        tipo: "paciente" as const,
        criadoEm: turno.criadoEm,
        turno,
      })),
    ];
    return lista.sort((a, b) => a.criadoEm - b.criadoEm);
  }, [frases, turnosPaciente]);

  const ultimaFraseMedicoId = frases.length > 0 ? frases[frases.length - 1].id : null;

  useEffect(() => {
    const el = rolagemRef.current;
    if (el && editandoId === null) el.scrollTop = el.scrollHeight;
  }, [itens.length, textoParcial, editandoId]);

  // Para a leitura em voz alta ao sair do painel
  useEffect(() => {
    return () => {
      if (sintetizadorDisponivel()) window.speechSynthesis.cancel();
    };
  }, []);

  const ouvirResposta = (turno: TurnoLibrasPacienteAoVivo) => {
    if (!sintetizadorDisponivel()) return;
    const sintetizador = window.speechSynthesis;
    sintetizador.cancel();
    if (falandoId === turno.id) {
      setFalandoId(null);
      return;
    }
    const fala = new SpeechSynthesisUtterance(turno.texto);
    fala.lang = "pt-BR";
    const vozes = sintetizador.getVoices();
    const voz =
      vozes.find((item) => item.lang?.toLowerCase() === "pt-br") ??
      vozes.find((item) => item.lang?.toLowerCase().startsWith("pt"));
    if (voz) fala.voice = voz;
    fala.onend = () => setFalandoId((atual) => (atual === turno.id ? null : atual));
    fala.onerror = () => setFalandoId((atual) => (atual === turno.id ? null : atual));
    setFalandoId(turno.id);
    sintetizador.speak(fala);
  };

  const iniciarEdicao = (turno: TurnoLibrasPacienteAoVivo) => {
    setEditandoId(turno.id);
    setRascunho(turno.texto);
  };

  const salvarEdicao = () => {
    const texto = rascunho.replace(/\s+/g, " ").trim();
    if (!editandoId || !texto) return;
    onEditarTurnoPaciente(editandoId, texto);
    setEditandoId(null);
    setRascunho("");
  };

  const cancelarEdicao = () => {
    setEditandoId(null);
    setRascunho("");
  };

  const handleTeclaEdicao = (evento: KeyboardEvent<HTMLTextAreaElement>) => {
    if (evento.key === "Enter" && !evento.shiftKey) {
      evento.preventDefault();
      salvarEdicao();
    } else if (evento.key === "Escape") {
      evento.preventDefault();
      cancelarEdicao();
    }
  };

  const semConteudo = itens.length === 0 && !textoParcial;

  return (
    <section
      aria-labelledby="dialogo-ao-vivo-titulo"
      className="no-print vlibras-ignore flex min-h-[22rem] flex-col overflow-hidden rounded-2xl border border-[#0B3B60] bg-[#082C49] text-white"
    >
      <header className="flex flex-col gap-2 border-b border-white/10 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2.5">
          <Captions className="h-5 w-5 shrink-0 text-[#5EEAD4]" aria-hidden="true" />
          <h3
            id="dialogo-ao-vivo-titulo"
            className="text-sm font-bold whitespace-nowrap text-white sm:text-base"
          >
            Diálogo ao vivo
          </h3>
          {pausado ? (
            <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
              Pausado
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#5EEAD4]">
              <span className="h-2 w-2 rounded-full bg-[#5EEAD4]" aria-hidden="true" />
              Ouvindo
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="rounded-full border border-white/15 px-2 py-0.5 text-white/75">
            {ROTULO_MODO[modo]}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
              statusVLibras === "erro"
                ? "border-[#FECACA]/40 text-[#FECACA]"
                : statusVLibras === "pronto"
                  ? "border-[#5EEAD4]/40 text-[#99F6E4]"
                  : "border-white/15 text-white/75"
            }`}
          >
            <Hand className="h-3 w-3 shrink-0" aria-hidden="true" />
            {ROTULO_STATUS_VLIBRAS[statusVLibras]}
          </span>
        </div>
      </header>

      <div
        ref={rolagemRef}
        className="max-h-[28rem] flex-1 overflow-y-auto px-2 py-3 sm:px-3"
      >
        <ol
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-label="Linha do tempo do diálogo entre médico e paciente"
          className="space-y-2"
        >
          {itens.map((item) => {
            if (item.tipo === "medico") {
              const { frase } = item;
              const ultima = frase.id === ultimaFraseMedicoId;
              const emSinalizacao = frase.id === fraseEmSinalizacaoId;
              return (
                <li key={frase.id}>
                  <button
                    type="button"
                    onClick={() => onSinalizarFrase(frase)}
                    className="vlibras-ignore flex min-h-[44px] w-full cursor-pointer flex-col items-start gap-1 rounded-lg px-3 py-2 text-left transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#5EEAD4]"
                  >
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#5EEAD4]/40 px-2 py-0.5 text-[10px] font-semibold text-[#99F6E4]">
                      MÉDICO (Voz → VLibras)
                      {emSinalizacao ? (
                        <Hand className="h-3 w-3 shrink-0" aria-hidden="true" />
                      ) : null}
                    </span>
                    <span
                      className={`leading-snug ${
                        ultima
                          ? "text-base font-medium text-white sm:text-lg"
                          : "text-base text-white/70"
                      }`}
                    >
                      {frase.texto}
                    </span>
                  </button>
                </li>
              );
            }

            const { turno } = item;
            const editando = editandoId === turno.id;
            const falando = falandoId === turno.id;
            return (
              <li key={turno.id}>
                <article className="rounded-xl border-l-4 border-[#38BDF8] bg-white px-3.5 py-3 text-[#0B3B60] shadow-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-full bg-[#0284C7] px-2 py-0.5 text-[10px] font-bold text-white">
                      PACIENTE (Libras → Texto)
                    </span>
                    {turno.editado ? (
                      <span className="text-[11px] font-medium text-slate-500">
                        Corrigido pelo médico
                      </span>
                    ) : null}
                  </div>
                  {turno.contextoMedico ? (
                    <p className="mt-1.5 text-xs text-slate-500">
                      Em resposta a: {turno.contextoMedico}
                    </p>
                  ) : null}

                  {editando ? (
                    <div className="mt-2">
                      <label htmlFor={`editar-${turno.id}`} className="sr-only">
                        Corrigir a resposta do paciente
                      </label>
                      <textarea
                        id={`editar-${turno.id}`}
                        value={rascunho}
                        onChange={(e) => setRascunho(e.target.value)}
                        onKeyDown={handleTeclaEdicao}
                        rows={2}
                        autoFocus
                        className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 focus:outline-none"
                      />
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={salvarEdicao}
                          disabled={!rascunho.trim()}
                          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#0B3B60] px-3 text-sm font-semibold text-white hover:bg-[#082C49] disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                          Salvar correção
                        </button>
                        <button
                          type="button"
                          onClick={cancelarEdicao}
                          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="mt-1.5 text-lg leading-snug font-semibold text-[#0B3B60] sm:text-xl">
                        {turno.texto}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {podeOuvir ? (
                          <button
                            type="button"
                            onClick={() => ouvirResposta(turno)}
                            aria-pressed={falando}
                            className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-[#0369A1] hover:bg-[#F0F9FF] focus-visible:outline-2 focus-visible:outline-[#0284C7]"
                          >
                            <Volume2 className="h-4 w-4" aria-hidden="true" />
                            {falando ? "Parar leitura" : "Ouvir resposta"}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => iniciarEdicao(turno)}
                          aria-label={`Corrigir a resposta do paciente: ${turno.texto}`}
                          className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-[#0284C7]"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                          <span className="hidden sm:inline">Corrigir</span>
                        </button>
                      </div>
                    </>
                  )}
                </article>
              </li>
            );
          })}
        </ol>

        {textoParcial ? (
          <p
            aria-hidden="true"
            className="mt-1 px-3 text-lg leading-snug text-[#99F6E4] sm:text-xl"
          >
            {textoParcial}
            <span className="verbis-legenda-caret ml-1 inline-block h-5 w-0.5 translate-y-1 bg-[#5EEAD4]" />
          </p>
        ) : null}

        {semConteudo ? (
          <p className="px-3 py-8 text-center text-sm text-white/65">
            {pausado
              ? "Retome a gravação para continuar o diálogo."
              : "Aguardando o diálogo. A fala do médico e as respostas em Libras aparecem aqui."}
          </p>
        ) : null}
      </div>

      {aviso ? (
        <p
          role="status"
          className="border-t border-white/10 bg-amber-400/10 px-4 py-2.5 text-xs text-amber-100 sm:px-5"
        >
          {aviso}
        </p>
      ) : null}

      <p className="border-t border-white/10 px-4 py-2.5 text-xs text-white/60 sm:px-5">
        Toque numa fala do médico para o avatar VLibras sinalizar de novo.
      </p>
    </section>
  );
}
