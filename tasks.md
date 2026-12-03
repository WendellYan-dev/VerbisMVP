# Backlog Executável — MVP Verbis (Local First -> Deploy Final)

> **Instrução:** Execute UMA task por vez. Rode o comando de verificação antes de marcar `[x]` e pare para revisão.

## Fase 1: Desenvolvimento em Ambiente Local

- [x] **TASK 01 — Fundação do Backend Local**
  - **Escopo:** Criar `.env.example` (configurado para `localhost:8000`, `localhost:5173` e `sqlite:///./verbis.db`), `.gitignore`, diretórios `backend/app/data/raw/{pcdt,sigtap,tuss,roi_ans,nice}` com `.gitkeep`, `backend/requirements.txt`, `config.py`, `database.py`, `models.py`, `schemas.py` (conforme Spec 02), `main.py` (com CORS local e `GET /health`) e `backend/tests/test_health.py`.
  - **Verificação:** `cd backend && pytest tests/test_health.py -v`

- [x] **TASK 02 — Ingestão das Bases Baixadas & Busca FTS5**
  - **Escopo:** Implementar `backend/app/scripts/ingestar_bases.py` (varrendo `raw/` para `.pdf`, `.csv`, `.json`, `.txt` e populando SQLite FTS5 `indice_clinico.db`), `backend/app/services/rag_service.py`, `backend/app/data/consultas_simuladas.json` (3 casos clínicos) e `backend/tests/test_rag.py` (usando fixture temporária).
  - **Verificação:** `cd backend && pytest tests/test_rag.py -v`

- [x] **TASK 03 — Pipeline de Áudio (Groq) & Agente 1 Extrator (Gemini)**
  - **Escopo:** Implementar `transcricao_service.py` e `agente1_extrator.py` (conforme Spec 03) + testes unitários com mocks em `backend/tests/test_agente1.py` validando que campos ausentes retornam `"Não informado na consulta"` sem alucinação.
  - **Verificação:** `cd backend && pytest tests/test_agente1.py -v`

- [x] **TASK 04 — Agentes 2 (Lacunas), 3 (Sugestor RAG) e 4 (Auditor Guardrail)**
  - **Escopo:** Implementar `agente2_lacunas.py`, `agente3_sugestor.py` e `agente4_auditor.py` (conforme Spec 03) + testes em `backend/tests/test_agentes_auditoria.py` validando bloqueio por falta de fonte e bloqueio por conflito de alergia.
  - **Verificação:** `cd backend && pytest tests/test_agentes_auditoria.py -v`

- [x] **TASK 05 — Orquestrador Assíncrono & Rotas da API**
  - **Escopo:** Implementar `orquestrador_service.py` (executando Agentes 2 e 3 em paralelo com `asyncio.gather`) e `routers/consultas.py` (todas as rotas da Spec 02.1) + testes de integração em `backend/tests/test_rotas_consultas.py`.
  - **Verificação:** `cd backend && pytest -v`

- [x] **TASK 06 — Setup do Frontend Local (Vite + React + TypeScript)**
  - **Escopo:** Inicializar `frontend/` com Vite, React, TypeScript, Tailwind CSS, `react-router-dom` e `lucide-react`, criar `.env.example` (`VITE_API_URL=http://localhost:8000`), `src/types/consulta.ts` (espelhando Spec 02) e `src/services/api.ts`.
  - **Verificação:** `cd frontend && npm run build`

- [x] **TASK 07 — Tela de Consulta: Entrada (Consentimento, Gravação, Upload e Simulação)**
  - **Escopo:** Implementar a Etapa 1 da `ConsultaPage.tsx` com formulário de paciente + checkbox obrigatório de consentimento, gravador `MediaRecorder`, upload de áudio e os 3 botões de simulação em 1 clique conectados ao backend local.
  - **Verificação:** `cd frontend && npm run build`

