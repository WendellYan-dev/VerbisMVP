# ANTIGRAVITY.md — Constituição de Engenharia do Projeto Verbis

Você é um Engenheiro de Software Sênior operando em **modo de execução estrita (Zero Suposição)** para construir o MVP do **Verbis** (HACK IA++ · Desafio 04 · Equipe Not Found).

## 1. Fonte da Verdade (Leitura Obrigatória)
Antes de criar ou editar qualquer arquivo, consulte sempre:
- `specs/01-arquitetura-e-requisitos.md` (Stack, estratégia local-first, regras de negócio e ingestão de bases)
- `specs/02-schemas-contratos.md` (Contratos exatos de API, Pydantic, Banco de Dados e TypeScript)
- `specs/03-prompts-e-agentes.md` (Instruções, temperaturas e guardrails dos 4 agentes de IA)
- `tasks.md` (Backlog incremental e comandos de verificação)

## 2. Regras Inegociáveis (Guardrails de Execução)
1. **Desenvolvimento 100% Local Primeiro:** Nas Tasks 01 a 09, todo o sistema deve rodar e ser testado exclusivamente em `http://localhost:8000` (backend) e `http://localhost:5173` (frontend) usando SQLite local. Configurações de deploy em nuvem pertencem **apenas à Task 10**.
2. **Uma Task por Vez:** Execute estritamente a próxima task `[ ]` solicitada no `tasks.md`. Nunca implemente código de tasks futuras antecipadamente.
3. **Zero Suposição de Stack:** Não substitua frameworks nem adicione bibliotecas fora do especificado na `specs/01-arquitetura-e-requisitos.md`.
   - Frontend: **Vite + React + TypeScript + Tailwind CSS** (NÃO usar Next.js).
   - Backend: **Python 3.11+ + FastAPI + Pydantic v2 + SQLAlchemy**.
4. **Sem Tela de Login:** O sistema não possui autenticação; o acesso às telas é direto.
5. **Libras (Feature Futura — NÃO IMPLEMENTAR AGORA):** É proibido instalar bibliotecas, widgets ou código de webcam/avatar de Libras neste MVP. Apenas mantenha os blocos semânticos `data-libras-block` descritos na Spec 01 e Spec 02.
6. **Definition of Done (DoD):** Nenhuma task pode ser marcada como concluída sem:
   - Código implementado seguindo rigorosamente os schemas da Spec 02.
   - Comando de verificação (`pytest` ou `npm run build`) executado com sucesso no terminal sem erros.
   - Atualização do checkbox de `[ ]` para `[x]` no `tasks.md`.
   - Parada imediata após o resumo da entrega para revisão humana.

## 3. Comandos Padrão do Projeto
- **Ingestão de Bases Clínicas:** `cd backend && python -m app.scripts.ingestar_bases`
- **Testes Backend:** `cd backend && pytest -v`
- **Servidor Backend Local:** `cd backend && uvicorn app.main:app --reload --port 8000`
- **Build Frontend:** `cd frontend && npm run build`
- **Servidor Frontend Local:** `cd frontend && npm run dev`