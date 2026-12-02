from collections.abc import Generator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.database import Base, get_db
from app.main import app
from app.models import ConsultaDB
from app.schemas import (
    AnamneseEstruturada,
    PerguntaRespondida,
    PerguntaSugerida,
    SintomaItem,
    SugestaoClinica,
    TranscricaoDiarizada,
)
from app.services import orquestrador_service, rag_service
from app.services.rag_service import EvidenciaClinica


@pytest.fixture()
def test_client_e_session(
    tmp_path: Path,
) -> Generator[tuple[TestClient, sessionmaker[Session]], None, None]:
    db_file = tmp_path / "test_reavaliacao.db"
    engine_teste = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
    )
    TestingSessionLocal = sessionmaker(
        autocommit=False, autoflush=False, bind=engine_teste
    )
    Base.metadata.create_all(bind=engine_teste)

    def override_get_db() -> Generator[Session, None, None]:
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield client, TestingSessionLocal
    finally:
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=engine_teste)
        engine_teste.dispose()


def _anamnese_base() -> AnamneseEstruturada:
    return AnamneseEstruturada(
        queixa_principal="Dor no peito há 2 horas",
        hda="Dor retroesternal opressiva ao subir escadas.",
        sintomas=[
            SintomaItem(
                nome="Dor torácica",
                duracao="2 horas",
                intensidade="Forte",
            )
        ],
        antecedentes="Hipertensão arterial",
        medicamentos_em_uso="Enalapril 10mg",
        alergias=["Dipirona"],
        habitos="Não informado na consulta",
    )


def test_validacao_resposta_obrigatoria_quando_realizada(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
) -> None:
    client, _ = test_client_e_session

    # 1. Validação direta no schema Pydantic
    with pytest.raises(ValidationError):
        PerguntaRespondida(
            pergunta="A dor irradia para o braço esquerdo?",
            prioridade="ALTA",
            motivo="Risco coronariano.",
            realizada=True,
            resposta="",
        )

    with pytest.raises(ValidationError):
        PerguntaRespondida(
            pergunta="A dor irradia para o braço esquerdo?",
            prioridade="ALTA",
            motivo="Risco coronariano.",
            realizada=True,
            resposta="   ",
        )

    with pytest.raises(ValidationError):
        PerguntaRespondida(
            pergunta="A dor irradia para o braço esquerdo?",
            prioridade="ALTA",
            motivo="Risco coronariano.",
            realizada=True,
            resposta=None,
        )

    # Pergunta não realizada pode ter resposta None ou vazia
    pendente = PerguntaRespondida(
        pergunta="Houve febre associada?",
        prioridade="MEDIA",
        motivo="Diagnóstico diferencial.",
        realizada=False,
        resposta=None,
    )
    assert pendente.realizada is False

    # 2. Validação na rota HTTP -> 422 Unprocessable Entity
    resp = client.post(
        "/api/consultas/qualquer-uuid/reavaliar-lacunas",
        json={
            "anamnese_atual": _anamnese_base().model_dump(),
            "perguntas_respondidas": [
                {
                    "pergunta": "A dor irradia para o braço esquerdo?",
                    "prioridade": "ALTA",
                    "motivo": "Risco coronariano.",
                    "realizada": True,
                    "resposta": "",
                }
            ],
        },
    )
    assert resp.status_code == 422


