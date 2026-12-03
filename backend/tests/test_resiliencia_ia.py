"""Resiliência da cadeia de IA (Groq/Gemini/Whisper) sob limite de uso e sobrecarga.

Cenários baseados nos erros reais vistos na apresentação: 413 "Request too
large" da Groq, 429 de limite por minuto e Gemini em alta demanda (503).
"""

import json
import re
from collections.abc import Generator
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from pydantic import BaseModel, Field

from app.config import settings
from app.schemas import AnamneseEstruturada, SegmentoFala
from app.services import llm_service, transcricao_service
from app.services.llm_service import (
    MENSAGEM_IA_RESPOSTA_INVALIDA,
    MENSAGEM_IA_SOBRECARREGADA,
    ServicoIAIndisponivelError,
)
from app.services.transcricao_service import (
    GROQ_STT_PROMPT,
    MENSAGEM_STT_INDISPONIVEL,
    DiarizacaoLLMOutput,
)

GROQ_PRINCIPAIS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"]
GROQ_RESERVA = "llama-3.3-70b-versatile"


class RespostaClinica(BaseModel):
    resumo: str
    prioridade: str


class ErroProvedor(Exception):
    """Simula o erro HTTP de um SDK (status + mensagem real do provedor)."""

    def __init__(self, status_code: int, mensagem: str) -> None:
        super().__init__(f"Error code: {status_code} - {mensagem}")
        self.status_code = status_code


class RelogioFalso:
    """Substitui o módulo `time` do llm_service: sleep avança o relógio."""

    def __init__(self) -> None:
        self.agora = 10_000.0
        self.sleeps: list[float] = []

    def monotonic(self) -> float:
        return self.agora

    def sleep(self, segundos: float) -> None:
        self.sleeps.append(segundos)
        self.agora += segundos


@pytest.fixture(autouse=True)
def _cadeia_padrao(monkeypatch: pytest.MonkeyPatch) -> Generator[None, None, None]:
    llm_service.resetar_circuit_breaker()
    monkeypatch.setattr(settings, "LLM_PRIMARY_PROVIDER", "groq")
    monkeypatch.setattr(settings, "GROQ_LLM_MODEL", GROQ_PRINCIPAIS[0])
    monkeypatch.setattr(settings, "GROQ_FALLBACK_MODELS", list(GROQ_PRINCIPAIS))
    monkeypatch.setattr(settings, "GROQ_RESERVA_MODELS", [GROQ_RESERVA])
    monkeypatch.setattr(settings, "GEMINI_MODEL", "gemini-3.8-flash")
    monkeypatch.setattr(
        settings,
        "GEMINI_FALLBACK_MODELS",
        ["gemini-3.6-flash", "gemini-3.5-flash-lite"],
    )
    monkeypatch.setattr(settings, "LLM_CIRCUIT_BREAKER_COOLDOWN_SEGUNDOS", 300)
    monkeypatch.setattr(settings, "LLM_ESPERA_MAXIMA_SEGUNDOS", 40)
    yield
    llm_service.resetar_circuit_breaker()


@pytest.fixture()
def relogio(monkeypatch: pytest.MonkeyPatch) -> RelogioFalso:
    falso = RelogioFalso()
    monkeypatch.setattr(llm_service, "time", falso)
    return falso


def _resposta_groq(payload: BaseModel) -> SimpleNamespace:
    return SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=payload.model_dump_json()))]
    )


def _erro_413(modelo: str) -> ErroProvedor:
    return ErroProvedor(
        413,
        "{'error': {'message': 'Request too large for model `"
        + modelo
        + "` in organization `org_teste` service tier `on_demand` on tokens per minute "
        "(TPM): Limit 8000, Requested 9512, please reduce your message size and try again.', "
        "'type': 'tokens', 'code': 'rate_limit_exceeded'}}",
    )


def _erro_429_tpm(modelo: str, espera: str) -> ErroProvedor:
    return ErroProvedor(
        429,
        "{'error': {'message': 'Rate limit reached for model `"
        + modelo
        + "` in organization `org_teste` service tier `on_demand` on tokens per minute "
        f"(TPM): Limit 8000, Used 7100, Requested 2205. Please try again in {espera}. "
        "Need more tokens? Upgrade to Dev Tier today.', 'type': 'tokens', "
        "'code': 'rate_limit_exceeded'}}",
    )


