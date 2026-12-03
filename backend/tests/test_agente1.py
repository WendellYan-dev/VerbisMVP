from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.agents.agente1_extrator import (
    NAO_INFORMADO,
    SYSTEM_INSTRUCTION_AGENTE1,
    extrair_anamnese,
)
from app.config import settings
from app.schemas import (
    AnamneseEstruturada,
    FichaAnamneseComplementar,
    SegmentoFala,
    SintomaItem,
    TranscricaoDiarizada,
)
from app.services import llm_service
from app.services.transcricao_service import (
    GROQ_STT_MODEL,
    GROQ_STT_PROMPT,
    DiarizacaoLLMOutput,
    diarizar_texto_clinico,
    transcrever_e_diarizar_audio,
)


@pytest.fixture(autouse=True)
def _resetar_cb_entre_testes() -> None:
    llm_service.resetar_circuit_breaker()


def _criar_mock_groq(texto_retorno: str) -> MagicMock:
    groq_mock = MagicMock()
    groq_mock.audio.transcriptions.create.return_value = texto_retorno
    return groq_mock


def _criar_mock_gemini(parsed_obj: object) -> MagicMock:
    gemini_mock = MagicMock()
    gemini_mock.models.generate_content.return_value = SimpleNamespace(
        parsed=parsed_obj,
        text=None,
    )
    return gemini_mock


def test_transcricao_e_diarizacao_com_mock() -> None:
    groq_mock = _criar_mock_groq(
        "Bom dia, o que trouxe o senhor hoje? Estou com dor no peito desde ontem à noite."
    )
    esperado_diarizado = TranscricaoDiarizada(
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
        transcricao_completa="texto_sera_reformatado",
    )
    gemini_mock = _criar_mock_gemini(esperado_diarizado)

    resultado = transcrever_e_diarizar_audio(
        audio_bytes=b"fake-audio-bytes",
        filename="consulta.webm",
        groq_client=groq_mock,
        gemini_client=gemini_mock,
    )

    assert isinstance(resultado, TranscricaoDiarizada)
    assert len(resultado.segmentos) == 2
    assert resultado.segmentos[0].falante == "MEDICO"
    assert resultado.segmentos[1].falante == "PACIENTE"
    assert resultado.transcricao_completa == (
        "[MEDICO]: Bom dia, o que trouxe o senhor hoje?\n"
        "[PACIENTE]: Estou com dor no peito desde ontem à noite."
    )

    groq_mock.audio.transcriptions.create.assert_called_once()
    kwargs_groq = groq_mock.audio.transcriptions.create.call_args.kwargs
    assert kwargs_groq["model"] == GROQ_STT_MODEL
    assert kwargs_groq["language"] == "pt"
    assert kwargs_groq["prompt"] == GROQ_STT_PROMPT
    assert "Dipirona" in GROQ_STT_PROMPT
    assert "Normalização clínica:" in SYSTEM_INSTRUCTION_AGENTE1
    assert kwargs_groq["file"] == ("consulta.webm", b"fake-audio-bytes")

    kwargs_gemini = gemini_mock.models.generate_content.call_args.kwargs
    assert kwargs_gemini["model"] == settings.GEMINI_MODEL
    assert kwargs_gemini["model"] == "gemini-3.8-flash"
    assert kwargs_gemini["config"].response_schema is DiarizacaoLLMOutput
    assert (
        "transcricao_completa"
        not in DiarizacaoLLMOutput.model_json_schema()["properties"]
    )


def test_transcricao_audio_vazio_lanca_erro() -> None:
    groq_mock = _criar_mock_groq("   ")
    gemini_mock = MagicMock()

    with pytest.raises(ValueError, match="Transcrição vazia"):
        transcrever_e_diarizar_audio(
            audio_bytes=b"",
            filename="silencio.webm",
            groq_client=groq_mock,
            gemini_client=gemini_mock,
        )

    gemini_mock.models.generate_content.assert_not_called()


