import { FileText } from "lucide-react";
import { useParams } from "react-router-dom";

export function PacienteDocumentoPage() {
  const { uuid } = useParams<{ uuid: string }>();

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <main className="mx-auto max-w-3xl px-6 py-10">
        <header className="mb-6 flex items-center gap-3 border-b border-slate-200 pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0284C7] text-white">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-[#0F4C81]">
              Documento Clínico do Paciente
            </h1>
            <p className="text-xs text-slate-500">
              Referência: <code>{uuid ?? "—"}</code>
            </p>
          </div>
        </header>

        <div className="space-y-4">
          <section
            data-libras-block="resumo-clinico"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-sm font-semibold text-[#0F4C81]">
              Resumo Clínico
            </h2>
          </section>
          <section
            data-libras-block="orientacoes-paciente"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-sm font-semibold text-[#0F4C81]">
              Orientações ao Paciente
            </h2>
          </section>
          <section
            data-libras-block="exames-solicitados"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-sm font-semibold text-[#0F4C81]">
              Exames Solicitados
            </h2>
          </section>
          <section
            data-libras-block="prescricao-aprovada"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-sm font-semibold text-[#0F4C81]">
              Prescrição Aprovada
            </h2>
          </section>
        </div>
      </main>
    </div>
  );
}