def _erro_503_gemini() -> ErroProvedor:
    return ErroProvedor(
        503,
        "UNAVAILABLE. {'error': {'code': 503, 'message': 'This model is currently "
        "experiencing high demand. Spikes in demand are usually temporary. Please try "
        "again later.', 'status': 'UNAVAILABLE'}}",
    )


def _erro_429_whisper(modelo: str, espera: str) -> ErroProvedor:
    return ErroProvedor(
        429,
        "{'error': {'message': 'Rate limit reached for model `"
        + modelo
        + "` in organization `org_teste` service tier `on_demand` on audio seconds per "
        f"hour (ASH): Limit 7200, Used 7195, Requested 10. Please try again in {espera}.', "
        "'type': 'seconds', 'code': 'rate_limit_exceeded'}}",
    )


def _modelos_groq(groq_mock: MagicMock) -> list[str]:
    return [c.kwargs["model"] for c in groq_mock.chat.completions.create.call_args_list]


def _modelos_gemini(gemini_mock: MagicMock) -> list[str]:
    return [c.kwargs["model"] for c in gemini_mock.models.generate_content.call_args_list]


def test_413_request_too_large_pula_modelo_sem_abrir_circuit_breaker(
    relogio: RelogioFalso,
) -> None:
    esperado = RespostaClinica(resumo="Anamnese extensa", prioridade="ALTA")
    groq_mock = MagicMock()
    groq_mock.chat.completions.create.side_effect = [
        _erro_413("openai/gpt-oss-120b"),
        _resposta_groq(esperado),
        _resposta_groq(esperado),
    ]

    primeira = llm_service.gerar_estruturado(
        "Instrução", "Consulta longa", RespostaClinica, groq_client=groq_mock
    )
    segunda = llm_service.gerar_estruturado(
        "Instrução", "Consulta curta", RespostaClinica, groq_client=groq_mock
    )

    assert primeira == esperado
    assert segunda == esperado
    # O 413 só desvia esta requisição; a seguinte volta a usar o 120b
    assert _modelos_groq(groq_mock) == [
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
        "openai/gpt-oss-120b",
    ]
    assert not llm_service.modelo_em_espera("groq:openai/gpt-oss-120b")
    assert relogio.sleeps == []


def test_429_por_minuto_respeita_prazo_informado_em_vez_de_travar_por_300s(
    relogio: RelogioFalso,
) -> None:
    esperado = RespostaClinica(resumo="Cefaleia há 2 dias", prioridade="MEDIA")
    groq_mock = MagicMock()
    groq_mock.chat.completions.create.side_effect = [
        _erro_429_tpm("openai/gpt-oss-120b", "7.5s"),
        _resposta_groq(esperado),
    ]

    resultado = llm_service.gerar_estruturado(
        "Instrução", "Consulta", RespostaClinica, groq_client=groq_mock
    )

    assert resultado == esperado
    assert llm_service.segundos_ate_liberacao(
        ["groq:openai/gpt-oss-120b"]
    ) == pytest.approx(8.5)
    relogio.agora += 9
    assert not llm_service.modelo_em_espera("groq:openai/gpt-oss-120b")


@pytest.mark.parametrize(
    ("mensagem", "esperado"),
    [
        ("Please try again in 7.5s. Need more tokens?", 7.5),
        ("tokens per day (TPD): Limit 200000. Please try again in 6m50.832s.", 410.832),
        ("429 RESOURCE_EXHAUSTED. Please retry in 41.469479568s.", 41.469479568),
        ("{'@type': 'type.googleapis.com/google.rpc.RetryInfo', 'retryDelay': '41s'}", 41.0),
        ("try again in 1h2m3s", 3723.0),
        ("Please try again in 450ms", 0.45),
        ("429 rate_limit_exceeded on gpt-oss-120b", None),
    ],
)
def test_extrai_prazo_de_nova_tentativa_nos_formatos_groq_e_gemini(
    mensagem: str,
    esperado: float | None,
) -> None:
    resultado = llm_service._extrair_retry_delay_segundos(RuntimeError(mensagem))
    if esperado is None:
        assert resultado is None
    else:
        assert resultado == pytest.approx(esperado)