def test_agente1_extrai_fatos_e_nao_inventa_campos_ausentes() -> None:
    transcricao = TranscricaoDiarizada(
        segmentos=[
            SegmentoFala(
                falante="MEDICO",
                texto="O que o senhor está sentindo hoje e tem alguma alergia?",
            ),
            SegmentoFala(
                falante="PACIENTE",
                texto="Estou com dor no peito forte há duas horas e tenho alergia à Dipirona.",
            ),
        ],
        transcricao_completa=(
            "[MEDICO]: O que o senhor está sentindo hoje e tem alguma alergia?\n"
            "[PACIENTE]: Estou com dor no peito forte há duas horas e tenho alergia à Dipirona."
        ),
    )

    anamnese_mock = AnamneseEstruturada(
        queixa_principal="Dor no peito há duas horas",
        hda="Paciente relata dor no peito de forte intensidade iniciada há duas horas.",
        sintomas=[
            SintomaItem(
                nome="Dor no peito",
                duracao="2 horas",
                intensidade="Forte",
            )
        ],
        antecedentes=NAO_INFORMADO,
        medicamentos_em_uso=NAO_INFORMADO,
        alergias=["Dipirona"],
        habitos=NAO_INFORMADO,
    )
    gemini_mock = _criar_mock_gemini(anamnese_mock)

    resultado = extrair_anamnese(transcricao, gemini_client=gemini_mock)

    assert resultado.alergias == ["Dipirona"]
    assert resultado.medicamentos_em_uso == NAO_INFORMADO
    assert resultado.habitos == NAO_INFORMADO
    assert resultado.antecedentes == NAO_INFORMADO
    assert len(resultado.sintomas) == 1
    assert resultado.sintomas[0].nome == "Dor no peito"

    kwargs_gemini = gemini_mock.models.generate_content.call_args.kwargs
    assert kwargs_gemini["model"] == "gemini-3.8-flash"
    assert kwargs_gemini["config"].temperature == 0.0


def test_agente1_normaliza_strings_vazias() -> None:
    transcricao = TranscricaoDiarizada(
        segmentos=[
            SegmentoFala(falante="PACIENTE", texto="Estou com febre desde ontem.")
        ],
        transcricao_completa="[PACIENTE]: Estou com febre desde ontem.",
    )

    anamnese_com_vazios = AnamneseEstruturada(
        queixa_principal="Febre desde ontem",
        hda="   ",
        sintomas=[
            SintomaItem(nome="Febre", duracao="Desde ontem", intensidade="Não informada")
        ],
        antecedentes="",
        medicamentos_em_uso="null",
        alergias=["", "  "],
        habitos="",
    )
    gemini_mock = _criar_mock_gemini(anamnese_com_vazios)

    resultado = extrair_anamnese(transcricao, gemini_client=gemini_mock)

    assert resultado.hda == NAO_INFORMADO
    assert resultado.antecedentes == NAO_INFORMADO
    assert resultado.medicamentos_em_uso == NAO_INFORMADO
    assert resultado.habitos == NAO_INFORMADO
    assert resultado.alergias == []


