import threading
from collections.abc import Generator
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from app.database import Base, get_db, init_db
from app.main import MENSAGEM_ERRO_INESPERADO, app, montar_mensagem_servico_ia
from app.models import ConsultaDB
from app.schemas import (
    AnamneseEstruturada,
    PerguntaSugerida,
    SegmentoFala,
    SintomaItem,
    SugestaoClinica,
    TranscricaoDiarizada,
    normalizar_cpf,
    validar_e_normalizar_cpf,
)
from app.routers import consultas as consultas_router
from app.services import orquestrador_service, transcricao_service
from app.services.llm_service import (
    MENSAGEM_IA_SOBRECARREGADA,
    ServicoIAIndisponivelError,
)
from app.services.rag_service import EvidenciaClinica


@pytest.fixture()
def test_client_e_session(
    tmp_path: Path,
) -> Generator[tuple[TestClient, sessionmaker[Session]], None, None]:
    db_file = tmp_path / "test_verbis.db"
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


def _anamnese_padrao() -> AnamneseEstruturada:
    return AnamneseEstruturada(
        queixa_principal="Dor forte no peito há 2 horas",
        hda="Dor retroesternal opressiva desencadeada aos esforços com sudorese fria.",
        sintomas=[
            SintomaItem(
                nome="Dor torácica",
                duracao="2 horas",
                intensidade="Forte",
            )
        ],
        antecedentes="Hipertensão arterial há 10 anos",
        medicamentos_em_uso="Enalapril 10mg pela manhã",
        alergias=["Dipirona"],
        habitos="Não informado na consulta",
    )


def _evidencias_padrao() -> list[EvidenciaClinica]:
    return [
        EvidenciaClinica(
            fonte="PCDT",
            arquivo="pcdt_dor_toracica.pdf",
            referencia="SIGTAP 02.11.02.003-6",
            conteudo=(
                "Realizar eletrocardiograma de 12 derivações em até 10 minutos "
                "na suspeita de síndrome coronariana aguda. Código SIGTAP 02.11.02.003-6."
            ),
            score=-1.5,
        ),
        EvidenciaClinica(
            fonte="PCDT",
            arquivo="pcdt_analgesia.pdf",
            referencia="PCDT Analgesia p. 12",
            conteudo=(
                "Para analgesia em dor aguda considerar Dipirona sódica 500mg "
                "ou Paracetamol 500mg conforme histórico de alergias."
            ),
            score=-1.1,
        ),
    ]


def _perguntas_padrao() -> list[PerguntaSugerida]:
    return [
        PerguntaSugerida(
            pergunta="A dor irradia para o braço esquerdo, costas ou mandíbula?",
            prioridade="ALTA",
            motivo="Essencial para estratificação de síndrome coronariana aguda.",
        )
    ]


def _sugestoes_brutas_padrao() -> list[SugestaoClinica]:
    return [
        SugestaoClinica(
            id="sug-1",
            tipo="EXAME",
            nome="Eletrocardiograma de 12 derivações",
            justificativa="Avaliação imediata em dor torácica aguda.",
            fonte_diretriz="PCDT — pcdt_dor_toracica.pdf",
            codigo_referencia="SIGTAP 02.11.02.003-6",
            trecho_comprobatorio=(
                "Realizar eletrocardiograma de 12 derivações em até 10 minutos"
            ),
        ),
        SugestaoClinica(
            id="sug-2",
            tipo="MEDICAMENTO",
            nome="Dipirona sódica 500mg",
            justificativa="Analgesia sintomática.",
            fonte_diretriz="PCDT — pcdt_analgesia.pdf",
            codigo_referencia="PCDT Analgesia p. 12",
            trecho_comprobatorio=(
                "considerar Dipirona sódica 500mg ou Paracetamol 500mg"
            ),
        ),
    ]


def _configurar_mocks_pipeline(
    monkeypatch: pytest.MonkeyPatch,
    barreira_paralela: threading.Barrier | None = None,
) -> None:
    def mock_extrair_anamnese(
        transcricao: TranscricaoDiarizada,
        gemini_client: Any = None,
        groq_client: Any = None,
    ) -> AnamneseEstruturada:
        return _anamnese_padrao()

    def mock_buscar_evidencias(
        termos: list[str], limite: int = 8, db_path: Path | None = None
    ) -> list[EvidenciaClinica]:
        return _evidencias_padrao()

    def mock_analisar_lacunas(
        anamnese: AnamneseEstruturada,
        gemini_client: Any = None,
        groq_client: Any = None,
    ) -> list[PerguntaSugerida]:
        if barreira_paralela is not None:
            barreira_paralela.wait()
        return _perguntas_padrao()

    def mock_sugerir_condutas(
        anamnese: AnamneseEstruturada,
        evidencias_rag: list[dict[str, Any]],
        gemini_client: Any = None,
        groq_client: Any = None,
    ) -> list[SugestaoClinica]:
        if barreira_paralela is not None:
            barreira_paralela.wait()
        return _sugestoes_brutas_padrao()

    monkeypatch.setattr(
        orquestrador_service, "extrair_anamnese", mock_extrair_anamnese
    )
    monkeypatch.setattr(
        orquestrador_service, "buscar_evidencias", mock_buscar_evidencias
    )
    monkeypatch.setattr(
        orquestrador_service, "analisar_lacunas", mock_analisar_lacunas
    )
    monkeypatch.setattr(
        orquestrador_service, "sugerir_condutas", mock_sugerir_condutas
    )


def test_listar_simulacoes_retorna_casos(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
) -> None:
    client, _ = test_client_e_session

    response = client.get("/api/consultas/simulacoes")

    assert response.status_code == 200
    casos = response.json()
    assert len(casos) == 3
    ids = {c["id"] for c in casos}
    assert ids == {
        "caso_1_dor_toracica",
        "caso_2_hipertensao",
        "caso_3_dengue",
    }
    for caso in casos:
        assert "titulo" in caso
        assert "descricao" in caso
        assert "paciente_exemplo" in caso