def test_gemini_em_alta_demanda_cai_no_modelo_reserva_do_gemini(
    relogio: RelogioFalso,
) -> None:
    # Cenário do erro da apresentação: Groq sem cota por minuto (e qwen com 413)
    # e Gemini principal respondendo 503 "high demand".
    esperado = RespostaClinica(resumo="Dor torácica", prioridade="ALTA")
    groq_mock = MagicMock()
    groq_mock.chat.completions.create.side_effect = [
        _erro_429_tpm("openai/gpt-oss-120b", "20s"),
        _erro_429_tpm("openai/gpt-oss-20b", "20s"),
        _erro_413("qwen/qwen3.8-27b"),
    ]
    gemini_mock = MagicMock()
    gemini_mock.models.generate_content.side_effect = [
        _erro_503_gemini(),
        _erro_503_gemini(),
        SimpleNamespace(parsed=esperado, text=None),
    ]

    resultado = llm_service.gerar_estruturado(
        "Instrução",
        "Consulta",
        RespostaClinica,
        gemini_client=gemini_mock,
        groq_client=groq_mock,
    )

    assert resultado == esperado
    assert _modelos_groq(groq_mock) == GROQ_PRINCIPAIS
    assert _modelos_gemini(gemini_mock) == [
        "gemini-3.8-flash",
        "gemini-3.8-flash",
        "gemini-3.6-flash",
    ]
    assert relogio.sleeps == [1.5]
    # Gemini principal sai da cadeia por pouco tempo; qwen (413) não é travado
    assert llm_service.segundos_ate_liberacao(
        ["gemini:gemini-3.8-flash"]
    ) == pytest.approx(llm_service.COOLDOWN_SOBRECARGA_SEGUNDOS)
    assert not llm_service.modelo_em_espera("groq:qwen/qwen3.8-27b")
    assert not llm_service.modelo_em_espera("groq")


def test_reserva_llama_da_groq_e_a_ultima_alternativa_da_cadeia(
    relogio: RelogioFalso,
) -> None:
    esperado = RespostaClinica(resumo="Febre há 3 dias", prioridade="MEDIA")
    groq_mock = MagicMock()
    groq_mock.chat.completions.create.side_effect = [
        _erro_413("openai/gpt-oss-120b"),
        _erro_413("openai/gpt-oss-20b"),
        _erro_413("qwen/qwen3.8-27b"),
        _resposta_groq(esperado),
    ]
    gemini_mock = MagicMock()
    gemini_mock.models.generate_content.side_effect = [_erro_503_gemini()] * 6

    resultado = llm_service.gerar_estruturado(
        "Instrução",
        "Consulta",
        RespostaClinica,
        gemini_client=gemini_mock,
        groq_client=groq_mock,
    )

    assert resultado == esperado
    assert _modelos_groq(groq_mock) == [*GROQ_PRINCIPAIS, GROQ_RESERVA]
    assert _modelos_gemini(gemini_mock) == [
        "gemini-3.8-flash",
        "gemini-3.8-flash",
        "gemini-3.6-flash",
        "gemini-3.6-flash",
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash-lite",
    ]
    assert relogio.sleeps == [1.5, 1.5, 1.5]


def test_aguarda_liberacao_do_limite_por_minuto_e_faz_nova_rodada(
    relogio: RelogioFalso,
) -> None:
    esperado = RespostaClinica(resumo="Tosse seca", prioridade="BAIXA")
    groq_mock = MagicMock()
    groq_mock.chat.completions.create.side_effect = [
        _erro_429_tpm("openai/gpt-oss-120b", "2s"),
        _erro_429_tpm("openai/gpt-oss-20b", "2s"),
        _erro_429_tpm("qwen/qwen3.8-27b", "2s"),
        _erro_429_tpm(GROQ_RESERVA, "2s"),
        _resposta_groq(esperado),
    ]

    resultado = llm_service.gerar_estruturado(
        "Instrução", "Consulta", RespostaClinica, groq_client=groq_mock
    )

    assert resultado == esperado
    assert _modelos_groq(groq_mock) == [
        *GROQ_PRINCIPAIS,
        GROQ_RESERVA,
        "openai/gpt-oss-120b",
    ]
    assert relogio.sleeps == [pytest.approx(3.05)]