def test_llm_service_retry_gemini_em_503(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sleeps: list[float] = []
    monkeypatch.setattr(llm_service.time, "sleep", lambda s: sleeps.append(s))
    monkeypatch.setattr(settings, "LLM_PRIMARY_PROVIDER", "gemini")

    transcricao = TranscricaoDiarizada(
        segmentos=[
            SegmentoFala(falante="PACIENTE", texto="Dor de cabeça há 1 dia.")
        ],
        transcricao_completa="[PACIENTE]: Dor de cabeça há 1 dia.",
    )
    anamnese_esperada = AnamneseEstruturada(
        queixa_principal="Dor de cabeça há 1 dia",
        hda="Cefaleia iniciada há 1 dia.",
        sintomas=[
            SintomaItem(
                nome="Cefaleia", duracao="1 dia", intensidade="Não informada"
            )
        ],
        antecedentes=NAO_INFORMADO,
        medicamentos_em_uso=NAO_INFORMADO,
        alergias=[],
        habitos=NAO_INFORMADO,
    )

    gemini_mock = MagicMock()
    gemini_mock.models.generate_content.side_effect = [
        RuntimeError("503 UNAVAILABLE: model overloaded"),
        SimpleNamespace(parsed=anamnese_esperada, text=None),
    ]
    groq_mock = MagicMock()

    resultado = extrair_anamnese(
        transcricao, gemini_client=gemini_mock, groq_client=groq_mock
    )

    assert resultado.queixa_principal == "Dor de cabeça há 1 dia"
    assert gemini_mock.models.generate_content.call_count == 2
    assert sleeps == [1.5]
    groq_mock.chat.completions.create.assert_not_called()


def test_llm_service_fallback_automatico_groq_apos_503_e_429(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sleeps: list[float] = []
    monkeypatch.setattr(llm_service.time, "sleep", lambda s: sleeps.append(s))
    monkeypatch.setattr(settings, "LLM_PRIMARY_PROVIDER", "gemini")

    transcricao = TranscricaoDiarizada(
        segmentos=[
            SegmentoFala(
                falante="PACIENTE",
                texto="Febre alta há 2 dias e alergia a Penicilina.",
            )
        ],
        transcricao_completa="[PACIENTE]: Febre alta há 2 dias e alergia a Penicilina.",
    )
    anamnese_fallback = AnamneseEstruturada(
        queixa_principal="Febre alta há 2 dias",
        hda="Paciente relata febre alta há 2 dias.",
        sintomas=[
            SintomaItem(nome="Febre", duracao="2 dias", intensidade="Alta")
        ],
        antecedentes=NAO_INFORMADO,
        medicamentos_em_uso=NAO_INFORMADO,
        alergias=["Penicilina"],
        habitos=NAO_INFORMADO,
    )

    gemini_mock = MagicMock()
    gemini_mock.models.generate_content.side_effect = [
        RuntimeError("503 UNAVAILABLE"),
        RuntimeError("429 RESOURCE_EXHAUSTED"),
    ]

    groq_mock = MagicMock()
    conteudo_raciocinio = (
        "<think>Analisando campos {queixa_principal}...</think>\n"
        f"```json\n{anamnese_fallback.model_dump_json()}\n```\n"
    )
    groq_mock.chat.completions.create.return_value = SimpleNamespace(
        choices=[
            SimpleNamespace(
                message=SimpleNamespace(content=conteudo_raciocinio)
            )
        ]
    )

    resultado = extrair_anamnese(
        transcricao, gemini_client=gemini_mock, groq_client=groq_mock
    )

    assert resultado.queixa_principal == "Febre alta há 2 dias"
    assert resultado.alergias == ["Penicilina"]
    assert resultado.antecedentes == NAO_INFORMADO
    assert gemini_mock.models.generate_content.call_count == 2
    assert sleeps == [1.5]

    groq_mock.chat.completions.create.assert_called_once()
    kwargs_groq = groq_mock.chat.completions.create.call_args.kwargs
    assert kwargs_groq["model"] == settings.GROQ_LLM_MODEL
    assert kwargs_groq["model"] == "openai/gpt-oss-120b"
    assert kwargs_groq["temperature"] == 0.0
    assert kwargs_groq["max_tokens"] == 8192
    assert kwargs_groq["reasoning_effort"] == "low"
    assert "response_format" not in kwargs_groq
    assert (
        "JSON compacto em uma única linha"
        in kwargs_groq["messages"][0]["content"]
    )
    assert (
        "seguindo exatamente este JSON Schema:\n"
        in kwargs_groq["messages"][0]["content"]
    )


def test_llm_service_cascata_modelos_groq_em_404_e_filtro_audio(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(llm_service.time, "sleep", lambda _: None)
    monkeypatch.setattr(settings, "LLM_PRIMARY_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GROQ_LLM_MODEL", "whisper-large-v3-turbo")

    modelos_elegiveis = llm_service.listar_modelos_fallback_groq()
    assert modelos_elegiveis == [
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
        "qwen/qwen3.8-27b",
    ]

    transcricao = TranscricaoDiarizada(
        segmentos=[
            SegmentoFala(falante="PACIENTE", texto="Tosse seca há 3 dias.")
        ],
        transcricao_completa="[PACIENTE]: Tosse seca há 3 dias.",
    )
    anamnese_ok = AnamneseEstruturada(
        queixa_principal="Tosse seca há 3 dias",
        hda="Tosse seca iniciada há 3 dias.",
        sintomas=[
            SintomaItem(
                nome="Tosse seca",
                duracao="3 dias",
                intensidade="Não informada",
            )
        ],
        antecedentes=NAO_INFORMADO,
        medicamentos_em_uso=NAO_INFORMADO,
        alergias=[],
        habitos=NAO_INFORMADO,
    )

    gemini_mock = MagicMock()
    gemini_mock.models.generate_content.side_effect = [
        RuntimeError("503 UNAVAILABLE"),
        RuntimeError("503 UNAVAILABLE"),
    ]

    groq_mock = MagicMock()
    groq_mock.chat.completions.create.side_effect = [
        RuntimeError("Error code: 404 - model_not_found"),
        RuntimeError("Error code: 503 - overloaded"),
        SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(
                        content=anamnese_ok.model_dump_json()
                    )
                )
            ]
        ),
    ]

    resultado = extrair_anamnese(
        transcricao, gemini_client=gemini_mock, groq_client=groq_mock
    )

    assert resultado.queixa_principal == "Tosse seca há 3 dias"
    chamadas_groq = groq_mock.chat.completions.create.call_args_list
    assert [c.kwargs["model"] for c in chamadas_groq] == [
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
        "qwen/qwen3.8-27b",
    ]
    assert [c.kwargs["max_tokens"] for c in chamadas_groq] == [8192, 8192, 4096]
    assert chamadas_groq[0].kwargs["reasoning_effort"] == "low"
    assert chamadas_groq[1].kwargs["reasoning_effort"] == "low"
    assert "reasoning_effort" not in chamadas_groq[2].kwargs