- [x] **TASK 08 — Tela de Consulta: Revisão Médica (Human-in-the-Loop)**
  - **Escopo:** Implementar a Etapa 2 da `ConsultaPage.tsx` com transcrição diarizada colapsável, formulário editável da anamnese, painel de perguntas do Agente 2, cards de sugestões com badge da diretriz/código, painel transparente de bloqueios do Agente 4 e botão "Aprovar e Finalizar Consulta".
  - **Verificação:** `cd frontend && npm run build`

- [x] **TASK 09 — Página do Paciente, Impressão PDF & WhatsApp Gratuito**
  - **Escopo:** Implementar `PacienteDocumentoPage.tsx` (`/paciente/:uuid`) com os 4 blocos `data-libras-block` (preparados para feature futura, sem implementar Libras agora), aviso de expiração em 7 dias, botão "Salvar / Imprimir PDF" (`window.print()` + `@media print`) e botão "Enviar no WhatsApp" (`https://wa.me/...`).
  - **Verificação:** `cd frontend && npm run build`

  ## Fase 1.1: Melhorias Clínicas Interativas (Pré-Deploy)

- [x] **TASK 10 — Backend: Reavaliação Clínica Pós-Perguntas (Agentes 1, 3 e 4)**
  - **Escopo:** Atualizar `schemas.py` para suportar `PerguntaRespondida` (`pergunta`, `realizada`, `resposta`), criar endpoint `POST /api/consultas/{uuid}/reavaliar-lacunas` que incorpora as respostas do médico à anamnese e reexecuta os Agentes 3 e 4 (gerando novas sugestões de exames/medicamentos auditadas) + rota `GET /api/rag/sugerir-itens?q=...` para autocomplete na base clínica.
  - **Verificação:** `cd backend && pytest tests/test_reavaliacao_lacunas.py -v`

- [x] **TASK 11 — Frontend: Copiloto de Lacunas Interativo com Resposta Obrigatória**
  - **Escopo:** Na Etapa 2 da `ConsultaPage.tsx`, ao marcar uma pergunta do Agente 2 como _"Realizada"_, abrir campo de texto **obrigatório** para o médico descrever a resposta do paciente (bloqueando o avanço se estiver vazio) e exibir botão **"Reavaliar Conduta com Novas Respostas"** que atualiza a anamnese, exames e medicamentos sugeridos.
  - **Verificação:** `cd frontend && npm run build`

- [x] **TASK 12 — Frontend: Adição Manual e Autocomplete de Exames e Medicamentos**
  - **Escopo:** Na Etapa 2 da `ConsultaPage.tsx`, adicionar formulário interativo para o médico inserir livremente novos **Exames** ou **Medicamentos/Posologia** (com sugestões em tempo real vindas da base clínica `/api/rag/sugerir-itens` ou texto livre), marcando-os com badge `"ADICIONADO PELO MÉDICO"` e sincronizando automaticamente com o documento final do paciente.
  - **Verificação:** `cd frontend && npm run build`

- [x] **TASK 13 — Investigação e Correção do Botão "Nova Consulta" (Retorno para `/`)**
  - **Escopo:** Investigar a causa raiz do bug ao clicar no botão **"Nova Consulta"** na tela `/consulta` ou `/consulta/:uuid` (analisando `ConsultaPage.tsx`, `HeaderVerbis.tsx` e `App.tsx`, como conflitos entre `navigate("/")`, `useParams()` / `useEffect` recarregando a consulta anterior ou estados locais não resetados) e corrigir o fluxo para limpar todo o estado da sessão e retornar de forma limpa para a tela inicial `http://localhost:5173/`.
  - **Verificação:** `cd frontend && npm run build` e teste manual clicando em "Nova Consulta" a partir de `/consulta/:uuid` confirmando o retorno imediato para `/`.

- [x] **TASK 14 — Melhoria do PDF Final (`/paciente/:uuid`) e Geração de PDF na Tela do Médico (`/consulta/:uuid`)**
  - **Escopo:** Aprimorar o layout, hierarquia tipográfica e estilos de impressão (`@media print` + `window.print()`) na página pública `PacienteDocumentoPage.tsx` (`/paciente/:uuid`) — criando um documento clínico limpo com cabeçalho institucional Verbis, dados do paciente, data/validade de 7 dias, blocos organizados (resumo, orientações, exames solicitados e prescrição aprovada) e ocultação total de botões/elementos de navegação na folha impressa — e adicionar também o botão **"Gerar / Imprimir PDF"** na tela do médico (`ConsultaPage.tsx` em `/consulta/:uuid`) utilizando o mesmo componente/layout padronizado de documento clínico.
  - **Verificação:** `cd frontend && npm run build`

