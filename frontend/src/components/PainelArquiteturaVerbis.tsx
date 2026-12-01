import {
  BookOpenCheck,
  ClipboardList,
  HelpCircle,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";

const AGENTES = [
  {
    numero: "1",
    titulo: "Organiza",
    subtitulo: "Agente Extrator de Anamnese",
    descricao:
      "Estrutura queixa principal, HDA, sintomas, medicamentos e alergias somente com fatos ditos na consulta.",
    icone: ClipboardList,
    corBadge: "bg-[#0B3B60] text-white",
  },
  {
    numero: "2",
    titulo: "Questiona",
    subtitulo: "Agente Detector de Lacunas",
    descricao:
      "Aponta até 4 perguntas semiológicas essenciais esquecidas e respostas vagas priorizadas por risco.",
    icone: HelpCircle,
    corBadge: "bg-[#D97706] text-white",
  },
  {
    numero: "3",
    titulo: "Sugere",
    subtitulo: "Agente Baseado em Evidências",
    descricao:
      "Consulta PCDT, SIGTAP, TUSS e Rol ANS locais em paralelo e cita o código e trecho exato de cada sugestão.",
    icone: BookOpenCheck,
    corBadge: "bg-[#0D9488] text-white",
  },
  {
    numero: "4",
    titulo: "Confere",
    subtitulo: "Agente Auditor Guardrail",
    descricao:
      "Bloqueia qualquer sugestão sem lastro documental oficial ou em conflito direto com alergias declaradas.",
    icone: ShieldAlert,
    corBadge: "bg-[#DC2626] text-white",
  },
] as const;

export function PainelArquiteturaVerbis() {
  return (
    <aside className="space-y-5 lg:sticky lg:top-24">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-bold text-[#0B3B60]">
              Arquitetura Verbis 4 Agentes
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Pipeline auditável de apoio à decisão clínica
            </p>
          </div>
          <span className="rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-semibold text-[#0D9488]">
            RAG Local
          </span>
        </div>

        <ol className="mt-5 space-y-4">
          {AGENTES.map((agente, idx) => {
            const Icone = agente.icone;
            const ultimo = idx === AGENTES.length - 1;
            return (
              <li key={agente.numero} className="relative flex gap-3.5">
                {!ultimo ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-9 left-4 h-[calc(100%-1.25rem)] w-px bg-slate-200"
                  />
                ) : null}
                <div
                  className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${agente.corBadge}`}
                >
                  <Icone className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1 pb-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {agente.numero}. {agente.titulo}
                    </span>
                    <span className="text-xs text-slate-500">
                      {agente.subtitulo}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {agente.descricao}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5]/70 p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#059669] text-white">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-emerald-950">
              Segurança CFM nº 2.454/2026 &amp; LGPD
            </h3>
            <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-emerald-900/90">
              <li className="flex items-start gap-2">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#059669]" />
                <span>
                  <strong>A IA sugere, quem decide é o médico:</strong> nenhuma
                  conduta entra na prescrição sem sua aprovação explícita.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#059669]" />
                <span>
                  Áudio processado em memória sem arquivamento permanente; link
                  do paciente expira automaticamente em 7 dias.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </section>
    </aside>
  );
}
