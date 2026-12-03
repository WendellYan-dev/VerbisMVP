from types import SimpleNamespace
from unittest.mock import MagicMock

from app.agents.agente2_lacunas import (
    MAX_PERGUNTAS_SUGERIDAS,
    SYSTEM_INSTRUCTION_AGENTE2,
    LacunasLLMOutput,
    analisar_lacunas,
)
from app.agents.agente3_sugestor import (
    SYSTEM_INSTRUCTION_AGENTE3,
    SugestoesLLMOutput,
    sugerir_condutas,
)
from app.agents.agente4_auditor import (
    MOTIVO_BLOQUEIO_SEM_LASTRO,
    AuditoriaSemanticaLLMOutput,
    ItemReprovadoLLM,
    auditar_sugestoes,
)
from app.schemas import (
    AnamneseEstruturada,
    PerguntaSugerida,
    SintomaItem,
    SugestaoClinica,
)


def _criar_mock_gemini(parsed_obj: object) -> MagicMock:
    gemini_mock = MagicMock()
    gemini_mock.models.generate_content.return_value = SimpleNamespace(
        parsed=parsed_obj,
        text=None,
    )
    return gemini_mock


def _anamnese_dor_toracica(
    alergias: list[str] | None = None,
) -> AnamneseEstruturada:
    return AnamneseEstruturada(
        queixa_principal="Dor no peito desde ontem à noite",
        hda="Paciente relata dor torácica em aperto iniciada há cerca de 12 horas.",
        sintomas=[
            SintomaItem(
                nome="Dor torácica",
                duracao="12 horas",
                intensidade="Forte",
            )
        ],
        antecedentes="Não informado na consulta",
        medicamentos_em_uso="Não informado na consulta",
        alergias=alergias if alergias is not None else [],
        habitos="Não informado na consulta",
    )


def _evidencias_sca() -> list[dict[str, str]]:
    return [
        {
            "fonte": "PCDT",
            "arquivo": "pcdt_dor_toracica.pdf",
            "referencia": "SIGTAP 02.11.02.003-6",
            "conteudo": (
                "Protocolo de Síndrome Coronariana Aguda: realizar eletrocardiograma "
                "de 12 derivações em até 10 minutos na suspeita de dor torácica aguda. "
                "Código SIGTAP 02.11.02.003-6."
            ),
        },
        {
            "fonte": "PCDT",
            "arquivo": "pcdt_analgesia.pdf",
            "referencia": "PCDT Analgesia p. 12",
            "conteudo": (
                "Em dor aguda sem contraindicações, considerar Dipirona sódica 500mg "
                "ou Paracetamol 500mg conforme avaliação médica e histórico de alergias."
            ),
        },
    ]


def test_agente2_identifica_lacunas_priorizadas() -> None:
    anamnese = _anamnese_dor_toracica()
    saida_llm = LacunasLLMOutput(
        perguntas_sugeridas=[
            PerguntaSugerida(
                pergunta="A dor irradia para o braço esquerdo, costas, pescoço ou mandíbula?",
                prioridade="ALTA",
                motivo="Avaliar irradiação típica de síndrome coronariana aguda.",
            ),
            PerguntaSugerida(
                pergunta="Apresentou sudorese fria, náuseas ou falta de ar associadas?",
                prioridade="ALTA",
                motivo="Investigar sinais de gravidade autonômica e dispneia.",
            ),
            PerguntaSugerida(
                pergunta="A dor piora aos esforços ou melhora em repouso?",
                prioridade="ALTA",
                motivo="Caracterizar fator desencadeante isquêmico.",
            ),
            PerguntaSugerida(
                pergunta="Possui hipertensão, diabetes ou histórico familiar de infarto?",
                prioridade="MEDIA",
                motivo="Antecedentes cardiovasculares não foram informados na consulta.",
            ),
            PerguntaSugerida(
                pergunta="Pergunta excedente que deve ser limitada pelo teto de 4 itens?",
                prioridade="MEDIA",
                motivo="Garantir respeito ao limite máximo de 4 perguntas.",
            ),
        ]
    )
    gemini_mock = _criar_mock_gemini(saida_llm)

    resultado = analisar_lacunas(anamnese, gemini_client=gemini_mock)

    assert len(resultado) == MAX_PERGUNTAS_SUGERIDAS
    assert all(isinstance(p, PerguntaSugerida) for p in resultado)
    assert all(p.prioridade in {"ALTA", "MEDIA"} for p in resultado)
    assert resultado[0].prioridade == "ALTA"

    kwargs_gemini = gemini_mock.models.generate_content.call_args.kwargs
    assert kwargs_gemini["config"].temperature == 0.2
    assert kwargs_gemini["config"].response_schema is LacunasLLMOutput