- [x] **TASK 15 — Backend: Listagem Paginada de Consultas e Busca por Nome ou CPF**
  - **Escopo:** Adicionar suporte a `paciente_cpf` (normalizado em 11 dígitos, opcional/compatível com registros antigos e migração segura da tabela `consultas`) em `models.py`, `schemas.py` e nas rotas de criação (`processar-audio` e `processar-simulacao`). Atualizar `GET /api/consultas` para retornar resposta paginada (`items`, `total`, `page`, `per_page`, `total_pages`) ordenada da mais recente para a mais antiga (`criado_em DESC, id DESC`) com filtro opcional `q` (buscando por nome parcial case-insensitive ou dígitos do CPF), e criar endpoint dedicado `GET /api/consultas/buscar` (`?cpf=...` ou `?nome=...`) para retornar todas as consultas vinculadas a um mesmo paciente ordenadas pela mais recente + testes de integração em `backend/tests/test_rotas_consultas.py`.
  - **Verificação:** `cd backend && pytest -v`

- [x] **TASK 16 — Frontend: Tela Dedicada de Histórico de Consultas Paginado com Busca por Nome ou CPF**
  - **Escopo:** Substituir a sidebar/drawer de histórico em `HeaderVerbis.tsx` por navegação direta para uma tela dedicada `HistoricoConsultasPage.tsx` (`/historico`, seguindo as skills `verbis-frontend-ui` e `frontend-design` com responsividade total mobile/tablet/desktop). Incluir campo de CPF com máscara `000.000.000-00` na Etapa 1 de `ConsultaPage.tsx`, conectar `api.ts` e `types/consulta.ts` aos novos endpoints paginados e de busca do backend, e construir na tela `/historico` um campo de pesquisa unificado por **Nome ou CPF** (com debounce), listagem ordenada das consultas mais recentes com status, queixa principal, CPF formatado, ações para abrir revisão (`/consulta/:uuid`) ou documento do paciente (`/paciente/:uuid`), e controles completos de paginação (`Anterior`, indicador de página/total e `Próxima`).
  - **Verificação:** `cd frontend && npm run build`

- [x] **TASK 17 — Backend: Reorquestração dos Provedores LLM (Groq Primário & Circuit Breaker de Cota)**
  - **Escopo:** Alterar `config.py`, `.env.example` e `llm_service.py` para definir a cascata **Groq** (`openai/gpt-oss-120b` → `openai/gpt-oss-20b` → `qwen/qwen3.8-27b`) como provedor **primário** por padrão (`LLM_PRIMARY_PROVIDER="groq"`), mantendo o **Gemini** apenas como fallback secundário. Implementar um *circuit breaker* em memória com cooldown automático quando qualquer provedor retornar `429 RESOURCE_EXHAUSTED` (cota diária esgotada), evitando retentativas repetidas com `sleep` a cada agente. Elevar o teto de `max_tokens` nos modelos de fallback (mínimo `4096`–`8192`) para suportar saídas clínicas detalhadas sem truncamento + atualizar testes em `backend/tests/`.
  - **Verificação:** `cd backend && pytest -v`
  - **Atualização (03/12/2026):** robustez para a apresentação após um 500 em `processar-audio` (Groq sem cota por minuto + Gemini em alta demanda). O cooldown agora segue o prazo informado pelo provedor (limites por minuto liberam em segundos; 300 s só quando não há prazo), o 413 "Request too large" pula o modelo sem travá-lo, não existe mais o bloqueio global da Groq, entram modelos de reserva (`gemini-3.6-flash`, `gemini-3.5-flash-lite` e `llama-3.3-70b-versatile`), a transcrição usa `whisper-large-v3` como reserva do turbo, a cadeia aguarda a liberação por até `LLM_ESPERA_MAXIMA_SEGUNDOS` e, esgotada, responde 503 com orientação (o frontend mantém o áudio e oferece "Processar novamente"). Testes em `backend/tests/test_resiliencia_ia.py`.

