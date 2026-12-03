import { Hand, ShieldCheck } from "lucide-react";
import { formatarCpf } from "../services/api";
import type {
  AnamneseEstruturada,
  DocumentoPaciente,
  StatusConsulta,
} from "../types/consulta";
import { LogoVerbis } from "./LogoVerbis";

export interface FichaAnamneseDocumentoProps {
  pacienteNome: string;
  pacienteCpf?: string | null;
  pacienteWhatsapp?: string | null;
  criadoEm?: string | null;
  expiraEm?: string | null;
  status?: StatusConsulta;
  consultaUuid?: string;
  anamnese?: AnamneseEstruturada | null;
  documentoPaciente: DocumentoPaciente;
  incluirAtributosLibras?: boolean;
  /** Quando informado (consulta com Libras), exibe botões "Ver em Libras" (.no-print). */
  onVerEmLibras?: (bloco: BlocoLibrasId, texto: string) => void;
  blocoLibrasAtivo?: BlocoLibrasId | null;
}

export type BlocoLibrasId =
  | "resumo-clinico"
  | "orientacoes-paciente"
  | "exames-solicitados"
  | "prescricao-aprovada";

const VALORES_NAO_INFORMADOS = new Set([
  "",
  "null",
  "none",
  "n/a",
  "na",
  "-",
  "não informado",
  "nao informado",
  "não informado na consulta",
  "nao informado na consulta",
]);

function valorLimpo(valor?: string | null): string | null {
  if (!valor) return null;
  const limpo = valor.trim();
  if (!limpo || VALORES_NAO_INFORMADOS.has(limpo.toLowerCase())) {
    return null;
  }
  return limpo;
}

function formatarTelefone(valor?: string | null): string | null {
  const limpo = valorLimpo(valor);
  if (!limpo) return null;
  const digitos = limpo.replace(/\D/g, "");
  if (digitos.length === 11) {
    return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 7)}-${digitos.slice(7)}`;
  }
  if (digitos.length === 10) {
    return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 6)}-${digitos.slice(6)}`;
  }
  return limpo;
}

function formatarDataCurta(iso?: string | null): string | null {
  if (!iso) return null;
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return null;
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(data);
}

function formatarDataHoraEmissao(iso?: string | null): string {
  if (!iso) return "—";
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return "—";
  const dia = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(data);
  const hora = new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(data);
  return `${dia} às ${hora}`;
}

function marcaCheck(valor?: boolean | null): string {
  return valor === true ? "( X )" : "(   )";
}

interface CampoLinhaProps {
  rotulo: string;
  valor?: string | null;
  className?: string;
  minWidthClass?: string;
}

function CampoLinha({
  rotulo,
  valor,
  className = "",
  minWidthClass = "min-w-[60px]",
}: CampoLinhaProps) {
  const texto = valorLimpo(valor);
  return (
    <div className={`flex items-baseline gap-1.5 text-[12px] leading-snug ${className}`}>
      <span className="shrink-0 font-semibold text-slate-800">{rotulo}</span>
      <span
        className={`flex-1 border-b border-slate-400 px-1 pb-0.5 text-slate-950 ${minWidthClass}`}
      >
        {texto ? (
          <span className="font-medium">{texto}</span>
        ) : (
          <span className="inline-block select-none">&nbsp;</span>
        )}
      </span>
    </div>
  );
}

interface ItemCheckboxProps {
  rotulo: string;
  marcado?: boolean | null;
}

function ItemCheckbox({ rotulo, marcado }: ItemCheckboxProps) {
  return (
    <div className="flex items-center justify-between gap-2 text-[12px] text-slate-800">
      <span>{rotulo}</span>
      <span className="shrink-0 font-mono text-[11px] font-semibold whitespace-pre text-slate-900">
        {marcaCheck(marcado)}
      </span>
    </div>
  );
}

interface LinhaSimNaoProps {
  rotulo: string;
  valor?: boolean | null;
  detalheRotulo?: string;
  detalheValor?: string | null;
}

