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

- [ ] **TASK 04 — Agentes 2 (Lacunas), 3 (Sugestor RAG) e 4 (Auditor Guardrail)**
  - **Escopo:** Implementar `agente2_lacunas.py`, `agente3_sugestor.py` e `agente4_auditor.py` (conforme Spec 03) + testes em `backend/tests/test_agentes_auditoria.py` validando bloqueio por falta de fonte e bloqueio por conflito de alergia.
  - **Verificação:** `cd backend && pytest tests/test_agentes_auditoria.py -v`

- [ ] **TASK 05 — Orquestrador Assíncrono & Rotas da API**
  - **Escopo:** Implementar `orquestrador_service.py` (executando Agentes 2 e 3 em paralelo com `asyncio.gather`) e `routers/consultas.py` (todas as rotas da Spec 02.1) + testes de integração em `backend/tests/test_rotas_consultas.py`.
  - **Verificação:** `cd backend && pytest -v`

- [ ] **TASK 06 — Setup do Frontend Local (Vite + React + TypeScript)**
  - **Escopo:** Inicializar `frontend/` com Vite, React, TypeScript, Tailwind CSS, `react-router-dom` e `lucide-react`, criar `.env.example` (`VITE_API_URL=http://localhost:8000`), `src/types/consulta.ts` (espelhando Spec 02) e `src/services/api.ts`.
  - **Verificação:** `cd frontend && npm run build`

- [ ] **TASK 07 — Tela de Consulta: Entrada (Consentimento, Gravação, Upload e Simulação)**
  - **Escopo:** Implementar a Etapa 1 da `ConsultaPage.tsx` com formulário de paciente + checkbox obrigatório de consentimento, gravador `MediaRecorder`, upload de áudio e os 3 botões de simulação em 1 clique conectados ao backend local.
  - **Verificação:** `cd frontend && npm run build`

- [ ] **TASK 08 — Tela de Consulta: Revisão Médica (Human-in-the-Loop)**
  - **Escopo:** Implementar a Etapa 2 da `ConsultaPage.tsx` com transcrição diarizada colapsável, formulário editável da anamnese, painel de perguntas do Agente 2, cards de sugestões com badge da diretriz/código, painel transparente de bloqueios do Agente 4 e botão "Aprovar e Finalizar Consulta".
  - **Verificação:** `cd frontend && npm run build`

- [ ] **TASK 09 — Página do Paciente, Impressão PDF & WhatsApp Gratuito**
  - **Escopo:** Implementar `PacienteDocumentoPage.tsx` (`/paciente/:uuid`) com os 4 blocos `data-libras-block` (preparados para feature futura, sem implementar Libras agora), aviso de expiração em 7 dias, botão "Salvar / Imprimir PDF" (`window.print()` + `@media print`) e botão "Enviar no WhatsApp" (`https://wa.me/...`).
  - **Verificação:** `cd frontend && npm run build`

## Fase 2: Deploy em Nuvem Gratuita (Somente após aprovação local)
- [ ] **TASK 10 — Preparação de Produção (Docker, Vercel e PostgreSQL)**
  - **Escopo:** Criar `backend/Dockerfile`, `frontend/vercel.json`, configurar `ALLOWED_ORIGINS` para domínio Vercel e documentar o passo a passo de deploy gratuito (Supabase/Neon + Render/Koyeb + Vercel).
  - **Verificação:** `cd backend && pytest -v` e `cd frontend && npm run build`