- [x] **TASK 18 — Backend: Enriquecimento e Detalhamento Completo da Saída dos Agentes**
  - **Escopo:** Refinar os prompts e regras de geração em `agente1_extrator.py`, `agente2_lacunas.py`, `agente3_sugestor.py` e `orquestrador_service.py` para eliminar saídas telegráficas ou excessivamente resumidas, preservando **100% de fidelidade aos fatos ditos e às evidências RAG** (zero alucinação): (1) **Agente 1:** gerar HDA narrativa completa e cronológica (início, localização, irradiação, intensidade, fatores de melhora/piora, sintomas associados e negativas pertinentes explicitamente relatadas), detalhamento completo de medicamentos em uso com dose/frequência, alergias com reação descrita, antecedentes e hábitos; (2) **Agente 2:** expandir `motivo` explicando o impacto diagnóstico/terapêutico de cada pergunta sugerida; (3) **Agente 3:** gerar justificativas clínicas completas correlacionando o quadro às diretrizes e incluir posologia/orientações de uso detalhadas sempre que constarem nos trechos recuperados do PCDT/SIGTAP/TUSS; (4) **Orquestrador (`DocumentoPaciente`):** gerar `resumo_clinico` e `orientacoes_paciente` completos, estruturados e claros para o paciente, incluindo sinais de alerta para retorno imediato + testes validando completude da saída.
  - **Verificação:** `cd backend && pytest -v`

- [x] **TASK 19 — Padronização Visual das Fontes Clínicas (PCDT, SIGTAP, TUSS, ROI) e Códigos Médicos Oficiais**
  - **Escopo:** Centralizar normalizador de metadados clínicos (`normalizar_metadados_clinicos`) em `rag_service.py` e `ingestar_bases.py` para exibir apenas siglas oficiais (`PCDT`, `SIGTAP`, `TUSS`, `ROI`, `NICE`) e códigos médicos oficiais (CID-10, SIGTAP, TUSS, DUT, RN 465/2021 ou fallback clínico limpo, nunca linhas/páginas de Excel), reindexar `indice_clinico.db`, atualizar autocomplete (`GET /api/rag/sugerir-itens`), Agente 3/4 e aplicar camada defensiva `normalizarExibicaoFonte` no frontend.
  - **Verificação:** `cd backend && pytest -v` e `cd frontend && npm run build`

- [x] **TASK 20 — Frontend: Cards Colapsáveis (Acordeão) na Etapa 2 da Revisão Médica (`/consulta/:uuid`)**
  - **Escopo:** Na Etapa 2 da `ConsultaPage.tsx` (seguindo as skills `verbis-frontend-ui` e `frontend-design`), configurar **todos** os cards de etapas da revisão médica (Áudio Complementar, Anamnese Estruturada, Copiloto de Lacunas do Agente 2, Sugestões Clínicas Auditadas, Bloqueios do Agente 4, Adição Manual de Condutas e Revisão do Documento do Paciente) para iniciarem **abertos por padrão**, com exceção de `Transcrição diarizada da consulta` (inicia fechada), exibindo no cabeçalho de cada card o ícone, título da etapa, resumo/contador informativo (ex.: quantidade de falas, sintomas/alergias, perguntas respondidas, sugestões selecionadas ou itens no documento) e um botão acessível de **Expandir / Recolher** (`min-h-[48px]`, `aria-expanded`), além de atalhos rápidos no topo para **"Expandir todos"** e **"Recolher todos"**, garantindo leitura limpa e zero poluição visual em celular, tablet e desktop.
  - **Verificação:** `cd frontend && npm run build`

