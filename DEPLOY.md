# Deploy do Verbis (gratuito)

Arquitetura em produção:

| Parte | Serviço | O que roda |
|---|---|---|
| Banco transacional | Neon (ou Supabase) PostgreSQL | Consultas, rascunhos e documentos do paciente |
| Backend | Render (Docker, plano Free) | FastAPI + índice clínico FTS5 embutido na imagem |
| Frontend | Vercel | Build estático do Vite (React) |

O índice clínico (`indice_clinico.db`) não vai para o banco: ele é gerado durante o build da imagem a partir das planilhas oficiais em `backend/app/data/raw/` (versionadas no Git). Se elas faltarem, o build falha de propósito.

## 1. Banco PostgreSQL

**Neon (recomendado)**

1. Em [neon.tech](https://neon.tech), crie um projeto (região **AWS US East 1 – N. Virginia**, a mesma do backend).
2. Em **Connect**, copie a connection string. Ela tem o formato `postgresql://usuario:senha@ep-xxxx.us-east-1.aws.neon.tech/neondb?sslmode=require`.

**Supabase (alternativa)**

1. Em **Project Settings > Database > Connection string**, copie a URI do **Session pooler** (IPv4).
2. Substitua `[YOUR-PASSWORD]` pela senha do banco.

As tabelas são criadas sozinhas na primeira subida do backend (`init_db`). Não cole a connection string em arquivos do repositório nem no chat: ela vai direto no painel do Render.

## 2. Backend no Render

O arquivo `render.yaml` na raiz já descreve o serviço (Docker, plano Free, região Virginia, health check em `/health`).

1. Envie o código para o GitHub (`git push`).
2. No Render: **New > Blueprint**, conecte o GitHub e escolha o repositório.
3. Preencha as variáveis pedidas na criação:
   - `DATABASE_URL`: a connection string do passo 1.
   - `GROQ_API_KEY` e `GEMINI_API_KEY`: suas chaves.
   - `ALLOWED_ORIGINS`: a URL da Vercel. Se ainda não souber, use `https://verbis.vercel.app` e corrija no passo 4.
4. Clique em **Apply**. O primeiro build leva alguns minutos (instala dependências e gera o índice clínico).
5. Anote a URL pública, por exemplo `https://verbis-api.onrender.com`, e confira `https://verbis-api.onrender.com/health`.

Sem Blueprint: **New > Web Service**, escolha o repositório, **Root Directory** `backend`, **Language** Docker, **Health Check Path** `/health` e cadastre as mesmas variáveis.

Koyeb ou Railway também funcionam com o mesmo `backend/Dockerfile`: aponte para a pasta `backend` e cadastre as variáveis abaixo. A porta vem da variável `PORT` que a plataforma injeta.

## 3. Frontend na Vercel

1. Na Vercel: **Add New > Project** e importe o repositório.
2. **Root Directory**: `frontend`. O preset **Vite** é detectado sozinho (build `npm run build`, saída `dist`).
3. Em **Environment Variables**, crie `VITE_API_URL` com a URL do backend, sem barra no final.
4. Clique em **Deploy** e anote a URL, por exemplo `https://verbis.vercel.app`.

O `frontend/vercel.json` redireciona todas as rotas para o `index.html`, então `/consulta/:uuid`, `/paciente/:uuid` e `/historico` abrem direto, inclusive ao recarregar a página. Como o Vite embute `VITE_API_URL` no build, mudar essa variável exige um novo deploy.

## 4. Configuração cruzada

1. No Render, em **Environment**, ajuste `ALLOWED_ORIGINS` para a URL exata da Vercel (sem barra final). Para liberar mais de um domínio, separe por vírgula.
2. Salve: o Render faz um novo deploy sozinho.

## 5. Validação em produção

1. `GET <URL_BACKEND>/health` deve responder HTTP 200 com `"banco": "conectado"` e `"banco_tipo": "postgresql"`. Se aparecer `"sqlite"`, a `DATABASE_URL` não foi aplicada.
2. `<URL_BACKEND>/docs` abre a documentação interativa da API.
3. Abra `<URL_FRONTEND>`, preencha o paciente e processe um caso simulado até a tela de revisão médica.
4. Recarregue a página da consulta (`/consulta/:uuid`) para confirmar as rotas da SPA.

## Variáveis de ambiente

**Backend (Render, Koyeb ou Railway)**

| Variável | Obrigatória | Exemplo | Observação |
|---|---|---|---|
| `DATABASE_URL` | Sim | `postgresql://...?sslmode=require` | Neon/Supabase; `postgres://` também é aceito |
| `GROQ_API_KEY` | Sim | `gsk_...` | Transcrição (Whisper) e cadeia principal de IA |
| `GEMINI_API_KEY` | Recomendada | `AIza...` | Reserva quando a Groq atinge o limite |
| `ALLOWED_ORIGINS` | Sim | `https://verbis.vercel.app` | Vírgula entre domínios, sem barra final |
| `LLM_PRIMARY_PROVIDER` | Não | `groq` | `groq` (padrão) ou `gemini` |
| `AMBIENTE` | Não | `producao` | Aparece no `/health` |
| `PORT` | Automática | | Injetada pela plataforma |

Opcionais, com padrão no código: `GEMINI_MODEL`, `GROQ_LLM_MODEL`, `GEMINI_FALLBACK_MODELS`, `GROQ_RESERVA_MODELS`, `LLM_CIRCUIT_BREAKER_COOLDOWN_SEGUNDOS` e `LLM_ESPERA_MAXIMA_SEGUNDOS` (veja `.env.example`).

**Frontend (Vercel)**

| Variável | Obrigatória | Exemplo |
|---|---|---|
| `VITE_API_URL` | Sim | `https://verbis-api.onrender.com` |

## Testar a imagem localmente (opcional)

```bash
cd backend
docker build -t verbis-api .
docker run --rm -p 8000:8000 --env-file ../.env verbis-api
```

## Antes da apresentação

- O plano Free do Render desliga o backend após 15 minutos sem acesso e leva cerca de 1 minuto para voltar. Abra `/health` alguns minutos antes de apresentar.
- Evite rodar muitas consultas de teste logo antes: o plano gratuito da Groq tem limite diário por modelo; se ele acabar, a cadeia usa o Gemini e pode demorar mais.
- As chaves ficam só nos painéis do Render e da Vercel e no `.env` local, que está no `.gitignore`.