def test_diarizar_texto_clinico_longo_fatia_em_blocos_e_concatena() -> None:
    frase_med = "O senhor está sentindo dor torácica ou falta de ar aos esforços habituais. "
    frase_pac = "Sinto aperto no peito desde ontem à noite e tomo Losartana todos os dias. "
    texto_longo = (frase_med + frase_pac) * 50
    assert len(texto_longo) > 7000

    gemini_mock = MagicMock()
    gemini_mock.models.generate_content.side_effect = [
        SimpleNamespace(
            parsed=DiarizacaoLLMOutput(
                segmentos=[
                    SegmentoFala(falante="MEDICO", texto="Bloco 1 médico."),
                    SegmentoFala(falante="PACIENTE", texto="Bloco 1 paciente."),
                ]
            ),
            text=None,
        ),
        SimpleNamespace(
            parsed=DiarizacaoLLMOutput(
                segmentos=[
                    SegmentoFala(falante="MEDICO", texto="Bloco 2 médico."),
                    SegmentoFala(falante="PACIENTE", texto="Bloco 2 paciente."),
                ]
            ),
            text=None,
        ),
        SimpleNamespace(
            parsed=DiarizacaoLLMOutput(
                segmentos=[
                    SegmentoFala(falante="MEDICO", texto="Bloco 3 médico."),
                ]
            ),
            text=None,
        ),
    ]

    resultado = diarizar_texto_clinico(
        texto_bruto=texto_longo, gemini_client=gemini_mock
    )

    assert gemini_mock.models.generate_content.call_count == 3
    for call in gemini_mock.models.generate_content.call_args_list:
        conteudo_bloco = call.kwargs["contents"]
        assert len(conteudo_bloco) <= 3500
        assert conteudo_bloco.endswith(".")

    assert len(resultado.segmentos) == 5
    assert [s.texto for s in resultado.segmentos] == [
        "Bloco 1 médico.",
        "Bloco 1 paciente.",
        "Bloco 2 médico.",
        "Bloco 2 paciente.",
        "Bloco 3 médico.",
    ]
    assert resultado.transcricao_completa == (
        "[MEDICO]: Bloco 1 médico.\n"
        "[PACIENTE]: Bloco 1 paciente.\n"
        "[MEDICO]: Bloco 2 médico.\n"
        "[PACIENTE]: Bloco 2 paciente.\n"
        "[MEDICO]: Bloco 3 médico."
    )