- [x] **TASK 21 — Frontend: Botão de Retorno para Consulta (`/consulta/:uuid`) na Página do Paciente (`/paciente/:uuid`)**
  - **Escopo:** Adicionar na `PacienteDocumentoPage.tsx` (`/paciente/:uuid`, seguindo as skills `verbis-frontend-ui` e `frontend-design`) um botão acessível **"Voltar para Revisão da Consulta"** (`min-h-[48px]`, marcado com a classe `.no-print` para nunca aparecer na folha impressa/PDF) que navega diretamente de volta para `/consulta/${uuid}`, permitindo ao médico alternar rapidamente entre a visualização do documento do paciente e a tela de revisão da consulta.
  - **Verificação:** `cd frontend && npm run build`

- [x] **TASK 22 — Frontend: Barra de Ações Fixa no Rodapé da Tela para PDF e Aprovação (`ConsultaPage.tsx`)**
  - **Escopo:** Na Etapa 2 da `ConsultaPage.tsx` (seguindo as skills `verbis-frontend-ui` e `frontend-design`), remover os botões de ação (**"Gerar / Imprimir PDF"**, **"Aprovar e Finalizar Consulta"** / **"Atualizar Aprovação e Abrir Página"** e eventual botão de rascunho) do rodapé interno do card **"Revisão do Documento do Paciente & Aprovação Final"**, movendo-os para uma **barra fixa na parte inferior da viewport** (`fixed bottom-0 inset-x-0 z-30 no-print`) com fundo sólido/translúcido de alto contraste, borda superior e padding inferior compensatório no container da página para não encobrir os últimos cards, garantindo acesso imediato em qualquer ponto da rolagem no mobile, tablet e desktop.
  - **Verificação:** `cd frontend && npm run build`

- [x] **TASK 23 — Frontend: Posicionamento e Estado Inicial Responsivo do Card "Copiloto de lacunas clínicas"**
  - **Escopo:** Na Etapa 2 da `ConsultaPage.tsx` (seguindo as skills `verbis-frontend-ui` e `frontend-design`), ajustar o comportamento responsivo do card **"Copiloto de lacunas clínicas"**: (1) **Somente no mobile (`< lg` / abaixo de `1024px`):** renderizar o card logo **após** `"Transcrição diarizada da consulta"` (antes de `"Anamnese estruturada editável"`) e iniciá-lo **fechado por padrão**; (2) **No desktop (`>= lg` / `1024px+`):** manter o card intacto na coluna lateral direita exatamente onde já está, porém iniciando **aberto por padrão** (inclusive ao resetar para nova consulta), sem alterar o restante do layout desktop.
  - **Verificação:** `cd frontend && npm run build`

- [x] **TASK 24 — Backend: Flag Opcional de Acessibilidade em Libras e Transcrição em Tempo Real por Chunks**
  - **Escopo:** Adicionar a flag opcional `acessibilidade_libras: bool = False` em `ConsultaDB` (`models.py`, com migração idempotente `PRAGMA table_info(consultas)` em `database.py`), `schemas.py` (`ProcessarSimulacaoRequest`, `ConsultaResumoItem`, `ConsultaProcessadaResponse` e `DocumentoPacientePublicoResponse`) e `routers/consultas.py` (persistindo `acessibilidade_libras` em `processar-audio` e `processar-simulacao` e expondo em `GET /api/consultas/{uuid}/documento-paciente`). Criar endpoint rápido `POST /api/consultas/transcrever-tempo-real` (`multipart/form-data` com `audio` curto) usando Groq `whisper-large-v3-turbo` (`transcrever_audio` sem diarização nem pipeline dos 4 agentes) para transcrição contínua durante a gravação ao vivo + testes unitários e de integração em `backend/tests/test_rotas_consultas.py`.
  - **Verificação:** `cd backend && pytest -v`