def test_agente3_retorna_vazio_quando_rag_vazio() -> None:
    anamnese = _anamnese_dor_toracica()
    gemini_mock = MagicMock()
    groq_mock = MagicMock()

    resultado = sugerir_condutas(
        anamnese=anamnese,
        evidencias_rag=[],
        gemini_client=gemini_mock,
        groq_client=groq_mock,
    )

    assert resultado == []
    gemini_mock.models.generate_content.assert_not_called()
    groq_mock.chat.completions.create.assert_not_called()


def test_agente3_sugere_com_lastro_rag() -> None:
    anamnese = _anamnese_dor_toracica()
    evidencias = _evidencias_sca()

    saida_llm = SugestoesLLMOutput(
        sugestoes=[
            SugestaoClinica(
                id="sug-1",
                tipo="EXAME",
                nome="Eletrocardiograma de 12 derivações",
                justificativa="Exame obrigatório na investigação inicial de dor torácica aguda.",
                fonte_diretriz="PCDT — pcdt_dor_toracica.pdf",
                codigo_referencia="SIGTAP 02.11.02.003-6",
                trecho_comprobatorio=(
                    "realizar eletrocardiograma de 12 derivações em até 10 minutos "
                    "na suspeita de dor torácica aguda"
                ),
            )
        ]
    )
    gemini_mock = _criar_mock_gemini(saida_llm)

    resultado = sugerir_condutas(
        anamnese=anamnese,
        evidencias_rag=evidencias,
        gemini_client=gemini_mock,
    )

    assert len(resultado) == 1
    assert resultado[0].tipo == "EXAME"
    assert resultado[0].codigo_referencia == "SIGTAP 02.11.02.003-6"
    assert "PCDT" in resultado[0].fonte_diretriz
    assert resultado[0].status_auditoria == "VERIFICADO"

    kwargs_gemini = gemini_mock.models.generate_content.call_args.kwargs
    assert kwargs_gemini["config"].temperature == 0.1
    assert kwargs_gemini["config"].response_schema is SugestoesLLMOutput


def test_agente4_bloqueia_sugestao_sem_fonte_rag() -> None:
    anamnese = _anamnese_dor_toracica()
    evidencias = _evidencias_sca()

    sugestao_valida = SugestaoClinica(
        id="sug-99",
        tipo="EXAME",
        nome="Eletrocardiograma de 12 derivações",
        justificativa="Investigação inicial de dor torácica.",
        fonte_diretriz="PCDT — pcdt_dor_toracica.pdf",
        codigo_referencia="SIGTAP 02.11.02.003-6",
        trecho_comprobatorio=(
            "realizar eletrocardiograma de 12 derivações em até 10 minutos"
        ),
    )
    sugestao_inventada = SugestaoClinica(
        id="sug-100",
        tipo="EXAME",
        nome="Cintilografia Miocárdica de Repouso",
        justificativa="Exame avançado sugerido sem base documental.",
        fonte_diretriz="Diretriz Inexistente 2099",
        codigo_referencia="TUSS 99.99.999-9",
        trecho_comprobatorio="Solicitar cintilografia imediata para toda dor torácica.",
    )

    aprovadas, bloqueadas = auditar_sugestoes(
        anamnese=anamnese,
        sugestoes_brutas=[sugestao_valida, sugestao_inventada],
        evidencias_rag=evidencias,
    )

    assert len(aprovadas) == 1
    assert aprovadas[0].id == "sug-1"
    assert aprovadas[0].nome == "Eletrocardiograma de 12 derivações"
    assert aprovadas[0].status_auditoria == "VERIFICADO"

    assert len(bloqueadas) == 1
    assert bloqueadas[0].item_original == "Cintilografia Miocárdica de Repouso"
    assert bloqueadas[0].tipo == "EXAME"
    assert bloqueadas[0].motivo_bloqueio == MOTIVO_BLOQUEIO_SEM_LASTRO
    assert (
        bloqueadas[0].motivo_bloqueio
        == "BLOQUEADO PELO AGENTE 4: Sugestão sem lastro documental nas bases oficiais indexadas."
    )