def test_processar_audio_e_simulacao_exigem_consentimento_lgpd(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
) -> None:
    client, session_factory = test_client_e_session

    resp_sim = client.post(
        "/api/consultas/processar-simulacao",
        json={
            "paciente_nome": "Carlos Mendes",
            "paciente_whatsapp": "5511999999999",
            "consentimento_lgpd": False,
            "caso_id": "caso_1_dor_toracica",
        },
    )
    assert resp_sim.status_code == 400
    assert "LGPD" in resp_sim.json()["detail"]

    resp_audio = client.post(
        "/api/consultas/processar-audio",
        data={
            "paciente_nome": "Carlos Mendes",
            "paciente_whatsapp": "5511999999999",
            "consentimento_lgpd": "false",
        },
        files={"audio": ("consulta.webm", b"audio-bytes", "audio/webm")},
    )
    assert resp_audio.status_code == 400
    assert "LGPD" in resp_audio.json()["detail"]

    resp_audio_vazio = client.post(
        "/api/consultas/processar-audio",
        data={
            "paciente_nome": "Carlos Mendes",
            "paciente_whatsapp": "5511999999999",
            "consentimento_lgpd": "true",
        },
        files={"audio": ("vazio.webm", b"", "audio/webm")},
    )
    assert resp_audio_vazio.status_code == 400

    resp_caso_invalido = client.post(
        "/api/consultas/processar-simulacao",
        json={
            "paciente_nome": "Carlos Mendes",
            "paciente_whatsapp": "5511999999999",
            "consentimento_lgpd": True,
            "caso_id": "caso_inexistente",
        },
    )
    assert resp_caso_invalido.status_code == 404

    with session_factory() as db:
        assert db.query(ConsultaDB).count() == 0