- [x] **TASK 25 — Frontend: Seletor Opcional de Libras na Etapa 1 & Motor de Transcrição em Tempo Real**
  - **Escopo:** Na Etapa 1 de `ConsultaPage.tsx` (seguindo as skills `verbis-frontend-ui` e `frontend-design`), adicionar ao lado/abaixo do card de consentimento LGPD um card de seleção opcional **"Atendimento com Acessibilidade em Libras (Transcrição ao Vivo + Avatar VLibras)"** (`acessibilidadeLibras`, iniciando `false` por padrão e resetado em `resetarEstadoConsulta()`, enviando `acessibilidade_libras` para `processarAudio` e `processarSimulacao`). Quando `acessibilidadeLibras === true` e o médico iniciar a gravação ao vivo, ativar o motor híbrido de transcrição em tempo real: captura instantânea via Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition` em `pt-BR`) com fallback/refinamento periódico por chunks de áudio enviados a `POST /api/consultas/transcrever-tempo-real`, exibindo um painel de legendas ao vivo de alta legibilidade (`aria-live="polite"`) durante a consulta sem interromper a gravação completa do `MediaRecorder` para o pipeline final.
  - **Verificação:** `cd frontend && npm run build`

- [x] **TASK 26 — Frontend: Integração Condicional do Avatar VLibras (Consulta ao Vivo & Página do Paciente)**
  - **Escopo:** Criar componente singleton `VLibrasController.tsx` (seguindo as skills `verbis-frontend-ui` e `frontend-design`, marcado com `.no-print`) que injeta e inicializa dinamicamente o script oficial `https://vlibras.gov.br/app/vlibras-plugin.js` (`new window.VLibras.Widget('https://vlibras.gov.br/app')`) **exclusivamente** quando `ativo === true`, ocultando/desativando o widget quando `ativo === false` para não aparecer em consultas comuns. Integrar `VLibrasController` em dois fluxos condicionais: (1) **Na `ConsultaPage.tsx` (Etapa 1):** ativo apenas quando `acessibilidadeLibras === true`, enviando automaticamente cada nova frase transcrita em tempo real (e permitindo clicar em qualquer frase do histórico ao vivo) para o avatar VLibras sinalizar ao paciente durante o atendimento; (2) **Na `PacienteDocumentoPage.tsx` (`/paciente/:uuid`):** ativo apenas quando `documento.acessibilidade_libras === true`, conectando os 4 blocos `data-libras-block` (`resumo-clinico`, `orientacoes-paciente`, `exames-solicitados`, `prescricao-aprovada`) com botões acessíveis **"Ouvir / Ver em Libras"** (`.no-print`) que disparam a tradução do respectivo bloco no avatar VLibras.
  - **Verificação:** `cd frontend && npm run build`

- [x] **TASK 27 — Backend: Interpretação Multimodal de Sinais em Libras (Paciente -> Médico) & Mesclagem na Anamnese**
  - **Escopo:** Criar serviço `libras_vision_service.py` e endpoint `POST /api/consultas/interpretar-libras` (declarado antes de `/{uuid}`) que recebe uma sequência curta de frames JPEG em base64 capturados da câmera do paciente + a última fala do médico (contexto conversacional), utilizando modelo multimodal (Groq Vision `meta-llama/llama-4-scout-17b-16e-instruct` como primário com circuit breaker + Gemini Vision como fallback) instruído a traduzir para Português **apenas** sinais claros de Libras (gestos manuais, apontamento anatômico de dor, sinais clínicos, expressões não-manuais de negação/afirmação/intensidade e datilologia), retornando `{"texto": "", "sinal_detectado": false}` quando o paciente estiver em repouso ou o gesto for ambíguo (zero alucinação e zero armazenamento de imagens em disco). Atualizar `POST /api/consultas/processar-audio` e `orquestrador_service.py` para aceitar `transcricao_libras_paciente: Optional[str] = Form(None)` e consolidar na transcrição diarizada os turnos `[MÉDICO]` (voz) e `[PACIENTE]` (sinais em Libras transcritos) antes de executar os Agentes 1, 2, 3 e 4 + testes unitários e de integração em `backend/tests/test_interpretar_libras.py`.
  - **Verificação:** `cd backend && pytest -v`
  - **Atualização (03/12/2026):** a interpretação por modelos de IA (Groq Vision/Gemini), o endpoint `POST /api/consultas/interpretar-libras` e o `libras_vision_service.py` foram removidos a pedido. O backend só recebe o texto já reconhecido em `transcricao_libras_paciente` e o consolida na transcrição diarizada (testes em `backend/tests/test_libras_consolidacao.py`).