def test_agente4_bloqueia_medicamento_por_alergia() -> None:
    anamnese = _anamnese_dor_toracica(alergias=["Dipirona"])
    evidencias = _evidencias_sca()

    sugestao_dipirona = SugestaoClinica(
        id="sug-1",
        tipo="MEDICAMENTO",
        nome="Dipirona sódica 500mg",
        justificativa="Analgesia sintomática.",
        fonte_diretriz="PCDT — pcdt_analgesia.pdf",
        codigo_referencia="PCDT Analgesia p. 12",
        trecho_comprobatorio=(
            "considerar Dipirona sódica 500mg ou Paracetamol 500mg"
        ),
    )
    sugestao_ecg = SugestaoClinica(
        id="sug-2",
        tipo="EXAME",
        nome="Eletrocardiograma de 12 derivações",
        justificativa="Avaliação inicial de dor torácica.",
        fonte_diretriz="PCDT — pcdt_dor_toracica.pdf",
        codigo_referencia="SIGTAP 02.11.02.003-6",
        trecho_comprobatorio=(
            "realizar eletrocardiograma de 12 derivações em até 10 minutos"
        ),
    )

    aprovadas, bloqueadas = auditar_sugestoes(
        anamnese=anamnese,
        sugestoes_brutas=[sugestao_dipirona, sugestao_ecg],
        evidencias_rag=evidencias,
    )

    assert len(aprovadas) == 1
    assert aprovadas[0].id == "sug-1"
    assert aprovadas[0].nome == "Eletrocardiograma de 12 derivações"
    assert aprovadas[0].status_auditoria == "VERIFICADO"

    assert len(bloqueadas) == 1
    assert bloqueadas[0].item_original == "Dipirona sódica 500mg"
    assert bloqueadas[0].tipo == "MEDICAMENTO"
    assert (
        bloqueadas[0].motivo_bloqueio
        == "BLOQUEADO PELO AGENTE 4: Conflito direto com alergia declarada (Dipirona)."
    )


def test_agente4_bloqueia_alergia_cruzada_penicilina_e_rag_vazio() -> None:
    anamnese = _anamnese_dor_toracica(alergias=["Penicilina"])
    evidencias = [
        {
            "fonte": "PCDT",
            "arquivo": "pcdt_infeccao.pdf",
            "referencia": "PCDT Infecções p. 5",
            "conteudo": "Primeira linha: Amoxicilina 500mg de 8/8h por 7 dias.",
        }
    ]
    sugestao_amoxicilina = SugestaoClinica(
        id="sug-1",
        tipo="MEDICAMENTO",
        nome="Amoxicilina 500mg",
        justificativa="Antibioticoterapia oral.",
        fonte_diretriz="PCDT — pcdt_infeccao.pdf",
        codigo_referencia="PCDT Infecções p. 5",
        trecho_comprobatorio="Primeira linha: Amoxicilina 500mg de 8/8h por 7 dias.",
    )

    aprovadas, bloqueadas = auditar_sugestoes(
        anamnese=anamnese,
        sugestoes_brutas=[sugestao_amoxicilina],
        evidencias_rag=evidencias,
    )
    assert aprovadas == []
    assert len(bloqueadas) == 1
    assert "Penicilina" in bloqueadas[0].motivo_bloqueio

    aprovadas_vazio, bloqueadas_vazio = auditar_sugestoes(
        anamnese=_anamnese_dor_toracica(),
        sugestoes_brutas=[sugestao_amoxicilina],
        evidencias_rag=[],
    )
    assert aprovadas_vazio == []
    assert len(bloqueadas_vazio) == 1
    assert bloqueadas_vazio[0].motivo_bloqueio == MOTIVO_BLOQUEIO_SEM_LASTRO


def test_agente4_auditoria_semantica_llm_com_mock() -> None:
    anamnese = _anamnese_dor_toracica()
    evidencias = _evidencias_sca()
    sugestao_paracetamol = SugestaoClinica(
        id="sug-1",
        tipo="MEDICAMENTO",
        nome="Paracetamol 500mg",
        justificativa="Analgésico.",
        fonte_diretriz="PCDT — pcdt_analgesia.pdf",
        codigo_referencia="PCDT Analgesia p. 12",
        trecho_comprobatorio="considerar Dipirona sódica 500mg ou Paracetamol 500mg",
    )
    gemini_mock = _criar_mock_gemini(
        AuditoriaSemanticaLLMOutput(
            itens_reprovados=[
                ItemReprovadoLLM(
                    sugestao_id="sug-1",
                    motivo="Contraindicação identificada na transcrição.",
                )
            ]
        )
    )

    aprovadas, bloqueadas = auditar_sugestoes(
        anamnese=anamnese,
        sugestoes_brutas=[sugestao_paracetamol],
        evidencias_rag=evidencias,
        transcricao_completa="[PACIENTE]: Tenho hepatopatia grave descompensada.",
        gemini_client=gemini_mock,
    )

    assert aprovadas == []
    assert len(bloqueadas) == 1
    assert bloqueadas[0].motivo_bloqueio.startswith("BLOQUEADO PELO AGENTE 4:")
    kwargs_gemini = gemini_mock.models.generate_content.call_args.kwargs
    assert kwargs_gemini["config"].temperature == 0.0


