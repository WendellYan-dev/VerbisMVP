# Spec 03 — Especificação Técnica dos 4 Agentes e RAG

## 1. Serviço de Transcrição e Diarização (`transcricao_service.py`)
- **Transcrição:** Enviar áudio para Groq (`whisper-large-v3-turbo`) com `language="pt"` e `prompt="Consulta médica ambulatorial no Brasil. Termos clínicos, sintomas, medicamentos, alergias e exames."`.
- **Diarização:** Passar o texto transcrito ao `gemini-2.5-flash` (`temperature=0.0`) com Structured Output retornando `TranscricaoDiarizada`, separando quem faz perguntas clínicas (`MEDICO`) e quem relata sintomas (`PACIENTE`).

## 2. Serviço RAG Local (`rag_service.py` e `ingestar_bases.py`)
- **Indexação (`ingestar_bases.py`):**
  - Lê todos os arquivos em `backend/app/data/raw/{pcdt,sigtap,tuss,roi_ans,nice}`.
  - `.pdf`: extrai texto página a página via `pypdf`, quebrando em chunks de ~800 caracteres com overlap de 150.
  - `.csv`, `.json`, `.txt`: extrai linhas/registros estruturados.
  - Persiste em SQLite FTS5 (`indice_clinico.db`) na tabela virtual `documentos_fts(fonte, arquivo, referencia, conteudo)`.
- **Busca (`buscar_evidencias(termos: list[str], limite: int = 8)`):**
  - Consulta o índice FTS5 e retorna os trechos mais relevantes com `fonte`, `arquivo`, `referencia` e `conteudo`.
  - Se o índice ainda estiver vazio (nenhum arquivo colocado em `raw/`), retorna lista vazia sem quebrar o sistema.

## 3. Especificação dos 4 Agentes (Todos via `gemini-2.5-flash` + Structured Output)

### Agente 1 — Extrator de Anamnese (`agente1_extrator.py`)
- **Configuração:** `temperature=0.0`.
- **System Prompt:** Você é um escriba médico rigoroso. Extraia APENAS fatos explicitamente ditos na transcrição diarizada. Descarte conversas sociais. É terminantemente proibido inferir ou inventar informações. Se um campo (`antecedentes`, `medicamentos_em_uso`, `habitos`, `hda`) não foi mencionado, preencha exatamente com `"Não informado na consulta"`. Se nenhuma alergia foi citada, retorne `alergias: []`.

### Agente 2 — Detector de Lacunas (`agente2_lacunas.py`)
- **Configuração:** `temperature=0.2`. Executa em paralelo com o Agente 3.
- **System Prompt:** Você é um preceptor clínico. Analise a anamnese estruturada e identifique até 4 respostas vagas do paciente ou perguntas semiológicas essenciais esquecidas para a queixa principal. Classifique cada pergunta com prioridade `ALTA` ou `MEDIA` e explique o motivo em 1 frase curta.

### Agente 3 — Sugestor Clínico Baseado em Evidências (`agente3_sugestor.py`)
- **Configuração:** `temperature=0.1`. Executa em paralelo com o Agente 2.
- **Entrada:** Anamnese JSON + Trechos recuperados pelo `rag_service.py`.
- **System Prompt:** Sugira exames complementares, medicamentos ou orientações pertinentes ao quadro. Regra obrigatória: você SÓ PODE sugerir itens fundamentados nos trechos fornecidos no contexto RAG, copiando exatamente `fonte_diretriz`, `codigo_referencia` e `trecho_comprobatorio`. Se não houver evidência no contexto fornecido, não invente código.

### Agente 4 — Auditor de Conformidade e Guardrail (`agente4_auditor.py`)
- **Configuração:** `temperature=0.0`.
- **Lógica Determinística + LLM:**
  1. **Checagem de Fonte (RAG):** Verifica se o `trecho_comprobatorio` e `codigo_referencia` de cada sugestão do Agente 3 realmente existem nos trechos recuperados do `indice_clinico.db`. Se não existirem ou se o contexto RAG estiver vazio, bloqueia o item (`"BLOQUEADO PELO AGENTE 4: Sugestão sem lastro documental nas bases oficiais indexadas."`).
  2. **Checagem de Alergia:** Cruza o nome/princípio ativo de cada medicamento sugerido contra a lista `alergias` extraída pelo Agente 1. Se houver conflito (ex.: alergia a Dipirona e sugestão de Dipirona), move para `sugestoes_bloqueadas` com alerta explícito.
  3. **Auditoria de Alucinação na Anamnese:** Confirma que `alergias` e `medicamentos_em_uso` possuem respaldo literal na `transcricao_completa`.