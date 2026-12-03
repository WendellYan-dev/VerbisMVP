from collections.abc import Generator
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from pydantic import BaseModel

from app.config import settings
from app.services import llm_service


class RespostaSimplesSchema(BaseModel):
    resumo: str
    prioridade: str


@pytest.fixture(autouse=True)
def _limpar_circuit_breaker() -> Generator[None, None, None]:
    llm_service.resetar_circuit_breaker()
    yield
    llm_service.resetar_circuit_breaker()


def _resposta_groq(payload: BaseModel, envolver_think: bool = False) -> SimpleNamespace:
    conteudo = payload.model_dump_json()
    if envolver_think:
        conteudo = f"<think>raciocinio interno</think>\n```json\n{conteudo}\n```"
    return SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=conteudo))]
    )


def _resposta_gemini(payload: BaseModel) -> SimpleNamespace:
    return SimpleNamespace(parsed=payload, text=None)


def test_groq_e_provedor_primario_por_padrao() -> None:
    assert settings.LLM_PRIMARY_PROVIDER == "groq"

    esperado = RespostaSimplesSchema(
        resumo="Dor torácica aos esforços",
        prioridade="ALTA",
    )
    groq_mock = MagicMock()
    groq_mock.chat.completions.create.return_value = _resposta_groq(
        esperado, envolver_think=True
    )
    gemini_mock = MagicMock()

    resultado = llm_service.gerar_estruturado(
        system_instruction="Retorne JSON clínico.",
        user_content="Paciente refere dor no peito.",
        response_schema=RespostaSimplesSchema,
        temperature=0.1,
        gemini_client=gemini_mock,
        groq_client=groq_mock,
    )

    assert resultado == esperado
    groq_mock.chat.completions.create.assert_called_once()
    kwargs_groq = groq_mock.chat.completions.create.call_args.kwargs
    assert kwargs_groq["model"] == "openai/gpt-oss-120b"
    assert kwargs_groq["reasoning_effort"] == "low"
    gemini_mock.models.generate_content.assert_not_called()