function LinhaSimNao({
  rotulo,
  valor,
  detalheRotulo,
  detalheValor,
}: LinhaSimNaoProps) {
  const detalhe = valorLimpo(detalheValor);
  const marcaSim = valor === true ? "( X )" : "(   )";
  const marcaNao = valor === false ? "( X )" : "(   )";

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-slate-200 py-1.5 text-[12px] leading-snug">
      <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="font-medium text-slate-800">{rotulo}</span>
        {detalheRotulo ? (
          <span className="inline-flex min-w-[110px] flex-1 items-baseline gap-1 text-[11px] text-slate-700">
            <span className="shrink-0">{detalheRotulo}</span>
            <span className="min-w-[60px] flex-1 border-b border-slate-400 px-1 text-slate-950">
              {detalhe ?? "\u00A0"}
            </span>
          </span>
        ) : detalhe ? (
          <span className="text-[11px] font-medium text-slate-900">
            — {detalhe}
          </span>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-2.5 font-mono text-[11px] font-semibold whitespace-pre text-slate-900">
        <span>{marcaSim} S</span>
        <span>{marcaNao} N</span>
      </div>
    </div>
  );
}

function BotaoVerEmLibras({
  bloco,
  rotuloBloco,
  texto,
  ativo,
  onVerEmLibras,
}: {
  bloco: BlocoLibrasId;
  rotuloBloco: string;
  texto: string;
  ativo: boolean;
  onVerEmLibras: (bloco: BlocoLibrasId, texto: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onVerEmLibras(bloco, texto)}
      aria-label={`Ver ${rotuloBloco} em Libras`}
      aria-pressed={ativo}
      className={`no-print vlibras-ignore inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D9488] ${
        ativo
          ? "border-[#0D9488] bg-[#0D9488] text-white"
          : "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E] hover:border-[#0D9488] hover:bg-[#CCFBF1]"
      }`}
    >
      <Hand className="h-4 w-4 shrink-0" aria-hidden="true" />
      {ativo ? "Ver de novo em Libras" : "Ver em Libras"}
    </button>
  );
}

function LinhasPautadas({ quantidade = 3 }: { quantidade?: number }) {
  return (
    <div className="space-y-4 pt-1" aria-hidden="true">
      {Array.from({ length: quantidade }).map((_, idx) => (
        <div key={idx} className="border-b border-slate-400" />
      ))}
    </div>
  );
}

export function FichaAnamneseDocumento({
  pacienteNome,
  pacienteCpf,
  pacienteWhatsapp,
  criadoEm,
  expiraEm,
  status,
  consultaUuid,
  anamnese,
  documentoPaciente,
  incluirAtributosLibras = false,
  onVerEmLibras,
  blocoLibrasAtivo = null,
}: FichaAnamneseDocumentoProps) {
  const ficha = anamnese?.ficha_complementar ?? null;

  const telefoneFinal =
    formatarTelefone(ficha?.telefone) ?? formatarTelefone(pacienteWhatsapp);
  const cpfFormatado = formatarCpf(pacienteCpf) || null;
  const dataConsultaCurta = formatarDataCurta(criadoEm);
  const dataValidadeCurta = formatarDataCurta(expiraEm);
  const queixaPrincipal = valorLimpo(anamnese?.queixa_principal);

  const alergiasLista = (anamnese?.alergias ?? [])
    .map((item) => item.trim())
    .filter(Boolean);
  const antecedentesAlergicosValor =
    alergiasLista.length > 0 ? true : (ficha?.antecedentes_alergicos ?? null);
  const antecedentesAlergicosTexto =
    alergiasLista.length > 0 ? alergiasLista.join(", ") : null;

  const medicamentosTexto = valorLimpo(anamnese?.medicamentos_em_uso);
  const tratamentoMedicoValor =
    medicamentosTexto !== null ? true : (ficha?.tratamento_medico_atual ?? null);

  // Consolida Observações Gerais sem duplicar conteúdo
  const blocosObservacoes: Array<{ rotulo: string; texto: string }> = [];
  const resumoClinicoTexto = valorLimpo(documentoPaciente.resumo_clinico);
  const obsGeraisTexto = valorLimpo(ficha?.observacoes_gerais);
  const hdaTexto = valorLimpo(anamnese?.hda);
  const antecedentesTexto = valorLimpo(anamnese?.antecedentes);
  const habitosTexto = valorLimpo(anamnese?.habitos);

  if (obsGeraisTexto) {
    blocosObservacoes.push({ rotulo: "Observações", texto: obsGeraisTexto });
  }
  if (hdaTexto && (!obsGeraisTexto || !obsGeraisTexto.includes(hdaTexto))) {
    blocosObservacoes.push({
      rotulo: "História da doença atual (HDA)",
      texto: hdaTexto,
    });
  }
  if (antecedentesTexto) {
    blocosObservacoes.push({
      rotulo: "Antecedentes clínicos",
      texto: antecedentesTexto,
    });
  }
  if (habitosTexto) {
    blocosObservacoes.push({ rotulo: "Hábitos de vida", texto: habitosTexto });
  }
  if (
    resumoClinicoTexto &&
    !blocosObservacoes.some((b) => b.texto.includes(resumoClinicoTexto))
  ) {
    blocosObservacoes.push({
      rotulo: "Resumo clínico",
      texto: resumoClinicoTexto,
    });
  }

  const objetivoPrincipal = valorLimpo(ficha?.objetivo_principal);
  const orientacoesTexto = valorLimpo(documentoPaciente.orientacoes_paciente);
  const examesSolicitados = (documentoPaciente.exames_solicitados ?? [])
    .map((e) => e.trim())
    .filter(Boolean);
  const prescricaoAprovada = (documentoPaciente.prescricao_aprovada ?? [])
    .map((m) => m.trim())
    .filter(Boolean);

  const temCondutaPreenchida =
    Boolean(orientacoesTexto) ||
    examesSolicitados.length > 0 ||
    prescricaoAprovada.length > 0;

  const exibirBotoesLibras = incluirAtributosLibras && Boolean(onVerEmLibras);
  const textoLibrasResumo = blocosObservacoes
    .map((bloco) => `${bloco.rotulo}: ${bloco.texto}`)
    .join("\n");
  const textoLibrasOrientacoes = orientacoesTexto
    ? `Orientações ao paciente: ${orientacoesTexto}`
    : "";
  const textoLibrasExames =
    examesSolicitados.length > 0
      ? `Exames solicitados: ${examesSolicitados.join("; ")}.`
      : "Nenhum exame complementar solicitado nesta consulta.";
  const textoLibrasPrescricao =
    prescricaoAprovada.length > 0
      ? `Prescrição aprovada: ${prescricaoAprovada.join("; ")}.`
      : "Nenhuma prescrição medicamentosa incluída neste documento.";

  return (
    <article className="ficha-a4-container mx-auto w-full max-w-[210mm] rounded-2xl border border-slate-300 bg-white p-5 text-slate-900 shadow-sm sm:p-8 print:p-0">
      {/* Cabeçalho Institucional Verbis */}
      <header className="border-b-2 border-[#0B3B60] pb-3.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <LogoVerbis mostrarSubtitulo />

          <div className="flex flex-col items-start gap-1 text-[11px] text-slate-600 sm:items-end">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold ${
                  status === "APROVADA"
                    ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]"
                    : "border-[#FDE68A] bg-[#FFFBEB] text-[#D97706]"
                }`}
              >
                <ShieldCheck className="h-3 w-3 shrink-0" />
                {status === "APROVADA"
                  ? "Revisada e aprovada pelo médico"
                  : "Em revisão médica"}
              </span>
            </div>
            <p className="tabular-nums">
              Emissão: <strong className="text-slate-800">{formatarDataHoraEmissao(criadoEm)}</strong>
              {dataValidadeCurta ? (
                <>
                  {" "}
                  | Validade LGPD (7 dias):{" "}
                  <strong className="text-slate-800">{dataValidadeCurta}</strong>
                </>
              ) : null}
            </p>
          </div>
        </div>

        <h1 className="mt-4 text-center text-lg font-extrabold tracking-[0.12em] text-[#0B3B60] sm:text-xl">
          FICHA DE ANAMNESE
        </h1>
      </header>

      <div className="mt-4 space-y-4">
        {/* 1°) DADOS GERAIS DO PACIENTE */}
        <section className="print-break-avoid rounded-lg border border-slate-300 p-3.5">
          <h2 className="mb-2.5 border-b border-slate-200 pb-1 text-xs font-bold text-[#0B3B60] sm:text-[13px]">
            1°) Dados gerais do paciente
          </h2>

          <div className="space-y-2">
            <CampoLinha rotulo="Nome:" valor={pacienteNome} />

            <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-12">
              <CampoLinha
                rotulo="Idade:"
                valor={ficha?.idade}
                className="sm:col-span-2"
                minWidthClass="min-w-[32px]"
              />
              <CampoLinha
                rotulo="Sexo:"
                valor={ficha?.sexo}
                className="sm:col-span-3"
                minWidthClass="min-w-[40px]"
              />
              <CampoLinha
                rotulo="Data de Nasc:"
                valor={ficha?.data_nascimento}
                className="sm:col-span-4"
                minWidthClass="min-w-[64px]"
              />
              <CampoLinha
                rotulo="Etnia:"
                valor={ficha?.etnia}
                className="sm:col-span-3"
                minWidthClass="min-w-[40px]"
              />
            </div>

            <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-12">
              <CampoLinha
                rotulo="Estado Civil:"
                valor={ficha?.estado_civil}
                className="sm:col-span-5"
              />
              <div className="flex items-baseline gap-2 text-[12px] sm:col-span-3">
                <span className="font-semibold text-slate-800">Filhos:</span>
                <span className="font-mono text-[11px] font-semibold whitespace-pre text-slate-900">
                  {marcaCheck(ficha?.filhos)}
                </span>
              </div>
              <CampoLinha
                rotulo="Idade:"
                valor={ficha?.filhos_quantidade_idades}
                className="sm:col-span-4"
              />
            </div>

            <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-12">
              <CampoLinha
                rotulo="End:"
                valor={ficha?.endereco}
                className="sm:col-span-5"
              />
              <CampoLinha
                rotulo="Tel:"
                valor={telefoneFinal}
                className="sm:col-span-3"
              />
              <CampoLinha
                rotulo="e-mail:"
                valor={ficha?.email}
                className="sm:col-span-4"
              />
            </div>

            <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
              <CampoLinha rotulo="Profissão:" valor={ficha?.profissao} />
              <CampoLinha rotulo="Indicação:" valor={ficha?.indicacao} />
            </div>

            <CampoLinha rotulo="Queixa Principal:" valor={queixaPrincipal} />
          </div>
        </section>

        {/* 2°) AVALIAÇÃO DO PACIENTE */}
        <section className="rounded-lg border border-slate-300 p-3.5">
          <h2 className="mb-2.5 border-b border-slate-200 pb-1 text-xs font-bold text-[#0B3B60] sm:text-[13px]">
            2°) Avaliação do paciente
          </h2>

          {/* Sinais vitais */}
          <div className="print-break-avoid rounded-md border border-slate-200 bg-slate-50/60 p-2.5">
            <p className="mb-1.5 text-[11px] font-bold text-[#0B3B60]">
              Sinais Vitais
            </p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-6">
              <CampoLinha
                rotulo="PA:"
                valor={ficha?.pa}
                minWidthClass="min-w-[30px]"
              />
              <CampoLinha
                rotulo="FC:"
                valor={ficha?.fc}
                minWidthClass="min-w-[30px]"
              />
              <CampoLinha
                rotulo="T:"
                valor={ficha?.temperatura}
                minWidthClass="min-w-[30px]"
              />
              <CampoLinha
                rotulo="Peso:"
                valor={ficha?.peso}
                minWidthClass="min-w-[30px]"
              />
              <CampoLinha
                rotulo="Alt:"
                valor={ficha?.altura}
                minWidthClass="min-w-[30px]"
              />
              <CampoLinha
                rotulo="IMC:"
                valor={ficha?.imc}
                minWidthClass="min-w-[30px]"
              />
            </div>
          </div>

          {/* Grade de condições clínicas (checkboxes) */}
          <div className="print-break-avoid mt-3 space-y-2 border-b border-slate-200 pb-3">
            <div className="grid grid-cols-1 gap-x-5 gap-y-1.5 sm:grid-cols-2 md:grid-cols-4">
              <ItemCheckbox rotulo="Diabetes" marcado={ficha?.diabetes} />
              <ItemCheckbox
                rotulo="Hipertensão Arterial"
                marcado={ficha?.hipertensao_arterial}
              />
              <ItemCheckbox rotulo="Tabagismo" marcado={ficha?.tabagismo} />
              <ItemCheckbox rotulo="Varizes" marcado={ficha?.varizes} />
              <ItemCheckbox rotulo="Epilepsia" marcado={ficha?.epilepsia} />
              <ItemCheckbox
                rotulo="Hipotensão Arterial"
                marcado={ficha?.hipotensao_arterial}
              />
              <ItemCheckbox
                rotulo="Próteses Dentárias"
                marcado={ficha?.proteses_dentarias}
              />
              <ItemCheckbox rotulo="Lesões" marcado={ficha?.lesoes} />
            </div>

            <div className="flex flex-col gap-2 pt-1 text-[12px] sm:flex-row sm:items-baseline">
              <div className="flex items-baseline gap-1.5 sm:flex-1">
                <span className="shrink-0 font-semibold text-slate-800">
                  Cirurgias:
                </span>
                <span className="shrink-0 font-mono text-[11px] font-semibold whitespace-pre text-slate-900">
                  {marcaCheck(ficha?.cirurgias)}
                </span>
                <span className="min-w-[80px] flex-1 border-b border-slate-400 px-1 text-slate-950">
                  {valorLimpo(ficha?.cirurgias_descricao) ?? "\u00A0"}
                </span>
              </div>

              <div className="flex items-baseline gap-1.5 sm:w-44">
                <span className="shrink-0 font-semibold text-slate-800">
                  Data:
                </span>
                <span className="flex-1 border-b border-slate-400 px-1 text-center font-mono text-[11px] text-slate-950">
                  {valorLimpo(ficha?.cirurgias_data) ?? "____/____/____"}
                </span>
              </div>
            </div>
          </div>

          {/* Lista estruturada ( ) S  ( ) N */}
          <div className="mt-2 grid grid-cols-1 gap-x-6 md:grid-cols-2">
            <LinhaSimNao
              rotulo="Tratamentos estéticos anteriores"
              valor={ficha?.tratamentos_esteticos_anteriores}
            />
            <LinhaSimNao
              rotulo="Exercícios Físicos"
              valor={ficha?.exercicios_fisicos}
              detalheRotulo="Frequência:"
              detalheValor={ficha?.exercicios_frequencia}
            />
            <LinhaSimNao
              rotulo="Ingere líquido com frequência"
              valor={ficha?.ingere_liquido_frequencia}
            />
            <LinhaSimNao
              rotulo="Alimentação Balanceada"
              valor={ficha?.alimentacao_balanceada}
            />
            <LinhaSimNao
              rotulo="Ingere Álcool"
              valor={ficha?.ingere_alcool}
              detalheRotulo="Tipo:"
              detalheValor={ficha?.ingere_alcool_tipo}
            />
            <LinhaSimNao
              rotulo="Ingere Chás"
              valor={ficha?.ingere_chas}
              detalheRotulo="Tipo:"
              detalheValor={ficha?.ingere_chas_tipo}
            />
            <LinhaSimNao
              rotulo="Antecedentes Alérgicos"
              valor={antecedentesAlergicosValor}
              detalheValor={antecedentesAlergicosTexto}
            />
            <LinhaSimNao
              rotulo="Antecedentes Oncológicos"
              valor={ficha?.antecedentes_oncologicos}
            />
            <LinhaSimNao rotulo="É gestante" valor={ficha?.gestante} />
            <LinhaSimNao
              rotulo="Faz algum tratamento médico"
              valor={tratamentoMedicoValor}
              detalheValor={medicamentosTexto}
            />
            <LinhaSimNao
              rotulo="Usa ou já usou ácido?"
              valor={ficha?.usa_ou_usou_acido}
            />
            <LinhaSimNao
              rotulo="Cuidados diários?"
              valor={ficha?.cuidados_diarios}
            />
            <LinhaSimNao
              rotulo="Usa anticoncepcional?"
              valor={ficha?.usa_anticoncepcional}
            />
            <LinhaSimNao
              rotulo="Ciclo menstrual regular?"
              valor={ficha?.ciclo_menstrual_regular}
            />
            <LinhaSimNao
              rotulo='Equimose (sangue acumulado "roxo")'
              valor={ficha?.equimose}
            />
            <LinhaSimNao
              rotulo="Presença de Metais"
              valor={ficha?.presenca_metais}
            />
            <LinhaSimNao
              rotulo="Tem algum problema Ortopédico"
              valor={ficha?.problema_ortopedico}
            />
            <LinhaSimNao
              rotulo="Portador de marca-passo?"
              valor={ficha?.portador_marcapasso}
            />
            <LinhaSimNao
              rotulo="Costuma ficar muito tempo sentado?"
              valor={ficha?.muito_tempo_sentado}
            />
            <LinhaSimNao
              rotulo="Sensibilidade à dor"
              valor={ficha?.sensibilidade_dor}
            />
          </div>
        </section>

        {/* 3°) DISTÚRBIOS */}
        <section className="print-break-avoid rounded-lg border border-slate-300 p-3.5">
          <h2 className="mb-2.5 border-b border-slate-200 pb-1 text-xs font-bold text-[#0B3B60] sm:text-[13px]">
            3°) Distúrbios
          </h2>

          <div className="grid grid-cols-2 gap-x-5 gap-y-1.5 sm:grid-cols-4">
            <ItemCheckbox rotulo="Digestão" marcado={ficha?.digestao} />
            <ItemCheckbox rotulo="Cãibras" marcado={ficha?.caibras} />
            <ItemCheckbox rotulo="Convulsões" marcado={ficha?.convulsoes} />
            <ItemCheckbox rotulo="Fibromialgia" marcado={ficha?.fibromialgia} />
            <ItemCheckbox rotulo="Ansiedade" marcado={ficha?.ansiedade} />
            <ItemCheckbox rotulo="Depressão" marcado={ficha?.depressao} />
            <ItemCheckbox rotulo="Respiratório" marcado={ficha?.respiratorio} />
            <ItemCheckbox
              rotulo="Ciclo menstrual"
              marcado={ficha?.ciclo_menstrual}
            />
          </div>

          <div className="mt-2.5">
            <CampoLinha rotulo="Outros:" valor={ficha?.outros_disturbios} />
          </div>
        </section>

        {/* 4°) AVALIAÇÃO POSTURAL */}
        <section className="print-break-avoid rounded-lg border border-slate-300 p-3.5">
          <h2 className="mb-2.5 border-b border-slate-200 pb-1 text-xs font-bold text-[#0B3B60] sm:text-[13px]">
            4°) Avaliação Postural
          </h2>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12px] text-slate-800">
            <span>
              Cifose{" "}
              <span className="font-mono text-[11px] font-semibold whitespace-pre text-slate-900">
                {marcaCheck(ficha?.cifose)}
              </span>
            </span>
            <span>
              Lordose{" "}
              <span className="font-mono text-[11px] font-semibold whitespace-pre text-slate-900">
                {marcaCheck(ficha?.lordose)}
              </span>
            </span>
            <span>
              Escoliose{" "}
              <span className="font-mono text-[11px] font-semibold whitespace-pre text-slate-900">
                {marcaCheck(ficha?.escoliose)}
              </span>
            </span>
            <span>
              <strong>Joelho:</strong> Valgo{" "}
              <span className="font-mono text-[11px] font-semibold whitespace-pre text-slate-900">
                {marcaCheck(ficha?.joelho_valgo)}
              </span>{" "}
              Varo{" "}
              <span className="font-mono text-[11px] font-semibold whitespace-pre text-slate-900">
                {marcaCheck(ficha?.joelho_varo)}
              </span>
            </span>
            <span>
              <strong>Pé:</strong> Cavo{" "}
              <span className="font-mono text-[11px] font-semibold whitespace-pre text-slate-900">
                {marcaCheck(ficha?.pe_cavo)}
              </span>{" "}
              Plano{" "}
              <span className="font-mono text-[11px] font-semibold whitespace-pre text-slate-900">
                {marcaCheck(ficha?.pe_plano)}
              </span>{" "}
              Normal{" "}
              <span className="font-mono text-[11px] font-semibold whitespace-pre text-slate-900">
                {marcaCheck(ficha?.pe_normal)}
              </span>
            </span>
          </div>

          <div className="mt-2.5">
            <CampoLinha
              rotulo="Observações:"
              valor={ficha?.observacoes_posturais}
            />
          </div>
        </section>

        {/* 5°) OBSERVAÇÕES GERAIS (Bloco Libras 1: resumo-clinico) */}
        <section
          data-libras-block={incluirAtributosLibras ? "resumo-clinico" : undefined}
          className="print-break-avoid rounded-lg border border-slate-300 p-3.5"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1">
            <h2 className="text-xs font-bold text-[#0B3B60] sm:text-[13px]">
              5°) Observações Gerais
            </h2>
            {exibirBotoesLibras && onVerEmLibras && textoLibrasResumo ? (
              <BotaoVerEmLibras
                bloco="resumo-clinico"
                rotuloBloco="o resumo clínico"
                texto={textoLibrasResumo}
                ativo={blocoLibrasAtivo === "resumo-clinico"}
                onVerEmLibras={onVerEmLibras}
              />
            ) : null}
          </div>

          {blocosObservacoes.length === 0 ? (
            <LinhasPautadas quantidade={3} />
          ) : (
            <div className="space-y-1.5 text-[12px] leading-relaxed text-slate-800">
              {blocosObservacoes.map((bloco, idx) => (
                <p key={idx} className="whitespace-pre-line">
                  <strong className="text-slate-900">{bloco.rotulo}:</strong>{" "}
                  {bloco.texto}
                </p>
              ))}
            </div>
          )}
        </section>

        {/* 6°) OBJETIVO PRINCIPAL */}
        <section className="print-break-avoid rounded-lg border border-slate-300 p-3.5">
          <h2 className="mb-2 border-b border-slate-200 pb-1 text-xs font-bold text-[#0B3B60] sm:text-[13px]">
            6°) Objetivo Principal
          </h2>

          {objetivoPrincipal ? (
            <p className="whitespace-pre-line text-[12px] leading-relaxed text-slate-800">
              {objetivoPrincipal}
            </p>
          ) : (
            <LinhasPautadas quantidade={2} />
          )}
        </section>

        {/* 7°) CONDUTA (Blocos Libras 2, 3 e 4: orientacoes-paciente, exames-solicitados, prescricao-aprovada) */}
        <section className="print-break-avoid rounded-lg border border-slate-300 p-3.5">
          <h2 className="mb-2.5 border-b border-slate-200 pb-1 text-xs font-bold text-[#0B3B60] sm:text-[13px]">
            7°) Conduta
          </h2>

          {!temCondutaPreenchida && !incluirAtributosLibras ? (
            <LinhasPautadas quantidade={3} />
          ) : (
            <div className="space-y-3 text-[12px] leading-relaxed text-slate-800">
              <div
                data-libras-block={
                  incluirAtributosLibras ? "orientacoes-paciente" : undefined
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-[#0B3B60]">
                    Orientações ao paciente
                  </p>
                  {exibirBotoesLibras && onVerEmLibras && textoLibrasOrientacoes ? (
                    <BotaoVerEmLibras
                      bloco="orientacoes-paciente"
                      rotuloBloco="as orientações ao paciente"
                      texto={textoLibrasOrientacoes}
                      ativo={blocoLibrasAtivo === "orientacoes-paciente"}
                      onVerEmLibras={onVerEmLibras}
                    />
                  ) : null}
                </div>
                {orientacoesTexto ? (
                  <p className="mt-0.5 whitespace-pre-line text-slate-800">
                    {orientacoesTexto}
                  </p>
                ) : (
                  <LinhasPautadas quantidade={1} />
                )}
              </div>

              <div
                data-libras-block={
                  incluirAtributosLibras ? "exames-solicitados" : undefined
                }
                className="border-t border-slate-200 pt-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-[#0B3B60]">Exames solicitados</p>
                  {exibirBotoesLibras && onVerEmLibras ? (
                    <BotaoVerEmLibras
                      bloco="exames-solicitados"
                      rotuloBloco="os exames solicitados"
                      texto={textoLibrasExames}
                      ativo={blocoLibrasAtivo === "exames-solicitados"}
                      onVerEmLibras={onVerEmLibras}
                    />
                  ) : null}
                </div>
                {examesSolicitados.length > 0 ? (
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-900">
                    {examesSolicitados.map((exame, idx) => (
                      <li key={`ficha-exame-${idx}`}>{exame}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-0.5 text-slate-500">
                    Nenhum exame complementar solicitado nesta consulta.
                  </p>
                )}
              </div>

              <div
                data-libras-block={
                  incluirAtributosLibras ? "prescricao-aprovada" : undefined
                }
                className="border-t border-slate-200 pt-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-[#0B3B60]">Prescrição aprovada</p>
                  {exibirBotoesLibras && onVerEmLibras ? (
                    <BotaoVerEmLibras
                      bloco="prescricao-aprovada"
                      rotuloBloco="a prescrição aprovada"
                      texto={textoLibrasPrescricao}
                      ativo={blocoLibrasAtivo === "prescricao-aprovada"}
                      onVerEmLibras={onVerEmLibras}
                    />
                  ) : null}
                </div>
                {prescricaoAprovada.length > 0 ? (
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-900">
                    {prescricaoAprovada.map((med, idx) => (
                      <li key={`ficha-med-${idx}`}>{med}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-0.5 text-slate-500">
                    Nenhuma prescrição medicamentosa incluída neste documento.
                  </p>
                )}
              </div>
            </div>
          )}
        </section>

        {/* BLOCO FINAL DE IDENTIFICAÇÃO, TERMO E ASSINATURAS */}
        <section className="print-break-avoid rounded-lg border border-slate-400 p-4">
          <div className="grid grid-cols-1 gap-x-5 gap-y-2 sm:grid-cols-12">
            <CampoLinha
              rotulo="Nome:"
              valor={pacienteNome}
              className="sm:col-span-7"
            />
            <CampoLinha
              rotulo="CPF:"
              valor={cpfFormatado}
              className="sm:col-span-5"
            />
          </div>

          <p className="mt-3 text-justify text-[11px] leading-relaxed text-slate-700">
            Estou ciente e de acordo com todas as informações acima
            relacionadas. Declaro de livre e espontânea vontade ter compreendido
            e estar de acordo com todos os itens deste termo de
            responsabilidade. As declarações acima são expressão de verdade não
            cabendo ao profissional responsabilidade por fatos omitidos ou
            falsos.
          </p>

          <div className="mt-8 grid grid-cols-1 gap-8 sm:grid-cols-2">
            <div className="text-center">
              <div className="mx-auto border-b border-slate-600" />
              <p className="mt-1.5 text-[11px] font-semibold text-slate-700">
                Assinatura do Cliente
              </p>
            </div>

            <div className="text-center">
              <div className="mx-auto border-b border-slate-600" />
              <p className="mt-1.5 text-[11px] font-semibold text-slate-700">
                Assinatura do Profissional
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-3 border-t border-slate-200 pt-3 sm:flex-row sm:items-baseline sm:justify-between">
            <CampoLinha
              rotulo="Cidade(UF):"
              valor={ficha?.cidade_uf}
              className="sm:w-72"
            />

            <div className="flex items-baseline gap-1.5 text-[12px]">
              <span className="font-semibold text-slate-800">Data:</span>
              <span className="min-w-[110px] border-b border-slate-400 px-2 text-center font-mono text-[11px] font-medium text-slate-900">
                {dataConsultaCurta ?? "____/____/____"}
              </span>
            </div>
          </div>

          {consultaUuid ? (
            <p className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
              <span>
                Documento clínico Verbis — Resolução CFM nº 2.454/2026 &amp; LGPD
              </span>
              <span className="font-mono">Ref.: {consultaUuid}</span>
            </p>
          ) : null}
        </section>
      </div>
    </article>
  );
}
