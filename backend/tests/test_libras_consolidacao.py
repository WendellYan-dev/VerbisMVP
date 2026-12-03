"""Respostas do paciente surdo em Libras -> transcrição diarizada e anamnese.

A leitura dos sinais acontece no navegador (MediaPipe, alfabeto manual); o
backend só recebe o texto soletrado em `transcricao_libras_paciente` e o
consolida com as falas do médico antes dos 4 agentes.
"""

import json
from collections.abc import Generator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.agents import agente1_extrator
from app.database import Base, get_db
from app.main import app
from app.models import ConsultaDB
from app.schemas import (
    MARCADOR_FALA_LIBRAS,
    AnamneseEstruturada,
    SegmentoFala,
    SintomaItem,
    TranscricaoDiarizada,
)
from app.services import orquestrador_service


@pytest.fixture()
def cliente_e_sessao(
    tmp_path: Path,
) -> Generator[tuple[TestClient, sessionmaker[Session]], None, None]:
    engine_teste = create_engine(
        f"sqlite:///{tmp_path / 'test_libras.db'}",
        connect_args={"check_same_thread": False},
    )
    SessaoTeste = sessionmaker(autocommit=False, autoflush=False, bind=engine_teste)
    Base.metadata.create_all(bind=engine_teste)

    def override_get_db() -> Generator[Session, None, None]:
        db = SessaoTeste()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield client, SessaoTeste
    finally:
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=engine_teste)
        engine_teste.dispose()


# ---------------------------------------------------------------------------
# Consolidação [MEDICO] (voz) + [PACIENTE] (Libras) e pipeline de áudio
# ---------------------------------------------------------------------------


def _transcricao_somente_medico() -> TranscricaoDiarizada:
    segmentos = [
        SegmentoFala(falante="MEDICO", texto="Bom dia, o que trouxe a senhora hoje?"),
        SegmentoFala(falante="MEDICO", texto="Tem alergia a algum medicamento?"),
        SegmentoFala(falante="MEDICO", texto="Vou pedir um eletrocardiograma."),
    ]
    return TranscricaoDiarizada(
        segmentos=segmentos,
        transcricao_completa="\n".join(
            f"[{s.falante}]: {s.texto}" for s in segmentos
        ),
    )


def test_consolidacao_intercala_respostas_em_libras_apos_a_pergunta() -> None:
    libras = json.dumps(
        [
            {
                "texto": "Sinto dor forte no peito há dois dias",
                "contexto_medico": "bom dia o que trouxe a senhora hoje",
            },
            {
                "texto": "Tenho alergia a dipirona",
                "contexto_medico": "Tem alergia a algum medicamento?",
            },
            {"texto": "Não.", "contexto_medico": "Tem febre?"},
        ]
    )

    consolidada = orquestrador_service.consolidar_transcricao_com_libras(
        _transcricao_somente_medico(), libras
    )

    assert [(s.falante, s.texto) for s in consolidada.segmentos] == [
        ("MEDICO", "Bom dia, o que trouxe a senhora hoje?"),
        ("PACIENTE", f"{MARCADOR_FALA_LIBRAS} Sinto dor forte no peito há dois dias"),
        ("MEDICO", "Tem alergia a algum medicamento?"),
        ("PACIENTE", f"{MARCADOR_FALA_LIBRAS} Tenho alergia a dipirona"),
        # Sem correspondência no áudio: pergunta ao vivo preservada como contexto
        ("MEDICO", "Tem febre?"),
        ("PACIENTE", f"{MARCADOR_FALA_LIBRAS} Não."),
        ("MEDICO", "Vou pedir um eletrocardiograma."),
    ]
    assert consolidada.transcricao_completa.splitlines()[1] == (
        f"[PACIENTE]: {MARCADOR_FALA_LIBRAS} Sinto dor forte no peito há dois dias"
    )


def test_consolidacao_aceita_texto_simples_e_ignora_vazio() -> None:
    original = _transcricao_somente_medico()
    assert (
        orquestrador_service.consolidar_transcricao_com_libras(original, "   ")
        == original
    )
    assert orquestrador_service.consolidar_transcricao_com_libras(original, None) == original

    consolidada = orquestrador_service.consolidar_transcricao_com_libras(
        original, "[PACIENTE]: Dor no peito\n\nPACIENTE (Libras): Desde ontem"
    )
    pacientes = [s.texto for s in consolidada.segmentos if s.falante == "PACIENTE"]
    assert pacientes == [
        f"{MARCADOR_FALA_LIBRAS} Dor no peito",
        f"{MARCADOR_FALA_LIBRAS} Desde ontem",
    ]