def test_enriquecimento_agentes_2_3_4_e_alergia_com_reacao() -> None:
    # Prompts exigem detalhamento sem alucinação
    assert "2 a 3 frases" in SYSTEM_INSTRUCTION_AGENTE2
    assert "estratificação de risco" in SYSTEM_INSTRUCTION_AGENTE2
    assert "2 a 4 frases" in SYSTEM_INSTRUCTION_AGENTE3
    assert "Posologia e esquema terapêutico a serem definidos pelo médico" in SYSTEM_INSTRUCTION_AGENTE3

    anamnese = _anamnese_dor_toracica(
        alergias=["Dipirona (relata placas avermelhadas e coceira generalizada pelo corpo)"]
    )
    evidencias = [
        {
            "fonte": "PCDT",
            "arquivo": "pcdt_analgesia.pdf",
            "referencia": "CID-10: R07.4",
            "conteudo": (
                "Em dor aguda com alergia a Dipirona, considerar Paracetamol 500mg "
                "por via oral de 6/6h (máximo 4g/dia) e monitorar dor no corpo ou sinais de alarme."
            ),
        },
        {
            "fonte": "PCDT",
            "arquivo": "pcdt_analgesia.pdf",
            "referencia": "CID-10: R07.4",
            "conteudo": "Dipirona sódica 500mg via oral de 6/6h em pacientes sem hipersensibilidade.",
        },
    ]

    # Agente 2 retorna motivo clínico detalhado (impacto diagnóstico/terapêutico)
    saida_ag2 = LacunasLLMOutput(
        perguntas_sugeridas=[
            PerguntaSugerida(
                pergunta="A dor irradia para braço esquerdo, pescoço ou mandíbula?",
                prioridade="ALTA",
                motivo=(
                    "Investiga irradiação clássica associada à síndrome coronariana aguda (red flag). "
                    "A confirmação positiva eleva a estratificação de risco imediato e prioriza ECG e troponina."
                ),
            )
        ]
    )
    lacunas = analisar_lacunas(anamnese, gemini_client=_criar_mock_gemini(saida_ag2))
    assert len(lacunas) == 1
    assert "estratificação de risco" in lacunas[0].motivo

    # Agente 3 gera justificativa clínica detalhada + posologia lastreada no RAG
    saida_ag3 = SugestoesLLMOutput(
        sugestoes=[
            SugestaoClinica(
                id="sug-1",
                tipo="MEDICAMENTO",
                nome="Paracetamol 500mg — dor no corpo e analgesia",
                justificativa=(
                    "Diante de dor torácica aguda intensa e alergia declarada à Dipirona, "
                    "o Paracetamol 500mg via oral de 6/6h (dose máxima de 4g/dia conforme diretriz) "
                    "constitui alternativa analgésica segura com lastro no PCDT."
                ),
                fonte_diretriz="PCDT",
                codigo_referencia="CID-10: R07.4",
                trecho_comprobatorio=(
                    "considerar Paracetamol 500mg por via oral de 6/6h (máximo 4g/dia) "
                    "e monitorar dor no corpo ou sinais de alarme"
                ),
            ),
            SugestaoClinica(
                id="sug-2",
                tipo="MEDICAMENTO",
                nome="Dipirona sódica 500mg",
                justificativa="Analgésico de primeira linha em pacientes sem alergia.",
                fonte_diretriz="PCDT",
                codigo_referencia="CID-10: R07.4",
                trecho_comprobatorio="Dipirona sódica 500mg via oral de 6/6h em pacientes sem hipersensibilidade.",
            ),
        ]
    )
    sugestoes_ag3 = sugerir_condutas(
        anamnese=anamnese,
        evidencias_rag=evidencias,
        gemini_client=_criar_mock_gemini(saida_ag3),
    )
    assert len(sugestoes_ag3) == 2

    # Agente 4 aprova Paracetamol (mesmo contendo "corpo" no nome, sem falso bloqueio pela reação!)
    # e bloqueia Dipirona pela substância principal antes dos parênteses
    aprovadas, bloqueadas = auditar_sugestoes(
        anamnese=anamnese,
        sugestoes_brutas=sugestoes_ag3,
        evidencias_rag=evidencias,
    )
    assert len(aprovadas) == 1
    assert "Paracetamol" in aprovadas[0].nome
    assert "6/6h" in aprovadas[0].justificativa
    assert aprovadas[0].fonte_diretriz == "PCDT"
    assert aprovadas[0].codigo_referencia == "CID-10: R07.4"

    assert len(bloqueadas) == 1
    assert bloqueadas[0].item_original == "Dipirona sódica 500mg"
    assert "Dipirona" in bloqueadas[0].motivo_bloqueio