def test_cadeia_sem_cota_diaria_falha_rapido_informando_quando_tentar(
    relogio: RelogioFalso,
) -> None:
    groq_mock = MagicMock()
    groq_mock.chat.completions.create.side_effect = [
        _erro_429_tpm(modelo, "6m50.832s") for modelo in [*GROQ_PRINCIPAIS, GROQ_RESERVA]
    ]

    with pytest.raises(ServicoIAIndisponivelError) as exc_info:
        llm_service.gerar_estruturado(
            "Instrução", "Consulta", RespostaClinica, groq_client=groq_mock
        )

    erro = exc_info.value
    assert isinstance(erro, RuntimeError)
    assert str(erro) == MENSAGEM_IA_SOBRECARREGADA
    assert erro.tentar_novamente_em == pytest.approx(411.832)
    assert relogio.sleeps == []
    assert groq_mock.chat.completions.create.call_count == 4


def test_respostas_invalidas_em_toda_a_cadeia_geram_erro_de_resposta_invalida(
    relogio: RelogioFalso,
) -> None:
    groq_mock = MagicMock()
    groq_mock.chat.completions.create.return_value = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content="sem json aqui"))]
    )

    with pytest.raises(ServicoIAIndisponivelError) as exc_info:
        llm_service.gerar_estruturado(
            "Instrução", "Consulta", RespostaClinica, groq_client=groq_mock
        )

    assert str(exc_info.value) == MENSAGEM_IA_RESPOSTA_INVALIDA
    assert exc_info.value.tentar_novamente_em is None
    assert isinstance(exc_info.value.__cause__, ValueError)
    assert groq_mock.chat.completions.create.call_count == 4
    assert relogio.sleeps == []


def test_schema_compacto_no_prompt_da_groq_preserva_descricoes_e_restricoes() -> None:
    class Exame(BaseModel):
        nome: str = Field(description="Nome do exame conforme a diretriz")
        codigo: str | None = None

    class SaidaExames(BaseModel):
        exames: list[Exame]
        observacao: str | None = Field(
            default=None, description="Somente o que foi dito na consulta"
        )

    saida = SaidaExames(exames=[Exame(nome="Hemograma")], observacao=None)
    groq_mock = MagicMock()
    groq_mock.chat.completions.create.return_value = _resposta_groq(saida)

    resultado = llm_service.gerar_estruturado(
        "Instrução", "Consulta", SaidaExames, groq_client=groq_mock
    )

    assert resultado == saida
    prompt = groq_mock.chat.completions.create.call_args.kwargs["messages"][0]["content"]
    schema_texto = prompt.split("seguindo exatamente este JSON Schema:\n", 1)[1]
    schema = json.loads(schema_texto)
    assert '"title"' not in schema_texto
    assert schema["required"] == ["exames"]
    assert schema["properties"]["observacao"] == {
        "type": ["string", "null"],
        "description": "Somente o que foi dito na consulta",
    }
    assert schema["$defs"]["Exame"]["required"] == ["nome"]
    assert schema["$defs"]["Exame"]["properties"]["codigo"] == {
        "type": ["string", "null"]
    }
    assert (
        schema["$defs"]["Exame"]["properties"]["nome"]["description"]
        == "Nome do exame conforme a diretriz"
    )


def test_schema_compacto_da_anamnese_reduz_tokens_sem_perder_descricoes() -> None:
    original = json.dumps(
        AnamneseEstruturada.model_json_schema(),
        ensure_ascii=False,
        separators=(",", ":"),
    )
    compacto = llm_service._schema_compacto_json(AnamneseEstruturada)

    assert len(compacto) < 0.6 * len(original)
    descricoes = re.findall(r'"description":"((?:[^"\\]|\\.)*)"', original)
    for descricao in descricoes:
        assert descricao in compacto


def test_stt_usa_whisper_large_v3_quando_o_turbo_atinge_o_limite(
    relogio: RelogioFalso,
) -> None:
    groq_mock = MagicMock()
    groq_mock.audio.transcriptions.create.side_effect = [
        _erro_429_whisper("whisper-large-v3-turbo", "30s"),
        "Estou com dor no peito.",
        "Desde ontem à noite.",
    ]

    primeiro = transcricao_service.transcrever_audio(
        b"trecho-1", "trecho.webm", groq_client=groq_mock
    )
    segundo = transcricao_service.transcrever_audio(
        b"trecho-2", "trecho.webm", groq_client=groq_mock
    )

    assert primeiro == "Estou com dor no peito."
    assert segundo == "Desde ontem à noite."
    chamadas = groq_mock.audio.transcriptions.create.call_args_list
    assert [c.kwargs["model"] for c in chamadas] == [
        "whisper-large-v3-turbo",
        "whisper-large-v3",
        "whisper-large-v3",
    ]
    assert all(c.kwargs["prompt"] == GROQ_STT_PROMPT for c in chamadas)
    assert all(c.kwargs["language"] == "pt" for c in chamadas)
    assert relogio.sleeps == []


