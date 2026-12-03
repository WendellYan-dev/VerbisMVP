# Backend Verbis (FastAPI) para Render, Koyeb ou Railway.
# Build a partir de backend/:  docker build -t verbis-api .
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Dependências primeiro para reaproveitar o cache de camadas
COPY requirements.txt .
RUN pip install -r requirements.txt

# Código, bases clínicas brutas (app/data/raw) e casos simulados
COPY . .

# Embute o índice clínico FTS5 (app/data/indice_clinico.db) já pronto na imagem
# e interrompe o build se ele sair vazio (bases brutas ausentes no repositório).
RUN python -m app.scripts.ingestar_bases \
    && python -c "import sqlite3; total = sqlite3.connect('app/data/indice_clinico.db').execute('SELECT COUNT(*) FROM documentos_fts').fetchone()[0]; assert total > 0, 'Indice clinico vazio: confira app/data/raw'; print(f'Indice clinico: {total} trechos')"

# Executa sem privilégios de root
RUN useradd --create-home --uid 10001 verbis \
    && chown -R verbis:verbis /app
USER verbis

EXPOSE 8000

# A plataforma injeta PORT; localmente vale 8000. Os cabeçalhos do proxy
# mantêm o HTTPS da plataforma em redirecionamentos.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
