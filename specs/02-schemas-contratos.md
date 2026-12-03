# Spec 02 — Contratos de Dados, Banco e Endpoints

## 1. Endpoints da API REST (`backend/app/routers/consultas.py`)
1. `GET /health`
   - Resposta `200 OK`: `{"status": "ok", "ambiente": "local"}`
2. `GET /api/consultas/simulacoes`
   - Retorna a lista dos 3 casos de demonstração disponíveis em `consultas_simuladas.json`.
3. `POST /api/consultas/processar-audio` (`multipart/form-data`)
   - Campos: `paciente_nome` (str), `paciente_whatsapp` (str), `consentimento_lgpd` (bool), `audio` (UploadFile).
   - Retorna: `ConsultaProcessadaResponse` (`201 Created`).
4. `POST /api/consultas/processar-simulacao` (`application/json`)
   - Body: `{"paciente_nome": str, "paciente_whatsapp": str, "consentimento_lgpd": bool, "caso_id": str}`
   - Retorna: `ConsultaProcessadaResponse` (`201 Created`).
5. `GET /api/consultas/{uuid}`
   - Retorna os dados completos da consulta (incluindo documento aprovado para `/paciente/:uuid`).
6. `PUT /api/consultas/{uuid}/aprovar` (`application/json`)
   - Body: `AprovacaoMedicaRequest`
   - Salva edições do médico, muda status para `"APROVADA"`, define `expira_em` (+7 dias) e retorna `ConsultaProcessadaResponse`.

## 2. Schemas Pydantic (`backend/app/schemas.py`) & TypeScript (`frontend/src/types/consulta.ts`)

### 2.1 Transcrição Diarizada
```json
{
  "segmentos": [
    { "falante": "MEDICO", "texto": "Bom dia, o que trouxe o senhor hoje?" },
    { "falante": "PACIENTE", "texto": "Estou com dor no peito desde ontem à noite." }
  ],
  "transcricao_completa": "[MEDICO]: Bom dia...\n[PACIENTE]: Estou com dor..."
}