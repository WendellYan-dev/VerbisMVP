from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.agents.agente1_extrator import NAO_INFORMADO, extrair_anamnese
from app.schemas import (
    AnamneseEstruturada,
    SegmentoFala,
    SintomaItem,
    TranscricaoDiarizada,
)
from app.services.transcricao_service import (
    GROQ_STT_MODEL,
    transcrever_e_diarizar_audio,
)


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
    assert kwargs_groq["file"] == ("consulta.webm", b"fake-audio-bytes")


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
    assert kwargs_gemini["model"] == "gemini-2.5-flash"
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