def test_processar_simulacao_executa_agentes_em_paralelo_e_salva_consulta(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, session_factory = test_client_e_session
    # Barreira de 2 threads comprova execução concorrente real via asyncio.gather
    barreira = threading.Barrier(2, timeout=2.0)
    _configurar_mocks_pipeline(monkeypatch, barreira_paralela=barreira)

    response = client.post(
        "/api/consultas/processar-simulacao",
        json={
            "paciente_nome": "Carlos Eduardo Mendes",
            "paciente_whatsapp": "5511988887777",
            "consentimento_lgpd": True,
            "caso_id": "caso_1_dor_toracica",
        },
    )

    assert response.status_code == 201
    dados = response.json()
    assert dados["status"] == "AGUARDANDO_REVISAO"
    assert dados["paciente_nome"] == "Carlos Eduardo Mendes"
    assert dados["consentimento_lgpd"] is True
    assert dados["expira_em"] is not None
    assert len(dados["perguntas_sugeridas"]) == 1

    # Agente 4 real: aprova ECG com lastro (mas nasce aceito=False) e bloqueia Dipirona por alergia
    assert len(dados["sugestoes_aprovadas"]) == 1
    assert dados["sugestoes_aprovadas"][0]["id"] == "sug-1"
    assert (
        dados["sugestoes_aprovadas"][0]["nome"]
        == "Eletrocardiograma de 12 derivações"
    )
    assert dados["sugestoes_aprovadas"][0]["status_auditoria"] == "VERIFICADO"
    assert dados["sugestoes_aprovadas"][0]["aceito"] is False

    assert len(dados["sugestoes_bloqueadas"]) == 1
    assert dados["sugestoes_bloqueadas"][0]["item_original"] == "Dipirona sódica 500mg"
    assert "Dipirona" in dados["sugestoes_bloqueadas"][0]["motivo_bloqueio"]

    # Princípio "A IA sugere, quem decide é o médico": rascunho inicia vazio
    assert dados["documento_paciente"]["exames_solicitados"] == []
    assert dados["documento_paciente"]["prescricao_aprovada"] == []

    consulta_uuid = dados["uuid"]
    resp_get = client.get(f"/api/consultas/{consulta_uuid}")
    assert resp_get.status_code == 200
    assert resp_get.json()["uuid"] == consulta_uuid

    with session_factory() as db:
        salva = db.query(ConsultaDB).filter_by(uuid=consulta_uuid).first()
        assert salva is not None
        assert salva.status == "AGUARDANDO_REVISAO"


def test_processar_audio_multipart_completo(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, session_factory = test_client_e_session
    _configurar_mocks_pipeline(monkeypatch)

    def mock_transcrever_e_diarizar(
        audio_bytes: bytes,
        filename: str,
        groq_client: Any = None,
        gemini_client: Any = None,
    ) -> TranscricaoDiarizada:
        assert audio_bytes == b"fake-ogg-content"
        assert filename == "consulta_real.ogg"
        return TranscricaoDiarizada(
            segmentos=[
                SegmentoFala(falante="MEDICO", texto="Qual é sua queixa hoje?"),
                SegmentoFala(
                    falante="PACIENTE",
                    texto="Dor no peito há 2 horas e alergia à Dipirona.",
                ),
            ],
            transcricao_completa=(
                "[MEDICO]: Qual é sua queixa hoje?\n"
                "[PACIENTE]: Dor no peito há 2 horas e alergia à Dipirona."
            ),
        )

    monkeypatch.setattr(
        orquestrador_service,
        "transcrever_e_diarizar_audio",
        mock_transcrever_e_diarizar,
    )

    response = client.post(
        "/api/consultas/processar-audio",
        data={
            "paciente_nome": "Ana Paula Souza",
            "paciente_whatsapp": "5521999998888",
            "consentimento_lgpd": "true",
        },
        files={"audio": ("consulta_real.ogg", b"fake-ogg-content", "audio/ogg")},
    )

    assert response.status_code == 201
    dados = response.json()
    assert dados["status"] == "AGUARDANDO_REVISAO"
    assert dados["paciente_nome"] == "Ana Paula Souza"
    assert len(dados["transcricao"]["segmentos"]) == 2
    assert len(dados["sugestoes_aprovadas"]) == 1
    assert len(dados["sugestoes_bloqueadas"]) == 1

    with session_factory() as db:
        salva = db.query(ConsultaDB).filter_by(uuid=dados["uuid"]).first()
        assert salva is not None
        assert salva.paciente_nome == "Ana Paula Souza"


def test_aprovacao_medica_e_acesso_documento_paciente(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, session_factory = test_client_e_session
    _configurar_mocks_pipeline(monkeypatch)

    resp_criacao = client.post(
        "/api/consultas/processar-simulacao",
        json={
            "paciente_nome": "João da Silva",
            "paciente_whatsapp": "5511977776666",
            "consentimento_lgpd": True,
            "caso_id": "caso_1_dor_toracica",
        },
    )
    assert resp_criacao.status_code == 201
    consulta = resp_criacao.json()
    consulta_uuid = consulta["uuid"]

    # Antes da aprovação médica, acesso público ao documento deve ser negado (403)
    resp_doc_antes = client.get(
        f"/api/consultas/{consulta_uuid}/documento-paciente"
    )
    assert resp_doc_antes.status_code == 403

    # UUID inexistente deve retornar 404 em ambas as rotas
    assert client.get("/api/consultas/uuid-inexistente").status_code == 404
    assert (
        client.get("/api/consultas/uuid-inexistente/documento-paciente").status_code
        == 404
    )

    # Aprovação médica (Human-in-the-Loop): marca ECG como aceito=True e mantém item rejeitado fora
    sugestao_ecg_aceita = {**consulta["sugestoes_aprovadas"][0], "aceito": True}
    sugestao_rejeitada = {
        **consulta["sugestoes_aprovadas"][0],
        "id": "sug-2",
        "nome": "Exame Recusado Pelo Médico",
        "aceito": False,
    }
    payload_aprovacao = {
        "anamnese": consulta["anamnese"],
        "sugestoes_aprovadas": [sugestao_ecg_aceita, sugestao_rejeitada],
        "documento_paciente": {
            "resumo_clinico": "Atendimento revisado pelo médico por dor torácica aguda.",
            "orientacoes_paciente": "Realizar ECG hoje e evitar Dipirona.",
            "exames_solicitados": ["Troponina I (manual)"],
            "prescricao_aprovada": ["Paracetamol 500mg se dor"],
        },
    }
    resp_aprov = client.put(
        f"/api/consultas/{consulta_uuid}/aprovar",
        json=payload_aprovacao,
    )
    assert resp_aprov.status_code == 200
    dados_aprov = resp_aprov.json()
    assert dados_aprov["status"] == "APROVADA"
    assert len(dados_aprov["sugestoes_aprovadas"]) == 1
    assert dados_aprov["sugestoes_aprovadas"][0]["aceito"] is True
    assert dados_aprov["documento_paciente"]["exames_solicitados"] == [
        "Eletrocardiograma de 12 derivações",
        "Troponina I (manual)",
    ]
    assert dados_aprov["documento_paciente"]["prescricao_aprovada"] == [
        "Paracetamol 500mg se dor"
    ]

    # Após aprovação, documento público do paciente fica liberado sem expor notas internas
    resp_doc_ok = client.get(
        f"/api/consultas/{consulta_uuid}/documento-paciente"
    )
    assert resp_doc_ok.status_code == 200
    doc_publico = resp_doc_ok.json()
    assert doc_publico["uuid"] == consulta_uuid
    assert doc_publico["status"] == "APROVADA"
    assert doc_publico["paciente_nome"] == "João da Silva"
    assert doc_publico["documento_paciente"]["orientacoes_paciente"] == (
        "Realizar ECG hoje e evitar Dipirona."
    )
    assert "sugestoes_bloqueadas" not in doc_publico
    assert "perguntas_sugeridas" not in doc_publico
    assert "transcricao" not in doc_publico

    # Simula expiração do prazo de 7 dias e confirma bloqueio 410 Gone
    with session_factory() as db:
        registro = db.query(ConsultaDB).filter_by(uuid=consulta_uuid).first()
        assert registro is not None
        registro.expira_em = datetime.now(timezone.utc) - timedelta(hours=1)
        db.commit()

    resp_expirado = client.get(
        f"/api/consultas/{consulta_uuid}/documento-paciente"
    )
    assert resp_expirado.status_code == 410


def test_listar_consultas_rascunho_e_complementar_audio(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _ = test_client_e_session
    _configurar_mocks_pipeline(monkeypatch)

    resp1 = client.post(
        "/api/consultas/processar-simulacao",
        json={
            "paciente_nome": "Paciente Um",
            "paciente_whatsapp": "5511911111111",
            "consentimento_lgpd": True,
            "caso_id": "caso_1_dor_toracica",
        },
    )
    resp2 = client.post(
        "/api/consultas/processar-simulacao",
        json={
            "paciente_nome": "Paciente Dois",
            "paciente_whatsapp": "5511922222222",
            "consentimento_lgpd": True,
            "caso_id": "caso_2_hipertensao",
        },
    )
    assert resp1.status_code == 201
    assert resp2.status_code == 201
    c1 = resp1.json()
    c2 = resp2.json()

    # GET /api/consultas retorna histórico paginado em ordem decrescente
    resp_lista = client.get("/api/consultas")
    assert resp_lista.status_code == 200
    dados_lista = resp_lista.json()
    assert dados_lista["total"] == 2
    assert dados_lista["page"] == 1
    assert dados_lista["per_page"] == 10
    assert dados_lista["total_pages"] == 1
    lista = dados_lista["items"]
    assert len(lista) == 2
    assert lista[0]["uuid"] == c2["uuid"]
    assert lista[0]["paciente_nome"] == "Paciente Dois"
    assert lista[0]["paciente_cpf"] is None
    assert lista[0]["status"] == "AGUARDANDO_REVISAO"
    assert lista[0]["queixa_principal"] == "Dor forte no peito há 2 horas"
    assert lista[1]["uuid"] == c1["uuid"]

    # PATCH /api/consultas/{uuid}/rascunho salva edições mantendo AGUARDANDO_REVISAO
    anamnese_editada = {**c1["anamnese"], "habitos": "Tabagista 1 maço/dia"}
    sugestao_marcada = [{**c1["sugestoes_aprovadas"][0], "aceito": True}]
    resp_rascunho = client.patch(
        f"/api/consultas/{c1['uuid']}/rascunho",
        json={
            "anamnese": anamnese_editada,
            "sugestoes_aprovadas": sugestao_marcada,
            "documento_paciente": {
                **c1["documento_paciente"],
                "orientacoes_paciente": "Rascunho parcial salvo pelo médico.",
            },
        },
    )
    assert resp_rascunho.status_code == 200
    dados_rasc = resp_rascunho.json()
    assert dados_rasc["status"] == "AGUARDANDO_REVISAO"
    assert dados_rasc["anamnese"]["habitos"] == "Tabagista 1 maço/dia"
    assert dados_rasc["sugestoes_aprovadas"][0]["aceito"] is True

    # POST /api/consultas/{uuid}/complementar-audio concatena segmentos e reexecuta pipeline
    segmentos_iniciais = len(c1["transcricao"]["segmentos"])

    def mock_complemento(
        audio_bytes: bytes,
        filename: str,
        groq_client: Any = None,
        gemini_client: Any = None,
    ) -> TranscricaoDiarizada:
        return TranscricaoDiarizada(
            segmentos=[
                SegmentoFala(
                    falante="MEDICO",
                    texto="A dor irradia para o braço esquerdo?",
                ),
                SegmentoFala(
                    falante="PACIENTE",
                    texto="Sim, um pouco para o ombro esquerdo.",
                ),
            ],
            transcricao_completa=(
                "[MEDICO]: A dor irradia para o braço esquerdo?\n"
                "[PACIENTE]: Sim, um pouco para o ombro esquerdo."
            ),
        )

    monkeypatch.setattr(
        orquestrador_service,
        "transcrever_e_diarizar_audio",
        mock_complemento,
    )

    resp_comp = client.post(
        f"/api/consultas/{c1['uuid']}/complementar-audio",
        files={"audio": ("complemento.webm", b"audio-complementar", "audio/webm")},
    )
    assert resp_comp.status_code == 200
    dados_comp = resp_comp.json()
    assert dados_comp["status"] == "AGUARDANDO_REVISAO"
    assert len(dados_comp["transcricao"]["segmentos"]) == segmentos_iniciais + 2
    assert "ombro esquerdo" in dados_comp["transcricao"]["transcricao_completa"]
    assert all(s["aceito"] is False for s in dados_comp["sugestoes_aprovadas"])
    assert dados_comp["documento_paciente"]["exames_solicitados"] == []


def test_cpf_normalizacao_validacao_e_migracao_sqlite(tmp_path: Path) -> None:
    assert normalizar_cpf("123.456.789-01") == "12345678901"
    assert normalizar_cpf("12345678901") == "12345678901"
    assert normalizar_cpf("") is None
    assert normalizar_cpf("   ") is None
    assert normalizar_cpf(None) is None

    assert validar_e_normalizar_cpf("123.456.789-01") == "12345678901"
    assert validar_e_normalizar_cpf("") is None
    assert validar_e_normalizar_cpf(None) is None

    with pytest.raises(ValueError, match="11 dígitos"):
        validar_e_normalizar_cpf("12345")

    with pytest.raises(ValueError, match="11 dígitos"):
        validar_e_normalizar_cpf("123.456.789-012")

    # Simula banco SQLite legado sem a coluna paciente_cpf e com registro pré-existente
    legacy_db = tmp_path / "legacy_verbis.db"
    legacy_engine = create_engine(
        f"sqlite:///{legacy_db}",
        connect_args={"check_same_thread": False},
    )
    try:
        with legacy_engine.begin() as conn:
            conn.execute(
                text(
                    """
                    CREATE TABLE consultas (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        uuid VARCHAR NOT NULL UNIQUE,
                        status VARCHAR NOT NULL,
                        paciente_nome VARCHAR NOT NULL,
                        paciente_whatsapp VARCHAR NOT NULL,
                        consentimento_lgpd BOOLEAN NOT NULL,
                        criado_em DATETIME,
                        expira_em DATETIME,
                        transcricao_json JSON NOT NULL,
                        anamnese_json JSON NOT NULL,
                        perguntas_sugeridas_json JSON NOT NULL,
                        sugestoes_aprovadas_json JSON NOT NULL,
                        sugestoes_bloqueadas_json JSON NOT NULL,
                        documento_paciente_json JSON NOT NULL
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    INSERT INTO consultas (
                        uuid, status, paciente_nome, paciente_whatsapp, consentimento_lgpd,
                        transcricao_json, anamnese_json, perguntas_sugeridas_json,
                        sugestoes_aprovadas_json, sugestoes_bloqueadas_json, documento_paciente_json
                    ) VALUES (
                        'uuid-legado-1', 'AGUARDANDO_REVISAO', 'Paciente Legado', '5511999999999', 1,
                        '{}', '{"queixa_principal": "Cefaleia"}', '[]', '[]', '[]', '{}'
                    )
                    """
                )
            )

        # Executa init_db duas vezes para garantir migração segura e idempotência
        init_db(legacy_engine)
        init_db(legacy_engine)

        with legacy_engine.connect() as conn:
            colunas = {
                row[1]
                for row in conn.execute(text("PRAGMA table_info(consultas)")).fetchall()
            }
            assert "paciente_cpf" in colunas

            indices = {
                row[1]
                for row in conn.execute(text("PRAGMA index_list(consultas)")).fetchall()
            }
            assert "ix_consultas_paciente_cpf" in indices

            registro = conn.execute(
                text(
                    "SELECT uuid, paciente_nome, paciente_cpf FROM consultas WHERE uuid = 'uuid-legado-1'"
                )
            ).fetchone()
            assert registro is not None
            assert registro[0] == "uuid-legado-1"
            assert registro[1] == "Paciente Legado"
            assert registro[2] is None
    finally:
        legacy_engine.dispose()


def test_paginacao_e_busca_por_nome_ou_cpf(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _ = test_client_e_session
    _configurar_mocks_pipeline(monkeypatch)

    def mock_transcrever_audio(
        audio_bytes: bytes,
        filename: str,
        groq_client: Any = None,
        gemini_client: Any = None,
    ) -> TranscricaoDiarizada:
        return TranscricaoDiarizada(
            segmentos=[
                SegmentoFala(falante="MEDICO", texto="Como está se sentindo?"),
                SegmentoFala(
                    falante="PACIENTE",
                    texto="Dor no peito há 2 horas.",
                ),
            ],
            transcricao_completa=(
                "[MEDICO]: Como está se sentindo?\n"
                "[PACIENTE]: Dor no peito há 2 horas."
            ),
        )

    monkeypatch.setattr(
        orquestrador_service,
        "transcrever_e_diarizar_audio",
        mock_transcrever_audio,
    )

    # Rejeição de CPF inválido em ambos os endpoints de criação
    resp_cpf_invalido_sim = client.post(
        "/api/consultas/processar-simulacao",
        json={
            "paciente_nome": "Teste Inválido",
            "paciente_cpf": "12345",
            "paciente_whatsapp": "5511900000000",
            "consentimento_lgpd": True,
            "caso_id": "caso_1_dor_toracica",
        },
    )
    assert resp_cpf_invalido_sim.status_code == 422

    resp_cpf_invalido_audio = client.post(
        "/api/consultas/processar-audio",
        data={
            "paciente_nome": "Teste Inválido",
            "paciente_cpf": "123.456",
            "paciente_whatsapp": "5511900000000",
            "consentimento_lgpd": "true",
        },
        files={"audio": ("consulta.webm", b"audio-bytes", "audio/webm")},
    )
    assert resp_cpf_invalido_audio.status_code == 400

    # Cria 4 consultas (2 do mesmo paciente com CPF formatado e limpo, 1 de outro CPF e 1 sem CPF)
    r1 = client.post(
        "/api/consultas/processar-simulacao",
        json={
            "paciente_nome": "Carlos Eduardo",
            "paciente_cpf": "123.456.789-01",
            "paciente_whatsapp": "5511911111111",
            "consentimento_lgpd": True,
            "caso_id": "caso_1_dor_toracica",
        },
    )
    assert r1.status_code == 201
    c1 = r1.json()
    assert c1["paciente_cpf"] == "12345678901"

    r2 = client.post(
        "/api/consultas/processar-audio",
        data={
            "paciente_nome": "Ana Beatriz",
            "paciente_cpf": "98765432100",
            "paciente_whatsapp": "5511922222222",
            "consentimento_lgpd": "true",
        },
        files={"audio": ("consulta2.webm", b"audio-ana", "audio/webm")},
    )
    assert r2.status_code == 201
    c2 = r2.json()
    assert c2["paciente_cpf"] == "98765432100"

    r3 = client.post(
        "/api/consultas/processar-simulacao",
        json={
            "paciente_nome": "Paciente Sem CPF",
            "paciente_whatsapp": "5511933333333",
            "consentimento_lgpd": True,
            "caso_id": "caso_2_hipertensao",
        },
    )
    assert r3.status_code == 201
    c3 = r3.json()
    assert c3["paciente_cpf"] is None

    r4 = client.post(
        "/api/consultas/processar-audio",
        data={
            "paciente_nome": "Carlos Eduardo",
            "paciente_cpf": "12345678901",
            "paciente_whatsapp": "5511911111111",
            "consentimento_lgpd": "true",
        },
        files={"audio": ("consulta4.webm", b"audio-carlos-2", "audio/webm")},
    )
    assert r4.status_code == 201
    c4 = r4.json()
    assert c4["paciente_cpf"] == "12345678901"

    # Paginação em GET /api/consultas (ordem decrescente: c4, c3, c2, c1)
    p1 = client.get("/api/consultas", params={"page": 1, "per_page": 2})
    assert p1.status_code == 200
    body_p1 = p1.json()
    assert body_p1["total"] == 4
    assert body_p1["page"] == 1
    assert body_p1["per_page"] == 2
    assert body_p1["total_pages"] == 2
    assert [item["uuid"] for item in body_p1["items"]] == [c4["uuid"], c3["uuid"]]
    assert body_p1["items"][0]["paciente_cpf"] == "12345678901"
    assert body_p1["items"][1]["paciente_cpf"] is None

    p2 = client.get("/api/consultas", params={"page": 2, "per_page": 2})
    assert p2.status_code == 200
    body_p2 = p2.json()
    assert body_p2["total"] == 4
    assert body_p2["page"] == 2
    assert body_p2["per_page"] == 2
    assert body_p2["total_pages"] == 2
    assert [item["uuid"] for item in body_p2["items"]] == [c2["uuid"], c1["uuid"]]

    # Busca via ?q= por nome parcial case-insensitive
    busca_nome = client.get("/api/consultas", params={"q": "carlos"})
    assert busca_nome.status_code == 200
    body_nome = busca_nome.json()
    assert body_nome["total"] == 2
    assert [item["uuid"] for item in body_nome["items"]] == [c4["uuid"], c1["uuid"]]

    # Busca via ?q= por CPF formatado (com pontos e traço) e parcial sem pontuação
    busca_cpf_fmt = client.get("/api/consultas", params={"q": "123.456.789-01"})
    assert busca_cpf_fmt.status_code == 200
    assert [item["uuid"] for item in busca_cpf_fmt.json()["items"]] == [
        c4["uuid"],
        c1["uuid"],
    ]

    busca_cpf_parcial = client.get("/api/consultas", params={"q": "987654"})
    assert busca_cpf_parcial.status_code == 200
    assert [item["uuid"] for item in busca_cpf_parcial.json()["items"]] == [c2["uuid"]]

    busca_vazia = client.get("/api/consultas", params={"q": "inexistente"})
    assert busca_vazia.status_code == 200
    assert busca_vazia.json()["total"] == 0
    assert busca_vazia.json()["total_pages"] == 0
    assert busca_vazia.json()["items"] == []

    # Rota dedicada GET /api/consultas/buscar
    resp_sem_filtro = client.get("/api/consultas/buscar")
    assert resp_sem_filtro.status_code == 400

    resp_cpf_so_pontuacao = client.get("/api/consultas/buscar", params={"cpf": "---"})
    assert resp_cpf_so_pontuacao.status_code == 400

    resp_por_cpf_fmt = client.get(
        "/api/consultas/buscar", params={"cpf": "123.456.789-01"}
    )
    assert resp_por_cpf_fmt.status_code == 200
    assert [item["uuid"] for item in resp_por_cpf_fmt.json()] == [c4["uuid"], c1["uuid"]]

    resp_por_cpf_limpo = client.get(
        "/api/consultas/buscar", params={"cpf": "12345678901"}
    )
    assert resp_por_cpf_limpo.status_code == 200
    assert [item["uuid"] for item in resp_por_cpf_limpo.json()] == [
        c4["uuid"],
        c1["uuid"],
    ]

    resp_por_nome = client.get("/api/consultas/buscar", params={"nome": "beatriz"})
    assert resp_por_nome.status_code == 200
    assert [item["uuid"] for item in resp_por_nome.json()] == [c2["uuid"]]


def test_documento_paciente_rascunho_completo_com_sinais_alerta() -> None:
    anamnese = _anamnese_padrao()
    doc = orquestrador_service._montar_documento_paciente_rascunho(
        anamnese=anamnese,
        sugestoes_aprovadas=[],
    )

    assert "Motivo do atendimento:" in doc.resumo_clinico
    assert "Dor retroesternal opressiva" in doc.resumo_clinico
    assert "Hipertensão arterial há 10 anos" in doc.resumo_clinico
    assert "Enalapril 10mg pela manhã" in doc.resumo_clinico
    assert "Dipirona" in doc.resumo_clinico

    assert "Cuidados gerais e seguimento:" in doc.orientacoes_paciente
    assert "Sinais de alerta" in doc.orientacoes_paciente
    assert "Falta de ar intensa" in doc.orientacoes_paciente
    assert "reação alérgica" in doc.orientacoes_paciente
    assert "Dipirona" in doc.orientacoes_paciente

    # Princípio Human-in-the-Loop preservado antes da aprovação médica
    assert doc.exames_solicitados == []
    assert doc.prescricao_aprovada == []


def _aprovar_consulta_padrao(client: TestClient, consulta: dict[str, Any]) -> None:
    resp_aprov = client.put(
        f"/api/consultas/{consulta['uuid']}/aprovar",
        json={
            "anamnese": consulta["anamnese"],
            "sugestoes_aprovadas": [],
            "documento_paciente": {
                "resumo_clinico": "Atendimento revisado pelo médico.",
                "orientacoes_paciente": "Retornar se houver piora.",
                "exames_solicitados": [],
                "prescricao_aprovada": [],
            },
        },
    )
    assert resp_aprov.status_code == 200


def test_acessibilidade_libras_persistida_e_exposta_no_documento_paciente(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, session_factory = test_client_e_session
    _configurar_mocks_pipeline(monkeypatch)

    def mock_transcrever_e_diarizar(
        audio_bytes: bytes,
        filename: str,
        groq_client: Any = None,
        gemini_client: Any = None,
    ) -> TranscricaoDiarizada:
        return TranscricaoDiarizada(
            segmentos=[
                SegmentoFala(falante="MEDICO", texto="O que trouxe a senhora hoje?"),
                SegmentoFala(falante="PACIENTE", texto="Dor no peito há 2 horas."),
            ],
            transcricao_completa=(
                "[MEDICO]: O que trouxe a senhora hoje?\n"
                "[PACIENTE]: Dor no peito há 2 horas."
            ),
        )

    monkeypatch.setattr(
        orquestrador_service,
        "transcrever_e_diarizar_audio",
        mock_transcrever_e_diarizar,
    )

    # 1) Simulação COM acessibilidade em Libras
    resp_libras = client.post(
        "/api/consultas/processar-simulacao",
        json={
            "paciente_nome": "Marina Libras",
            "paciente_whatsapp": "5579999990000",
            "consentimento_lgpd": True,
            "caso_id": "caso_1_dor_toracica",
            "acessibilidade_libras": True,
        },
    )
    assert resp_libras.status_code == 201
    consulta_libras = resp_libras.json()
    assert consulta_libras["acessibilidade_libras"] is True

    # 2) Simulação padrão (sem o campo) => False por padrão
    resp_padrao = client.post(
        "/api/consultas/processar-simulacao",
        json={
            "paciente_nome": "Paulo Padrão",
            "paciente_whatsapp": "5579988880000",
            "consentimento_lgpd": True,
            "caso_id": "caso_1_dor_toracica",
        },
    )
    assert resp_padrao.status_code == 201
    consulta_padrao = resp_padrao.json()
    assert consulta_padrao["acessibilidade_libras"] is False

    # 3) Áudio multipart com acessibilidade_libras=true
    resp_audio = client.post(
        "/api/consultas/processar-audio",
        data={
            "paciente_nome": "Clara Áudio",
            "paciente_whatsapp": "5579977770000",
            "consentimento_lgpd": "true",
            "acessibilidade_libras": "true",
        },
        files={"audio": ("consulta.webm", b"fake-webm", "audio/webm")},
    )
    assert resp_audio.status_code == 201
    consulta_audio = resp_audio.json()
    assert consulta_audio["acessibilidade_libras"] is True

    # 4) Áudio multipart sem o campo => False por padrão
    resp_audio_padrao = client.post(
        "/api/consultas/processar-audio",
        data={
            "paciente_nome": "Rui Áudio",
            "paciente_whatsapp": "5579966660000",
            "consentimento_lgpd": "true",
        },
        files={"audio": ("consulta.webm", b"fake-webm", "audio/webm")},
    )
    assert resp_audio_padrao.status_code == 201
    assert resp_audio_padrao.json()["acessibilidade_libras"] is False

    # GET /api/consultas/{uuid} e listagem paginada também expõem a flag
    assert (
        client.get(f"/api/consultas/{consulta_libras['uuid']}").json()[
            "acessibilidade_libras"
        ]
        is True
    )
    listagem = client.get("/api/consultas", params={"per_page": 50}).json()
    flags = {item["uuid"]: item["acessibilidade_libras"] for item in listagem["items"]}
    assert flags[consulta_libras["uuid"]] is True
    assert flags[consulta_padrao["uuid"]] is False
    assert flags[consulta_audio["uuid"]] is True

    # Documento público do paciente reflete a flag após aprovação médica
    _aprovar_consulta_padrao(client, consulta_libras)
    _aprovar_consulta_padrao(client, consulta_padrao)

    doc_libras = client.get(
        f"/api/consultas/{consulta_libras['uuid']}/documento-paciente"
    )
    assert doc_libras.status_code == 200
    assert doc_libras.json()["acessibilidade_libras"] is True

    doc_padrao = client.get(
        f"/api/consultas/{consulta_padrao['uuid']}/documento-paciente"
    )
    assert doc_padrao.status_code == 200
    assert doc_padrao.json()["acessibilidade_libras"] is False

    with session_factory() as db:
        salva = db.query(ConsultaDB).filter_by(uuid=consulta_libras["uuid"]).first()
        assert salva is not None
        assert salva.acessibilidade_libras is True
        padrao = db.query(ConsultaDB).filter_by(uuid=consulta_padrao["uuid"]).first()
        assert padrao is not None
        assert padrao.acessibilidade_libras is False


def test_transcrever_tempo_real_retorna_texto_do_chunk(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, session_factory = test_client_e_session
    chamadas: list[tuple[bytes, str]] = []

    def mock_transcrever_audio(
        audio_bytes: bytes,
        filename: str,
        groq_client: Any = None,
    ) -> str:
        chamadas.append((audio_bytes, filename))
        return "Estou com dor de cabeça desde ontem."

    def falhar_se_pipeline_chamado(*args: Any, **kwargs: Any) -> None:
        raise AssertionError("Pipeline completo não deve rodar na transcrição ao vivo.")

    monkeypatch.setattr(consultas_router, "transcrever_audio", mock_transcrever_audio)
    monkeypatch.setattr(
        orquestrador_service, "transcrever_e_diarizar_audio", falhar_se_pipeline_chamado
    )

    resposta = client.post(
        "/api/consultas/transcrever-tempo-real",
        files={"audio": ("trecho-1.webm", b"chunk-de-audio", "audio/webm")},
    )
    assert resposta.status_code == 200
    assert resposta.json() == {"texto": "Estou com dor de cabeça desde ontem."}
    assert chamadas == [(b"chunk-de-audio", "trecho-1.webm")]

    # Chunk vazio devolve texto vazio sem acionar o provedor STT
    resposta_vazia = client.post(
        "/api/consultas/transcrever-tempo-real",
        files={"audio": ("vazio.webm", b"", "audio/webm")},
    )
    assert resposta_vazia.status_code == 200
    assert resposta_vazia.json() == {"texto": ""}
    assert len(chamadas) == 1

    # Rota estática não colide com /{uuid} nem persiste consultas
    with session_factory() as db:
        assert db.query(ConsultaDB).count() == 0


def test_transcrever_audio_servico_leve_sem_diarizacao() -> None:
    class _Transcricoes:
        def __init__(self) -> None:
            self.kwargs: dict[str, Any] = {}

        def create(self, **kwargs: Any) -> str:
            self.kwargs = kwargs
            return "  Tenho   alergia a dipirona.  "

    class _GroqFake:
        def __init__(self) -> None:
            self.audio = type("Audio", (), {"transcriptions": _Transcricoes()})()

    groq_fake = _GroqFake()
    texto = transcricao_service.transcrever_audio(
        b"bytes", "trecho.webm", groq_client=groq_fake
    )
    assert texto == "Tenho alergia a dipirona."
    assert groq_fake.audio.transcriptions.kwargs["model"] == "whisper-large-v3-turbo"
    assert groq_fake.audio.transcriptions.kwargs["language"] == "pt"

    assert transcricao_service.transcrever_audio(b"", "x.webm", groq_client=groq_fake) == ""
    assert transcricao_service.limpar_texto_tempo_real(
        "Legendas pela comunidade Amara.org"
    ) == ""


def test_migracao_sqlite_adiciona_acessibilidade_libras(tmp_path: Path) -> None:
    legacy_db = tmp_path / "legacy_libras.db"
    legacy_engine = create_engine(
        f"sqlite:///{legacy_db}",
        connect_args={"check_same_thread": False},
    )
    try:
        with legacy_engine.begin() as conn:
            conn.execute(
                text(
                    """
                    CREATE TABLE consultas (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        uuid VARCHAR NOT NULL UNIQUE,
                        status VARCHAR NOT NULL,
                        paciente_nome VARCHAR NOT NULL,
                        paciente_cpf VARCHAR(11),
                        paciente_whatsapp VARCHAR NOT NULL,
                        consentimento_lgpd BOOLEAN NOT NULL,
                        criado_em DATETIME,
                        expira_em DATETIME,
                        transcricao_json JSON NOT NULL,
                        anamnese_json JSON NOT NULL,
                        perguntas_sugeridas_json JSON NOT NULL,
                        sugestoes_aprovadas_json JSON NOT NULL,
                        sugestoes_bloqueadas_json JSON NOT NULL,
                        documento_paciente_json JSON NOT NULL
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    INSERT INTO consultas (
                        uuid, status, paciente_nome, paciente_whatsapp, consentimento_lgpd,
                        transcricao_json, anamnese_json, perguntas_sugeridas_json,
                        sugestoes_aprovadas_json, sugestoes_bloqueadas_json, documento_paciente_json
                    ) VALUES (
                        'uuid-legado-libras', 'APROVADA', 'Paciente Antigo', '5579999999999', 1,
                        '{}', '{"queixa_principal": "Tosse"}', '[]', '[]', '[]', '{}'
                    )
                    """
                )
            )

        init_db(legacy_engine)
        init_db(legacy_engine)

        with legacy_engine.connect() as conn:
            colunas = {
                row[1]
                for row in conn.execute(text("PRAGMA table_info(consultas)")).fetchall()
            }
            assert "acessibilidade_libras" in colunas

            registro = conn.execute(
                text(
                    "SELECT paciente_nome, acessibilidade_libras FROM consultas "
                    "WHERE uuid = 'uuid-legado-libras'"
                )
            ).fetchone()
            assert registro is not None
            assert registro[0] == "Paciente Antigo"
            assert registro[1] == 0
    finally:
        legacy_engine.dispose()



DADOS_PACIENTE_AUDIO = {
    "paciente_nome": "Carlos Mendes",
    "paciente_whatsapp": "5511999999999",
    "consentimento_lgpd": "true",
}


def test_processar_audio_responde_503_amigavel_quando_ia_esta_indisponivel(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, session_factory = test_client_e_session

    async def _ia_indisponivel(**_kwargs: Any) -> Any:
        raise ServicoIAIndisponivelError(
            MENSAGEM_IA_SOBRECARREGADA, tentar_novamente_em=12.3
        )

    monkeypatch.setattr(
        consultas_router, "processar_consulta_audio", _ia_indisponivel
    )

    resposta = client.post(
        "/api/consultas/processar-audio",
        data=DADOS_PACIENTE_AUDIO,
        files={"audio": ("consulta.webm", b"audio-bytes", "audio/webm")},
        headers={"Origin": "http://localhost:5173"},
    )

    assert resposta.status_code == 503
    detalhe = resposta.json()["detail"]
    assert detalhe.startswith(MENSAGEM_IA_SOBRECARREGADA)
    assert "Aguarde cerca de 15 segundos" in detalhe
    assert resposta.headers["retry-after"] == "13"
    assert resposta.headers["access-control-allow-origin"] == "http://localhost:5173"
    with session_factory() as db:
        assert db.query(ConsultaDB).count() == 0


def test_erro_inesperado_volta_como_json_500_com_cors(
    test_client_e_session: tuple[TestClient, sessionmaker[Session]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _ = test_client_e_session

    async def _falha_inesperada(**_kwargs: Any) -> Any:
        raise KeyError("campo_inexistente")

    monkeypatch.setattr(
        consultas_router, "processar_consulta_audio", _falha_inesperada
    )

    resposta = client.post(
        "/api/consultas/processar-audio",
        data=DADOS_PACIENTE_AUDIO,
        files={"audio": ("consulta.webm", b"audio-bytes", "audio/webm")},
        headers={"Origin": "http://localhost:5173"},
    )

    # Sem o middleware, o 500 sairia sem CORS e o navegador só veria "Failed to fetch"
    assert resposta.status_code == 500
    assert resposta.json()["detail"] == MENSAGEM_ERRO_INESPERADO
    assert resposta.headers["access-control-allow-origin"] == "http://localhost:5173"


@pytest.mark.parametrize(
    ("espera", "trecho"),
    [
        (None, "Tente novamente em instantes."),
        (3.2, "Aguarde cerca de 5 segundos"),
        (61.0, "Aguarde cerca de 65 segundos"),
        (410.8, "Tente novamente em cerca de 7 minutos."),
        (5400.0, "tente novamente mais tarde"),
    ],
)
def test_mensagem_de_ia_indisponivel_orienta_quando_tentar_de_novo(
    espera: float | None,
    trecho: str,
) -> None:
    mensagem = montar_mensagem_servico_ia(
        ServicoIAIndisponivelError(
            MENSAGEM_IA_SOBRECARREGADA, tentar_novamente_em=espera
        )
    )
    assert mensagem.startswith(MENSAGEM_IA_SOBRECARREGADA)
    assert trecho in mensagem