def test_cascata_groq_e_fallback_para_gemini(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(llm_service.time, "sleep", lambda _: None)

    esperado_gemini = RespostaSimplesSchema(
        resumo="Fallback Gemini acionado após falha total da Groq",
        prioridade="MEDIA",
    )

    groq_mock = MagicMock()
    groq_mock.chat.completions.create.side_effect = [
        RuntimeError("Error code: 503 - model overloaded"),
        RuntimeError("Error code: 404 - model_not_found"),
        RuntimeError("Error code: 500 - internal error"),
    ]

    gemini_mock = MagicMock()
    gemini_mock.models.generate_content.return_value = _resposta_gemini(
        esperado_gemini
    )

    resultado = llm_service.gerar_estruturado(
        system_instruction="Retorne JSON clínico.",
        user_content="Paciente com febre.",
        response_schema=RespostaSimplesSchema,
        temperature=0.0,
        gemini_client=gemini_mock,
        groq_client=groq_mock,
    )

    assert resultado == esperado_gemini
    modelos_tentados_groq = [
        call.kwargs["model"]
        for call in groq_mock.chat.completions.create.call_args_list
    ]
    assert modelos_tentados_groq == [
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
        "qwen/qwen3.8-27b",
    ]
    gemini_mock.models.generate_content.assert_called_once()
    assert (
        gemini_mock.models.generate_content.call_args.kwargs["model"]
        == settings.GEMINI_MODEL
    )


def test_circuit_breaker_abre_em_429_sem_sleep_e_pula_nas_proximas_chamadas(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sleeps: list[float] = []
    monkeypatch.setattr(llm_service.time, "sleep", lambda s: sleeps.append(s))

    # 1) Cenário Gemini com 429 RESOURCE_EXHAUSTED -> sem sleep, abre circuito e pula na 2ª chamada
    monkeypatch.setattr(settings, "LLM_PRIMARY_PROVIDER", "gemini")

    esperado_1 = RespostaSimplesSchema(resumo="Atendido via Groq 1", prioridade="ALTA")
    esperado_2 = RespostaSimplesSchema(resumo="Atendido via Groq 2", prioridade="ALTA")

    gemini_mock = MagicMock()
    gemini_mock.models.generate_content.side_effect = RuntimeError(
        "429 RESOURCE_EXHAUSTED: You exceeded your current quota. retryDelay: 420s"
    )
    groq_mock = MagicMock()
    groq_mock.chat.completions.create.side_effect = [
        _resposta_groq(esperado_1),
        _resposta_groq(esperado_2),
    ]

    res1 = llm_service.gerar_estruturado(
        system_instruction="Instrução",
        user_content="Chamada 1",
        response_schema=RespostaSimplesSchema,
        gemini_client=gemini_mock,
        groq_client=groq_mock,
    )
    res2 = llm_service.gerar_estruturado(
        system_instruction="Instrução",
        user_content="Chamada 2",
        response_schema=RespostaSimplesSchema,
        gemini_client=gemini_mock,
        groq_client=groq_mock,
    )

    assert res1 == esperado_1
    assert res2 == esperado_2
    assert sleeps == []
    # Gemini só foi tentado uma única vez (sem retry em 429 e pulado na 2ª chamada)
    assert gemini_mock.models.generate_content.call_count == 1
    assert groq_mock.chat.completions.create.call_count == 2

    # 2) Cenário Groq com 429 no primeiro modelo -> abre circuito do modelo e pula na próxima chamada
    llm_service.resetar_circuit_breaker()
    monkeypatch.setattr(settings, "LLM_PRIMARY_PROVIDER", "groq")

    groq_mock_2 = MagicMock()
    groq_mock_2.chat.completions.create.side_effect = [
        RuntimeError("429 rate_limit_exceeded on gpt-oss-120b"),
        _resposta_groq(esperado_1),
        _resposta_groq(esperado_2),
    ]
    gemini_mock_2 = MagicMock()

    res3 = llm_service.gerar_estruturado(
        system_instruction="Instrução",
        user_content="Chamada 3",
        response_schema=RespostaSimplesSchema,
        gemini_client=gemini_mock_2,
        groq_client=groq_mock_2,
    )
    res4 = llm_service.gerar_estruturado(
        system_instruction="Instrução",
        user_content="Chamada 4",
        response_schema=RespostaSimplesSchema,
        gemini_client=gemini_mock_2,
        groq_client=groq_mock_2,
    )

    assert res3 == esperado_1
    assert res4 == esperado_2
    assert sleeps == []
    modelos_chamados = [
        call.kwargs["model"]
        for call in groq_mock_2.chat.completions.create.call_args_list
    ]
    # 1ª chamada tenta 120b (429 -> abre circuito) e cai em 20b; 2ª chamada vai direto em 20b
    assert modelos_chamados == [
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
        "openai/gpt-oss-20b",
    ]
    gemini_mock_2.models.generate_content.assert_not_called()


def test_max_tokens_elevado_nos_modelos_groq() -> None:
    esperado = RespostaSimplesSchema(
        resumo="Saída clínica detalhada sem truncamento",
        prioridade="ALTA",
    )

    groq_mock = MagicMock()
    groq_mock.chat.completions.create.side_effect = [
        RuntimeError("503 overloaded"),
        RuntimeError("503 overloaded"),
        _resposta_groq(esperado),
    ]

    resultado = llm_service.gerar_estruturado(
        system_instruction="Instrução",
        user_content="Consulta longa",
        response_schema=RespostaSimplesSchema,
        groq_client=groq_mock,
    )

    assert resultado == esperado
    chamadas = groq_mock.chat.completions.create.call_args_list
    assert [c.kwargs["model"] for c in chamadas] == [
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
        "qwen/qwen3.8-27b",
    ]
    max_tokens_usados = [c.kwargs["max_tokens"] for c in chamadas]
    assert max_tokens_usados == [8192, 8192, 4096]
    assert all(tokens >= 4096 for tokens in max_tokens_usados)
    assert chamadas[0].kwargs["reasoning_effort"] == "low"
    assert chamadas[1].kwargs["reasoning_effort"] == "low"
    assert "reasoning_effort" not in chamadas[2].kwargs
