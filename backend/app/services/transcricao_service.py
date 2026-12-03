from collections.abc import Callable
from typing import Any

from pydantic import BaseModel

from app.schemas import SegmentoFala, TranscricaoDiarizada
from app.services.llm_service import (
    ServicoIAIndisponivelError,
    executar_em_cascata,
    extrair_codigo_status,
    gerar_estruturado,
    obter_groq_client,
)

GROQ_STT_MODEL = "whisper-large-v3-turbo"
# Mesmo motor Whisper com cota própria na Groq: assume quando o turbo atinge
# o limite (20 RPM e 7.200 s de áudio por hora no plano gratuito).
GROQ_STT_MODELOS_RESERVA: tuple[str, ...] = ("whisper-large-v3",)

MENSAGEM_STT_INDISPONIVEL = (
    "A transcrição de áudio (Groq Whisper) está com alta demanda ou atingiu o "
    "limite de uso neste momento."
)
MENSAGEM_STT_SEM_RESULTADO = (
    "A transcrição de áudio (Groq Whisper) não retornou um resultado válido."
)
MENSAGEM_AUDIO_INVALIDO = (
    "Não foi possível transcrever o áudio enviado: o arquivo parece corrompido "
    "ou está em um formato não suportado."
)
GROQ_STT_PROMPT = (
    "Consulta médica ambulatorial no Brasil. "
    "Termos clínicos, sintomas, medicamentos e alergias: "
    "Dipirona, Paracetamol, Losartana, Ibuprofeno, Amoxicilina, Omeprazol, "
    "dor torácica, hipertensão, eletrocardiograma, hemograma."
)

LIMITE_CARACTERES_DIARIZACAO = 3500
TAMANHO_BLOCO_DIARIZACAO = 3000

SYSTEM_INSTRUCTION_DIARIZACAO = (
    "Você é um especialista em transcrição médica clínica no Brasil. "
    "Receba o texto bruto de uma consulta médica ambulatorial e separe cada fala "
    "identificando corretamente o falante como 'MEDICO' (quem faz perguntas clínicas, "
    "conduz o exame ou orienta conduta) ou 'PACIENTE' (quem relata sintomas, queixas, "
    "histórico, medicamentos e alergias). "
    "Mantenha fidelidade literal às falas, sem inventar ou omitir informações clínicas."
)


# Frases que o Whisper costuma "alucinar" em trechos curtos de silêncio/ruído.
# Só são descartadas quando correspondem ao trecho inteiro (legenda ao vivo).
ALUCINACOES_SILENCIO_STT = {
    "legendas pela comunidade amara.org",
    "legendas pela comunidade amara org",
    "obrigado por assistir",
    "obrigada por assistir",
    "inscreva-se no canal",
    "tchau, tchau",
    "...",
}


class DiarizacaoLLMOutput(BaseModel):
    segmentos: list[SegmentoFala]


def _extrair_texto_resposta_stt(resposta_stt: Any) -> str:
    if isinstance(resposta_stt, str):
        return resposta_stt
    return getattr(resposta_stt, "text", "") or ""


def limpar_texto_tempo_real(texto: str) -> str:
    texto_limpo = " ".join((texto or "").split()).strip()
    if not texto_limpo:
        return ""
    chave = texto_limpo.lower().strip(" .!?")
    if chave in {item.strip(" .!?") for item in ALUCINACOES_SILENCIO_STT}:
        return ""
    if texto_limpo.lower() == GROQ_STT_PROMPT.lower():
        return ""
    return texto_limpo


def _transcrever_com_groq(
    audio_bytes: bytes,
    filename: str,
    groq_client: Any = None,
    espera_maxima_segundos: float | None = None,
) -> Any:
    """Whisper turbo com whisper-large-v3 de reserva, respeitando os cooldowns.

    Limite de uso ou instabilidade passa para o próximo modelo; áudio inválido
    vira ValueError (HTTP 400); sem alternativas, ServicoIAIndisponivelError (503).
    """
    client_groq = obter_groq_client(groq_client)

    def _chamada(modelo: str) -> Callable[[], Any]:
        def _executar() -> Any:
            return client_groq.audio.transcriptions.create(
                file=(filename, audio_bytes),
                model=modelo,
                language="pt",
                prompt=GROQ_STT_PROMPT,
                response_format="text",
            )

        return _executar

    opcoes = [
        (f"groq-stt:{modelo}", _chamada(modelo))
        for modelo in (GROQ_STT_MODEL, *GROQ_STT_MODELOS_RESERVA)
    ]
    try:
        return executar_em_cascata(
            opcoes,
            espera_maxima_segundos=espera_maxima_segundos,
            mensagem_indisponivel=MENSAGEM_STT_INDISPONIVEL,
            mensagem_resposta_invalida=MENSAGEM_STT_SEM_RESULTADO,
            propagar_falhas_desconhecidas=True,
        )
    except ServicoIAIndisponivelError:
        raise
    except Exception as exc:
        if extrair_codigo_status(exc) in {400, 415, 422}:
            raise ValueError(MENSAGEM_AUDIO_INVALIDO) from exc
        raise