def test_agente1_recebe_orientacao_de_libras_somente_quando_ha_falas_sinalizadas(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    conteudos: list[str] = []

    def mock_gerar_estruturado(**kwargs: Any) -> AnamneseEstruturada:
        conteudos.append(kwargs["user_content"])
        return AnamneseEstruturada(
            queixa_principal="Dor no peito",
            hda="Dor no peito há dois dias.",
            sintomas=[],
            antecedentes="Não informado na consulta",
            medicamentos_em_uso="Não informado na consulta",
            alergias=[],
            habitos="Não informado na consulta",
        )

    monkeypatch.setattr(agente1_extrator, "gerar_estruturado", mock_gerar_estruturado)

    agente1_extrator.extrair_anamnese(_transcricao_somente_medico())
    consolidada = orquestrador_service.consolidar_transcricao_com_libras(
        _transcricao_somente_medico(), "Sinto dor no peito"
    )
    agente1_extrator.extrair_anamnese(consolidada)

    assert "sinalizadas pelo paciente surdo em Libras" not in conteudos[0]
    assert "sinalizadas pelo paciente surdo em Libras" in conteudos[1]
    assert f"{MARCADOR_FALA_LIBRAS} Sinto dor no peito" in conteudos[1]


def _configurar_pipeline_libras(
    monkeypatch: pytest.MonkeyPatch,
    transcricoes_recebidas: list[TranscricaoDiarizada],
    audio_sem_fala: bool = False,
) -> None:
    def mock_transcrever_e_diarizar(
        audio_bytes: bytes,
        filename: str,
        groq_client: Any = None,
        gemini_client: Any = None,
    ) -> TranscricaoDiarizada:
        if audio_sem_fala:
            raise ValueError("Transcrição vazia: não foi possível identificar fala no áudio.")
        return _transcricao_somente_medico()

    def mock_extrair_anamnese(
        transcricao: TranscricaoDiarizada,
        gemini_client: Any = None,
        groq_client: Any = None,
    ) -> AnamneseEstruturada:
        transcricoes_recebidas.append(transcricao)
        falas_paciente = [
            s.texto.replace(MARCADOR_FALA_LIBRAS, "").strip()
            for s in transcricao.segmentos
            if s.falante == "PACIENTE"
        ]
        alergias = [
            fala.replace("Tenho alergia a ", "").capitalize()
            for fala in falas_paciente
            if fala.startswith("Tenho alergia a ")
        ]
        return AnamneseEstruturada(
            queixa_principal=falas_paciente[0] if falas_paciente else "Não informado na consulta",
            hda=" ".join(falas_paciente) or "Não informado na consulta",
            sintomas=[
                SintomaItem(nome="Dor torácica", duracao="2 dias", intensidade="Forte")
            ],
            antecedentes="Não informado na consulta",
            medicamentos_em_uso="Não informado na consulta",
            alergias=alergias,
            habitos="Não informado na consulta",
        )

    monkeypatch.setattr(
        orquestrador_service, "transcrever_e_diarizar_audio", mock_transcrever_e_diarizar
    )
    monkeypatch.setattr(orquestrador_service, "extrair_anamnese", mock_extrair_anamnese)
    monkeypatch.setattr(
        orquestrador_service, "buscar_evidencias", lambda termos, limite=8, db_path=None: []
    )
    monkeypatch.setattr(
        orquestrador_service, "analisar_lacunas", lambda anamnese, **_: []
    )
    monkeypatch.setattr(
        orquestrador_service, "sugerir_condutas", lambda anamnese, evidencias, **_: []
    )


def test_processar_audio_incorpora_respostas_em_libras_na_transcricao_e_anamnese(
    cliente_e_sessao: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, sessao = cliente_e_sessao
    recebidas: list[TranscricaoDiarizada] = []
    _configurar_pipeline_libras(monkeypatch, recebidas)

    libras = json.dumps(
        [
            {
                "texto": "Sinto dor forte no peito há dois dias",
                "contexto_medico": "Bom dia, o que trouxe a senhora hoje?",
                "registrado_em_ms": 4200,
            },
            {
                "texto": "Tenho alergia a dipirona",
                "contexto_medico": "Tem alergia a algum medicamento?",
                "registrado_em_ms": 15800,
            },
        ]
    )

    resposta = client.post(
        "/api/consultas/processar-audio",
        data={
            "paciente_nome": "Helena Surda",
            "paciente_whatsapp": "5579999991111",
            "consentimento_lgpd": "true",
            "acessibilidade_libras": "true",
            "transcricao_libras_paciente": libras,
        },
        files={"audio": ("consulta.webm", b"audio-do-medico", "audio/webm")},
    )

    assert resposta.status_code == 201
    dados = resposta.json()
    assert dados["acessibilidade_libras"] is True

    falas = [(s["falante"], s["texto"]) for s in dados["transcricao"]["segmentos"]]
    assert falas[:4] == [
        ("MEDICO", "Bom dia, o que trouxe a senhora hoje?"),
        ("PACIENTE", f"{MARCADOR_FALA_LIBRAS} Sinto dor forte no peito há dois dias"),
        ("MEDICO", "Tem alergia a algum medicamento?"),
        ("PACIENTE", f"{MARCADOR_FALA_LIBRAS} Tenho alergia a dipirona"),
    ]
    assert (
        f"[PACIENTE]: {MARCADOR_FALA_LIBRAS} Tenho alergia a dipirona"
        in dados["transcricao"]["transcricao_completa"]
    )

    # O Agente 1 recebeu a transcrição consolidada (voz do médico + Libras do paciente)
    assert len(recebidas) == 1
    assert any(s.falante == "PACIENTE" for s in recebidas[0].segmentos)
    assert dados["anamnese"]["queixa_principal"] == "Sinto dor forte no peito há dois dias"
    assert dados["anamnese"]["alergias"] == ["Dipirona"]

    with sessao() as db:
        salva = db.query(ConsultaDB).filter_by(uuid=dados["uuid"]).first()
        assert salva is not None
        assert any(
            seg["falante"] == "PACIENTE" for seg in salva.transcricao_json["segmentos"]
        )


def test_processar_audio_sem_libras_permanece_inalterado(
    cliente_e_sessao: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _ = cliente_e_sessao
    recebidas: list[TranscricaoDiarizada] = []
    _configurar_pipeline_libras(monkeypatch, recebidas)

    resposta = client.post(
        "/api/consultas/processar-audio",
        data={
            "paciente_nome": "Carlos Ouvinte",
            "paciente_whatsapp": "5579999992222",
            "consentimento_lgpd": "true",
        },
        files={"audio": ("consulta.webm", b"audio", "audio/webm")},
    )

    assert resposta.status_code == 201
    assert resposta.json()["transcricao"] == _transcricao_somente_medico().model_dump()
    assert recebidas[0] == _transcricao_somente_medico()


def test_processar_audio_sem_fala_usa_somente_respostas_em_libras(
    cliente_e_sessao: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _ = cliente_e_sessao
    recebidas: list[TranscricaoDiarizada] = []
    _configurar_pipeline_libras(monkeypatch, recebidas, audio_sem_fala=True)

    resposta = client.post(
        "/api/consultas/processar-audio",
        data={
            "paciente_nome": "Helena Surda",
            "paciente_whatsapp": "5579999991111",
            "consentimento_lgpd": "true",
            "acessibilidade_libras": "true",
            "transcricao_libras_paciente": json.dumps(
                [{"texto": "Não.", "contexto_medico": "Tem febre?"}]
            ),
        },
        files={"audio": ("consulta.webm", b"silencio", "audio/webm")},
    )

    assert resposta.status_code == 201
    falas = [(s["falante"], s["texto"]) for s in resposta.json()["transcricao"]["segmentos"]]
    assert falas == [
        ("MEDICO", "Tem febre?"),
        ("PACIENTE", f"{MARCADOR_FALA_LIBRAS} Não."),
    ]

    # Sem Libras e sem fala no áudio, o erro original (400) é mantido
    _configurar_pipeline_libras(monkeypatch, recebidas, audio_sem_fala=True)
    sem_libras = client.post(
        "/api/consultas/processar-audio",
        data={
            "paciente_nome": "Carlos Ouvinte",
            "paciente_whatsapp": "5579999992222",
            "consentimento_lgpd": "true",
        },
        files={"audio": ("consulta.webm", b"silencio", "audio/webm")},
    )
    assert sem_libras.status_code == 400