- [x] **TASK 28 — Frontend: Capturador de Câmera e Detecção de Sinais em Libras em Tempo Real (`CapturadorLibrasPaciente.tsx`)**
  - **Escopo:** Criar componente `CapturadorLibrasPaciente.tsx` (seguindo as skills `verbis-frontend-ui` e `frontend-design`, marcado com `.no-print`) ativado **somente** quando `acessibilidadeLibras === true` durante o atendimento ao vivo na Etapa 1 de `ConsultaPage.tsx`: (1) exibe preview espelhado e acessível da webcam do paciente (com seletor de câmera frontal/externa e botão de pausar/retomar vídeo); (2) executa detecção local contínua de atividade de sinalização (usando `@mediapipe/tasks-vision` `HandLandmarker` com overlay visual discreto das mãos ou fallback leve por variação de movimento em `<canvas>` offscreen) para identificar quando o paciente ergue as mãos para sinalizar e quando finaliza o gesto; (3) ao concluir cada sequência de sinalização, envia automaticamente a rajada de 3 a 4 frames comprimidos junto com a última pergunta do médico para `POST /api/consultas/interpretar-libras` (`api.ts`), exibindo indicadores visuais claros (`"Aguardando sinais..."`, `"Captando sinais em Libras..."`, `"Traduzindo para o médico..."`) e encerrando imediatamente o `MediaStream` da câmera ao parar a consulta ou clicar em `"Nova Consulta"`.
  - **Verificação:** `cd frontend && npm run build`
  - **Atualização (03/12/2026):** o reconhecimento agora é 100% local no navegador com MediaPipe Hand Landmarker (carregado de CDN): letras paradas do alfabeto manual (todas exceto H, J, K, X, Y, Z e Ç) e os sinais SIM e NÃO, sem enviar imagens nem usar chaves de API (`frontend/src/libras/`).

- [x] **TASK 29 — Frontend: Painel de Diálogo Bidirecional ao Vivo (Médico ↔ Paciente Surdo) & Envio para Anamnese**
  - **Escopo:** Na Etapa 1 de `ConsultaPage.tsx` (seguindo as skills `verbis-frontend-ui` e `frontend-design`), quando `acessibilidadeLibras === true`, evoluir o painel ao vivo para uma linha do tempo **Bidirecional em Tempo Real** integrando os dois canais: (1) **Canal Médico -> Paciente:** voz do médico transcrita em `[MÉDICO]` e enviada automaticamente para o avatar VLibras sinalizar; (2) **Canal Paciente -> Médico:** sinais captados pela câmera e transcritos em `[PACIENTE (Libras)]` em destaque de alto contraste para o médico ler instantaneamente durante a consulta, com botão discreto para o médico ajustar/corrigir o texto transcrito caso necessário e opção opcional de leitura em voz alta (`window.speechSynthesis` em `pt-BR`). Ao clicar em encerrar/processar a consulta, enviar todo o histórico consolidado de respostas em Libras (`transcricao_libras_paciente`) junto com o áudio gravado do médico para `processarAudio`, garantindo que as respostas do paciente surdo alimentem integralmente a Anamnese Estruturada, o Copiloto de Lacunas, as Sugestões Clínicas e a Ficha A4 final.
  - **Verificação:** `cd frontend && npm run build`

## Fase 2: Deploy em Nuvem Gratuita (Somente após aprovação local)

- [x] **TASK 30 — Preparação de Produção (Docker, Vercel e PostgreSQL)**
  - **Escopo:** Criar `backend/Dockerfile`, `frontend/vercel.json`, configurar `ALLOWED_ORIGINS` para domínio Vercel e documentar o passo a passo de deploy gratuito (Supabase/Neon + Render/Koyeb + Vercel).
  - **Verificação:** `cd backend && pytest -v` e `cd frontend && npm run build`