def transcrever_audio(
    audio_bytes: bytes,
    filename: str,
    groq_client: Any = None,
) -> str:
    """Transcrição leve (Groq Whisper) para legendas ao vivo.

    Não executa diarização por LLM nem os 4 agentes clínicos: apenas devolve
    o texto limpo do trecho curto de áudio recebido. Não espera cooldowns:
    se os dois modelos Whisper estiverem ocupados, o trecho é pulado (503).
    """
    if not audio_bytes:
        return ""

    resposta_stt = _transcrever_com_groq(
        audio_bytes,
        filename,
        groq_client=groq_client,
        espera_maxima_segundos=0,
    )
    return limpar_texto_tempo_real(_extrair_texto_resposta_stt(resposta_stt))


def _encontrar_ponto_corte(janela: str, minimo: int) -> int:
    for separador in (". ", "? ", "! ", ".\n", "?\n", "!\n", "\n", ", ", " "):
        idx = janela.rfind(separador)
        if idx >= minimo:
            return idx + (1 if separador[0] in ".?!" else len(separador))
    return len(janela)


def _dividir_texto_em_blocos(
    texto_bruto: str,
    limite_ativacao: int = LIMITE_CARACTERES_DIARIZACAO,
    tamanho_alvo: int = TAMANHO_BLOCO_DIARIZACAO,
) -> list[str]:
    texto_limpo = texto_bruto.strip()
    if len(texto_limpo) <= limite_ativacao:
        return [texto_limpo]

    blocos: list[str] = []
    restante = texto_limpo
    minimo_corte = max(1, tamanho_alvo // 3)

    while len(restante) > tamanho_alvo:
        janela = restante[:tamanho_alvo]
        corte = _encontrar_ponto_corte(janela, minimo_corte)
        bloco = restante[:corte].strip()
        if bloco:
            blocos.append(bloco)
        restante = restante[corte:].strip()

    if restante:
        if (
            blocos
            and len(blocos[-1]) + 1 + len(restante) <= limite_ativacao
        ):
            blocos[-1] = f"{blocos[-1]} {restante}"
        else:
            blocos.append(restante)

    return blocos


def diarizar_texto_clinico(
    texto_bruto: str,
    gemini_client: Any = None,
    groq_client: Any = None,
) -> TranscricaoDiarizada:
    if not texto_bruto or not texto_bruto.strip():
        raise ValueError(
            "Transcrição vazia: não foi possível identificar fala no áudio."
        )

    blocos = _dividir_texto_em_blocos(texto_bruto)
    todos_segmentos: list[SegmentoFala] = []

    for bloco in blocos:
        diarizada_bloco = gerar_estruturado(
            system_instruction=SYSTEM_INSTRUCTION_DIARIZACAO,
            user_content=bloco,
            response_schema=DiarizacaoLLMOutput,
            temperature=0.0,
            gemini_client=gemini_client,
            groq_client=groq_client,
        )
        todos_segmentos.extend(diarizada_bloco.segmentos)

    transcricao_completa = "\n".join(
        f"[{seg.falante}]: {seg.texto}" for seg in todos_segmentos
    )

    return TranscricaoDiarizada(
        segmentos=todos_segmentos,
        transcricao_completa=transcricao_completa,
    )


def transcrever_e_diarizar_audio(
    audio_bytes: bytes,
    filename: str,
    groq_client: Any = None,
    gemini_client: Any = None,
) -> TranscricaoDiarizada:
    resposta_stt = _transcrever_com_groq(
        audio_bytes,
        filename,
        groq_client=groq_client,
    )
    texto_bruto = _extrair_texto_resposta_stt(resposta_stt)

    # Repassa os clientes recebidos (None em produção): assim a diarização usa
    # a cadeia completa Groq -> Gemini, e não apenas a Groq.
    return diarizar_texto_clinico(
        texto_bruto=texto_bruto,
        gemini_client=gemini_client,
        groq_client=groq_client,
    )