def test_reavaliar_lacunas_atualiza_sugestoes(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, session_factory = test_client_e_session

    evidencia_ecg = EvidenciaClinica(
        fonte="PCDT",
        arquivo="pcdt_dor_toracica.pdf",
        referencia="SIGTAP 02.11.02.003-6",
        conteudo=(
            "Realizar eletrocardiograma de 12 derivações em até 10 minutos "
            "na suspeita de síndrome coronariana aguda. Código SIGTAP 02.11.02.003-6."
        ),
        score=-1.5,
    )
    evidencia_troponina = EvidenciaClinica(
        fonte="TUSS",
        arquivo="tuss_exames.csv",
        referencia="TUSS 40302571",
        conteudo=(
            "Termo TUSS: Troponina I ultrassensível | Indicado em dor torácica "
            "com irradiação para membro superior esquerdo."
        ),
        score=-1.8,
    )

    def mock_extrair_anamnese(
        transcricao: TranscricaoDiarizada,
        gemini_client: Any = None,
        groq_client: Any = None,
    ) -> AnamneseEstruturada:
        return _anamnese_base()

    def mock_analisar_lacunas(
        anamnese: AnamneseEstruturada,
        gemini_client: Any = None,
        groq_client: Any = None,
    ) -> list[PerguntaSugerida]:
        return [
            PerguntaSugerida(
                pergunta="A dor irradia para o braço esquerdo?",
                prioridade="ALTA",
                motivo="Avaliar irradiação típica de síndrome coronariana aguda.",
            ),
            PerguntaSugerida(
                pergunta="Tem histórico familiar de infarto precoce?",
                prioridade="MEDIA",
                motivo="Estratificação de risco cardiovascular.",
            ),
        ]

    def mock_buscar_evidencias(
        termos: list[str], limite: int = 8, db_path: Path | None = None
    ) -> list[EvidenciaClinica]:
        texto_termos = " ".join(termos).lower()
        if "braço esquerdo" in texto_termos or "irradia" in texto_termos:
            return [evidencia_ecg, evidencia_troponina]
        return [evidencia_ecg]

    def mock_sugerir_condutas(
        anamnese: AnamneseEstruturada,
        evidencias_rag: list[dict[str, Any]],
        gemini_client: Any = None,
        groq_client: Any = None,
    ) -> list[SugestaoClinica]:
        sugestoes = [
            SugestaoClinica(
                id="sug-ecg",
                tipo="EXAME",
                nome="Eletrocardiograma de 12 derivações",
                justificativa="Avaliação inicial de dor torácica.",
                fonte_diretriz="PCDT — pcdt_dor_toracica.pdf",
                codigo_referencia="SIGTAP 02.11.02.003-6",
                trecho_comprobatorio=(
                    "Realizar eletrocardiograma de 12 derivações em até 10 minutos"
                ),
            )
        ]
        if "braço esquerdo" in anamnese.hda.lower():
            sugestoes.append(
                SugestaoClinica(
                    id="sug-trop",
                    tipo="EXAME",
                    nome="Troponina I ultrassensível",
                    justificativa="Dor com irradiação para braço esquerdo eleva risco de SCA.",
                    fonte_diretriz="TUSS — tuss_exames.csv",
                    codigo_referencia="TUSS 40302571",
                    trecho_comprobatorio=(
                        "Troponina I ultrassensível | Indicado em dor torácica "
                        "com irradiação para membro superior esquerdo."
                    ),
                )
            )
        return sugestoes

    monkeypatch.setattr(
        orquestrador_service, "extrair_anamnese", mock_extrair_anamnese
    )
    monkeypatch.setattr(
        orquestrador_service, "analisar_lacunas", mock_analisar_lacunas
    )
    monkeypatch.setattr(
        orquestrador_service, "buscar_evidencias", mock_buscar_evidencias
    )
    monkeypatch.setattr(
        orquestrador_service, "sugerir_condutas", mock_sugerir_condutas
    )

    # Cria consulta inicial via simulação
    resp_criacao = client.post(
        "/api/consultas/processar-simulacao",
        json={
            "paciente_nome": "Carlos Eduardo Mendes",
            "paciente_whatsapp": "5511988887777",
            "consentimento_lgpd": True,
            "caso_id": "caso_1_dor_toracica",
        },
    )
    assert resp_criacao.status_code == 201
    consulta = resp_criacao.json()
    consulta_uuid = consulta["uuid"]
    assert len(consulta["sugestoes_aprovadas"]) == 1

    # Sem nenhuma pergunta marcada como realizada -> 400 Bad Request
    resp_sem_marcadas = client.post(
        f"/api/consultas/{consulta_uuid}/reavaliar-lacunas",
        json={
            "anamnese_atual": consulta["anamnese"],
            "perguntas_respondidas": [
                {
                    "pergunta": "A dor irradia para o braço esquerdo?",
                    "prioridade": "ALTA",
                    "motivo": "Avaliar irradiação típica de síndrome coronariana aguda.",
                    "realizada": False,
                    "resposta": None,
                }
            ],
        },
    )
    assert resp_sem_marcadas.status_code == 400

    # Envia 1 pergunta realizada com resposta clínica + edição prévia em hábitos
    anamnese_editada = {**consulta["anamnese"], "habitos": "Ex-tabagista há 5 anos"}
    resp_reav = client.post(
        f"/api/consultas/{consulta_uuid}/reavaliar-lacunas",
        json={
            "anamnese_atual": anamnese_editada,
            "perguntas_respondidas": [
                {
                    "pergunta": "A dor irradia para o braço esquerdo?",
                    "prioridade": "ALTA",
                    "motivo": "Avaliar irradiação típica de síndrome coronariana aguda.",
                    "realizada": True,
                    "resposta": "Sim, irradia para o braço esquerdo há 1 hora.",
                },
                {
                    "pergunta": "Tem histórico familiar de infarto precoce?",
                    "prioridade": "MEDIA",
                    "motivo": "Estratificação de risco cardiovascular.",
                    "realizada": False,
                    "resposta": None,
                },
            ],
        },
    )
    assert resp_reav.status_code == 200
    dados = resp_reav.json()

    # Anamnese atualizada preserva edições prévias e incorpora nova resposta
    assert dados["anamnese"]["habitos"] == "Ex-tabagista há 5 anos"
    assert "braço esquerdo há 1 hora" in dados["anamnese"]["hda"]
    assert "Dor retroesternal opressiva" in dados["anamnese"]["hda"]

    # Novas sugestões auditadas (ECG + Troponina) e aceito=False (Human-in-the-Loop)
    nomes_sugestoes = [s["nome"] for s in dados["sugestoes_aprovadas"]]
    assert "Eletrocardiograma de 12 derivações" in nomes_sugestoes
    assert "Troponina I ultrassensível" in nomes_sugestoes
    assert all(s["aceito"] is False for s in dados["sugestoes_aprovadas"])

    # Pergunta já respondida sai da lista de pendentes, mantendo a não realizada
    assert len(dados["perguntas_sugeridas"]) == 1
    assert "infarto precoce" in dados["perguntas_sugeridas"][0]["pergunta"]

    # Verifica persistência no banco
    with session_factory() as db:
        salva = db.query(ConsultaDB).filter_by(uuid=consulta_uuid).first()
        assert salva is not None
        assert "braço esquerdo há 1 hora" in salva.anamnese_json["hda"]
        assert len(salva.sugestoes_aprovadas_json) == 2


def test_autocomplete_rag_retorna_lista(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _ = test_client_e_session

    def mock_buscar_evidencias(
        termos: list[str], limite: int = 8, db_path: Path | None = None
    ) -> list[EvidenciaClinica]:
        return [
            EvidenciaClinica(
                fonte="TUSS",
                arquivo="tuss_22.csv",
                referencia="TUSS 40101010",
                conteudo="Termo TUSS: Eletrocardiograma convencional de até 12 derivações | GRUPO: Cardiologia",
                score=-2.4,
            ),
            EvidenciaClinica(
                fonte="SIGTAP",
                arquivo="sigtap_procedimentos.csv",
                referencia="SIGTAP 02.11.02.003-6",
                conteudo="PROCEDIMENTO: ELETROCARDIOGRAMA | SUBGRUPO: Métodos diagnósticos",
                score=-1.9,
            ),
        ]

    monkeypatch.setattr(rag_service, "buscar_evidencias", mock_buscar_evidencias)

    # Termo válido "eletro" retorna lista de ItemSugeridoAutocomplete
    resp = client.get("/api/rag/sugerir-itens?q=eletro")
    assert resp.status_code == 200
    itens = resp.json()
    assert isinstance(itens, list)
    assert len(itens) >= 1
    primeiro = itens[0]
    assert "eletrocardiograma" in primeiro["nome"].lower()
    assert primeiro["tipo"] in ("EXAME", "MEDICAMENTO")
    assert primeiro["fonte_diretriz"]
    assert primeiro["codigo_referencia"]

    # Termo muito curto (< 2 chars) retorna lista vazia
    resp_curto = client.get("/api/rag/sugerir-itens?q=e")
    assert resp_curto.status_code == 200
    assert resp_curto.json() == []
