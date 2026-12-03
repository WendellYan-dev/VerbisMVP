from sqlalchemy import Boolean, Column, DateTime, Integer, JSON, String

from app.database import Base


class ConsultaDB(Base):
    __tablename__ = "consultas"

    id = Column(Integer, primary_key=True, index=True)
    uuid = Column(String(36), unique=True, index=True, nullable=False)
    status = Column(String(30), default="AGUARDANDO_REVISAO", nullable=False)
    paciente_nome = Column(String(200), nullable=False)
    paciente_cpf = Column(String(11), nullable=True, index=True)
    paciente_whatsapp = Column(String(30), nullable=False)
    consentimento_lgpd = Column(Boolean, nullable=False)
    acessibilidade_libras = Column(Boolean, nullable=False, default=False)
    criado_em = Column(DateTime(timezone=True), nullable=False)
    expira_em = Column(DateTime(timezone=True), nullable=True)

    transcricao_json = Column(JSON, nullable=False)
    anamnese_json = Column(JSON, nullable=False)
    perguntas_sugeridas_json = Column(JSON, nullable=False)
    sugestoes_aprovadas_json = Column(JSON, nullable=False)
    sugestoes_bloqueadas_json = Column(JSON, nullable=False)
    documento_paciente_json = Column(JSON, nullable=False)