def test_legenda_ao_vivo_nao_espera_quando_os_dois_whisper_estao_ocupados(
    relogio: RelogioFalso,
) -> None:
    groq_mock = MagicMock()
    groq_mock.audio.transcriptions.create.side_effect = [
        _erro_429_whisper("whisper-large-v3-turbo", "30s"),
        _erro_429_whisper("whisper-large-v3", "30s"),
    ]

    with pytest.raises(ServicoIAIndisponivelError) as exc_info:
        transcricao_service.transcrever_audio(
            b"trecho", "trecho.webm", groq_client=groq_mock
        )

    assert str(exc_info.value) == MENSAGEM_STT_INDISPONIVEL
    assert exc_info.value.tentar_novamente_em == pytest.approx(31.0)
    assert relogio.sleeps == []

    # Enquanto os dois estão em cooldown, o próximo trecho nem chama a Groq
    with pytest.raises(ServicoIAIndisponivelError):
        transcricao_service.transcrever_audio(
            b"trecho", "trecho.webm", groq_client=groq_mock
        )
    assert groq_mock.audio.transcriptions.create.call_count == 2


def test_transcricao_da_consulta_aguarda_o_whisper_liberar(
    relogio: RelogioFalso,
) -> None:
    groq_mock = MagicMock()
    groq_mock.audio.transcriptions.create.side_effect = [
        _erro_429_whisper("whisper-large-v3-turbo", "5s"),
        _erro_429_whisper("whisper-large-v3", "5s"),
        "Bom dia. Estou com febre desde ontem.",
    ]
    gemini_mock = MagicMock()
    gemini_mock.models.generate_content.return_value = SimpleNamespace(
        parsed=DiarizacaoLLMOutput(
            segmentos=[
                SegmentoFala(falante="PACIENTE", texto="Bom dia. Estou com febre desde ontem.")
            ]
        ),
        text=None,
    )

    resultado = transcricao_service.transcrever_e_diarizar_audio(
        b"audio",
        "consulta.webm",
        groq_client=groq_mock,
        gemini_client=gemini_mock,
    )

    assert resultado.transcricao_completa == (
        "[PACIENTE]: Bom dia. Estou com febre desde ontem."
    )
    assert relogio.sleeps == [pytest.approx(6.05)]


def test_audio_invalido_vira_erro_de_validacao_sem_trocar_de_modelo() -> None:
    groq_mock = MagicMock()
    groq_mock.audio.transcriptions.create.side_effect = [
        ErroProvedor(
            400,
            "{'error': {'message': 'could not process file - is it a valid media file?', "
            "'type': 'invalid_request_error'}}",
        )
    ]

    with pytest.raises(ValueError, match="corrompido"):
        transcricao_service.transcrever_e_diarizar_audio(
            b"nao-e-audio",
            "consulta.webm",
            groq_client=groq_mock,
            gemini_client=MagicMock(),
        )

    groq_mock.audio.transcriptions.create.assert_called_once()


def test_diarizacao_em_producao_recebe_a_cadeia_completa_groq_e_gemini(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    groq_mock = MagicMock()
    groq_mock.audio.transcriptions.create.return_value = "Bom dia. Estou com febre."
    monkeypatch.setattr(
        transcricao_service,
        "obter_groq_client",
        lambda cliente=None: cliente or groq_mock,
    )
    capturado: dict[str, object] = {}

    def _gerar_estruturado(**kwargs: object) -> DiarizacaoLLMOutput:
        capturado.update(kwargs)
        return DiarizacaoLLMOutput(
            segmentos=[SegmentoFala(falante="PACIENTE", texto="Bom dia. Estou com febre.")]
        )

    monkeypatch.setattr(transcricao_service, "gerar_estruturado", _gerar_estruturado)

    transcricao_service.transcrever_e_diarizar_audio(b"audio", "consulta.webm")

    # Sem clientes explícitos, a diarização monta a cadeia Groq -> Gemini sozinha
    assert capturado["groq_client"] is None
    assert capturado["gemini_client"] is None
