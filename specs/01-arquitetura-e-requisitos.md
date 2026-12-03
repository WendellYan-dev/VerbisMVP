# Spec 01 — Arquitetura, Stack e Requisitos do MVP (Verbis)

## 1. Visão Geral e Estratégia de Ambiente
O **Verbis** acompanha consultas médicas ambulatoriais por áudio, transcreve o diálogo com separação de vozes (`[MEDICO]` e `[PACIENTE]`), estrutura a anamnese sem inventar dados, aponta perguntas esquecidas, sugere exames/condutas fundamentados em bases clínicas oficiais baixadas pela equipe e audita cada sugestão antes da revisão médica e envio gratuito ao WhatsApp do paciente.

- **Fase Local (Tasks 01 a 09):**
  - Backend: `http://localhost:8000`
  - Frontend: `http://localhost:5173`
  - Banco transacional: SQLite local (`sqlite:///./verbis.db`) via SQLAlchemy (`DATABASE_URL`).
  - Banco de conhecimento clínico (RAG): SQLite FTS5 local (`backend/app/data/indice_clinico.db`).
- **Fase Nuvem (Task 10 — Somente após validação local completa):**
  - Preparação para Vercel (Frontend), Render/Koyeb (Backend) e PostgreSQL gratuito no Supabase/Neon (via `DATABASE_URL`).

## 2. Stack Tecnológica Fixa
- **Backend:** Python 3.11+, `fastapi`, `uvicorn`, `pydantic>=2.0`, `sqlalchemy`, `python-multipart`, `pypdf`, `groq`, `google-genai`, `python-dotenv`, `pytest`, `httpx`.
- **Frontend:** `vite`, `react`, `typescript`, `tailwindcss`, `react-router-dom`, `lucide-react`.
- **Modelos de IA:**
  - Speech-to-Text (STT): Groq API — modelo `whisper-large-v3-turbo` (`GROQ_API_KEY`).
  - Agentes 1 a 4: Google Gemini API — modelo `gemini-2.5-flash` (`GEMINI_API_KEY`) via SDK `google-genai` com Structured Outputs.

## 3. Estrutura Exata de Diretórios
```text
verbis/
├── ANTIGRAVITY.md
├── tasks.md
├── .env.example
├── .gitignore
├── specs/
│   ├── 01-arquitetura-e-requisitos.md
│   ├── 02-schemas-contratos.md
│   └── 03-prompts-e-agentes.md
├── backend/
│   ├── requirements.txt
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── database.py
│   │   ├── models.py
│   │   ├── schemas.py
│   │   ├── data/
│   │   │   ├── raw/
│   │   │   │   ├── pcdt/
│   │   │   │   ├── sigtap/
│   │   │   │   ├── tuss/
│   │   │   │   ├── roi_ans/
│   │   │   │   └── nice/
│   │   │   └── consultas_simuladas.json
│   │   ├── scripts/
│   │   │   └── ingestar_bases.py
│   │   ├── services/
│   │   │   ├── transcricao_service.py
│   │   │   ├── rag_service.py
│   │   │   └── orquestrador_service.py
│   │   ├── agents/
│   │   │   ├── agente1_extrator.py
│   │   │   ├── agente2_lacunas.py
│   │   │   ├── agente3_sugestor.py
│   │   │   └── agente4_auditor.py
│   │   └── routers/
│   │       └── consultas.py
│   └── tests/
│       └── fixtures/
└── frontend/
    ├── package.json
    └── src/
        ├── types/consulta.ts
        ├── services/api.ts
        ├── components/
        └── pages/
            ├── ConsultaPage.tsx
            └── PacienteDocumentoPage.tsx