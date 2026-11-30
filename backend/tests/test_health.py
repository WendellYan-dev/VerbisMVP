from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app.main import app
from app.schemas import (
    AnamneseEstruturada,
    ConsultaProcessadaResponse,
    DocumentoPaciente,
    PerguntaSugerida,
    SegmentoFala,
    SintomaItem,
    SugestaoBloqueada,
    SugestaoClinica,
    TranscricaoDiarizada,
)


def test_health_check_retorna_200() -> None:
    with TestClient(app) as client:
        response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "ambiente": "local"}


def test_schemas_contrato_spec02() -> None:
    transcricao = TranscricaoDiarizada(
        segmentos=[
            SegmentoFala(
                falante="MEDICO",
                texto="Bom dia, o que trouxe o senhor hoje?",
            ),
            SegmentoFala(
                falante="PACIENTE",
                texto="Estou com dor no peito desde ontem à noite.",
            ),
        ],
        transcricao_completa=(
            "[MEDICO]: Bom dia, o que trouxe o senhor hoje?\n"
            "[PACIENTE]: Estou com dor no peito desde ontem à noite."
        ),
    )

    anamnese = AnamneseEstruturada(
        queixa_principal="Dor no peito desde ontem à noite",
        hda="Paciente relata dor torácica iniciada ontem à noite.",
        sintomas=[
            SintomaItem(
                nome="Dor torácica",
                duracao="Desde ontem à noite",
                intensidade="Moderada",
            )
        ],
        antecedentes="Não informado na consulta",
        medicamentos_em_uso="Não informado na consulta",
        alergias=["Dipirona"],
        habitos="Não informado na consulta",
    )

    perguntas = [
        PerguntaSugerida(
            pergunta="A dor irradia para o braço esquerdo, costas ou mandíbula?",
            prioridade="ALTA",
            motivo="Essencial para estratificação de síndrome coronariana aguda.",
        )
    ]

    sugestoes_aprovadas = [
        SugestaoClinica(
            id="sug-001",
            tipo="EXAME",
            nome="Eletrocardiograma de 12 derivações",
            justificativa="Avaliação inicial obrigatória em dor torácica aguda.",
            fonte_diretriz="PCDT Dor Torácica / Ministério da Saúde",
            codigo_referencia="SIGTAP 02.11.02.003-6",
            trecho_comprobatorio="Realizar ECG em até 10 minutos na suspeita de SCA.",
        )
    ]

    sugestoes_bloqueadas = [
        SugestaoBloqueada(
            item_original="Dipirona 500mg",
            tipo="MEDICAMENTO",
            motivo_bloqueio="Conflito direto com alergia registrada: Dipirona.",
        )
    ]

    documento = DocumentoPaciente(
        resumo_clinico="Atendimento por dor no peito iniciada ontem à noite.",
        orientacoes_paciente="Realizar eletrocardiograma e retornar imediatamente se piora.",
        exames_solicitados=["Eletrocardiograma de 12 derivações"],
        prescricao_aprovada=[],
    )

    consulta = ConsultaProcessadaResponse(
        uuid="550e8400-e29b-41d4-a716-446655440000",
        status="AGUARDANDO_REVISAO",
        paciente_nome="João da Silva",
        paciente_whatsapp="5511999999999",
        consentimento_lgpd=True,
        criado_em=datetime(2026, 11, 30, 12, 0, tzinfo=timezone.utc),
        expira_em=None,
        transcricao=transcricao,
        anamnese=anamnese,
        perguntas_sugeridas=perguntas,
        sugestoes_aprovadas=sugestoes_aprovadas,
        sugestoes_bloqueadas=sugestoes_bloqueadas,
        documento_paciente=documento,
    )

    assert consulta.uuid == "550e8400-e29b-41d4-a716-446655440000"
    assert consulta.status == "AGUARDANDO_REVISAO"
    assert consulta.transcricao.segmentos[0].falante == "MEDICO"
    assert consulta.sugestoes_aprovadas[0].status_auditoria == "VERIFICADO"
    assert consulta.sugestoes_aprovadas[0].aceito is True
    assert consulta.sugestoes_bloqueadas[0].item_original == "Dipirona 500mg"
    assert consulta.expira_em is None