def test_agente1_ficha_complementar_zero_alucinacao() -> None:
    transcricao = TranscricaoDiarizada(
        segmentos=[
            SegmentoFala(
                falante="MEDICO",
                texto="O senhor tem diabetes ou pressão alta?",
            ),
            SegmentoFala(
                falante="PACIENTE",
                texto="Tenho pressão alta, mas não tenho diabetes. Minha PA hoje deu 150 por 95.",
            ),
        ],
        transcricao_completa=(
            "[MEDICO]: O senhor tem diabetes ou pressão alta?\n"
            "[PACIENTE]: Tenho pressão alta, mas não tenho diabetes. Minha PA hoje deu 150 por 95."
        ),
    )

    anamnese_bruta = AnamneseEstruturada(
        queixa_principal="Acompanhamento de hipertensão",
        hda="Paciente refere PA 150x95 mmHg hoje.",
        sintomas=[],
        antecedentes="Hipertensão arterial; nega diabetes",
        medicamentos_em_uso=NAO_INFORMADO,
        alergias=[],
        habitos=NAO_INFORMADO,
        ficha_complementar=FichaAnamneseComplementar(
            pa="150x95 mmHg",
            hipertensao_arterial=True,
            diabetes=False,
            tabagismo=None,
            profissao="Não informado na consulta",
            idade="  ",
        ),
    )
    gemini_mock = _criar_mock_gemini(anamnese_bruta)

    resultado = extrair_anamnese(transcricao, gemini_client=gemini_mock)

    assert resultado.ficha_complementar is not None
    assert resultado.ficha_complementar.pa == "150x95 mmHg"
    assert resultado.ficha_complementar.hipertensao_arterial is True
    assert resultado.ficha_complementar.diabetes is False
    assert resultado.ficha_complementar.tabagismo is None
    assert resultado.ficha_complementar.epilepsia is None
    assert resultado.ficha_complementar.profissao is None
    assert resultado.ficha_complementar.idade is None
    assert "ficha_complementar" in SYSTEM_INSTRUCTION_AGENTE1


def test_agente1_anamnese_narrativa_detalhada_e_reacao_alergica() -> None:
    assert "NEGATIVAS PERTINENTES" in SYSTEM_INSTRUCTION_AGENTE1
    assert "posologia/frequência" in SYSTEM_INSTRUCTION_AGENTE1
    assert "entre parênteses" in SYSTEM_INSTRUCTION_AGENTE1

    transcricao = TranscricaoDiarizada(
        segmentos=[
            SegmentoFala(
                falante="MEDICO",
                texto="Conte desde quando começou a dor, o que toma e se tem alergias.",
            ),
            SegmentoFala(
                falante="PACIENTE",
                texto=(
                    "Começou há 2 dias no centro do peito ao subir escadas, melhora no repouso. "
                    "Nego febre e nego falta de ar. Tomo Losartana 50 mg 1 comprimido pela manhã "
                    "para pressão alta. Tenho alergia a Dipirona, me dá placas vermelhas e coceira no corpo."
                ),
            ),
        ],
        transcricao_completa=(
            "[MEDICO]: Conte desde quando começou a dor, o que toma e se tem alergias.\n"
            "[PACIENTE]: Começou há 2 dias no centro do peito ao subir escadas, melhora no repouso. "
            "Nego febre e nego falta de ar. Tomo Losartana 50 mg 1 comprimido pela manhã "
            "para pressão alta. Tenho alergia a Dipirona, me dá placas vermelhas e coceira no corpo."
        ),
    )

    anamnese_detalhada = AnamneseEstruturada(
        queixa_principal="Dor retroesternal aos esforços há 2 dias",
        hda=(
            "Paciente relata dor em região retroesternal iniciada há 2 dias, desencadeada "
            "ao subir escadas e com melhora ao repouso. Nega febre e nega dispneia associadas."
        ),
        sintomas=[
            SintomaItem(
                nome="Dor retroesternal aos esforços",
                duracao="2 dias",
                intensidade="Não informada",
            )
        ],
        antecedentes="Hipertensão arterial sistêmica",
        medicamentos_em_uso="Losartana 50 mg, 1 comprimido pela manhã, uso contínuo para hipertensão arterial",
        alergias=[
            "Dipirona (relata placas avermelhadas e coceira generalizada pelo corpo)"
        ],
        habitos=NAO_INFORMADO,
        ficha_complementar=FichaAnamneseComplementar(
            hipertensao_arterial=True,
            diabetes=None,
        ),
    )
    gemini_mock = _criar_mock_gemini(anamnese_detalhada)

    resultado = extrair_anamnese(transcricao, gemini_client=gemini_mock)

    assert "subir escadas" in resultado.hda
    assert "Nega febre" in resultado.hda
    assert "Losartana 50 mg" in resultado.medicamentos_em_uso
    assert resultado.alergias == [
        "Dipirona (relata placas avermelhadas e coceira generalizada pelo corpo)"
    ]
    assert resultado.habitos == NAO_INFORMADO
    assert resultado.ficha_complementar is not None
    assert resultado.ficha_complementar.hipertensao_arterial is True
    assert resultado.ficha_complementar.diabetes is None



