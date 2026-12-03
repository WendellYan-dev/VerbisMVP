import json
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[2]

# Frontend local (npm run dev) sempre liberado no CORS
ORIGENS_LOCAIS_PADRAO: tuple[str, ...] = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
)


def normalizar_origem(origem: str) -> str:
    """Remove espaços, aspas e a barra final: o navegador envia a origem sem "/"."""
    return origem.strip().strip("\"'").strip().rstrip("/")


def separar_origens(valor: str) -> list[str]:
    """Lê origens separadas por vírgula (ou uma lista JSON) já normalizadas."""
    texto = (valor or "").strip()
    itens: list[str] = []
    if texto.startswith("["):
        try:
            lista = json.loads(texto)
        except json.JSONDecodeError:
            lista = None
        if isinstance(lista, list):
            itens = [str(item) for item in lista]
    if not itens:
        itens = texto.split(",")
    return [origem for origem in (normalizar_origem(i) for i in itens) if origem]

DEFAULT_GROQ_FALLBACK_MODELS: list[str] = [
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
]
# Reservas usadas só depois dos modelos principais da Groq e do Gemini.
DEFAULT_GEMINI_FALLBACK_MODELS: list[str] = [
    "gemini-3.6-flash",
    "gemini-3.5-flash-lite",
]
DEFAULT_GROQ_RESERVA_MODELS: list[str] = [
    "llama-3.3-70b-versatile",
]


class Settings(BaseSettings):
    AMBIENTE: str = "local"
    DATABASE_URL: str = "sqlite:///./verbis.db"
    FRONTEND_URL: str = "http://localhost:5173"
    BACKEND_URL: str = "http://localhost:8000"
    # Domínios extras liberados no CORS, separados por vírgula
    # (ex.: "https://verbis.vercel.app,https://www.meudominio.com.br").
    ALLOWED_ORIGINS: str = ""
    GROQ_API_KEY: str = ""
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.8-flash"
    GROQ_LLM_MODEL: str = "openai/gpt-oss-120b"
    LLM_PRIMARY_PROVIDER: str = "groq"
    GROQ_FALLBACK_MODELS: list[str] = Field(
        default_factory=lambda: list(DEFAULT_GROQ_FALLBACK_MODELS)
    )
    GEMINI_FALLBACK_MODELS: list[str] = Field(
        default_factory=lambda: list(DEFAULT_GEMINI_FALLBACK_MODELS)
    )
    GROQ_RESERVA_MODELS: list[str] = Field(
        default_factory=lambda: list(DEFAULT_GROQ_RESERVA_MODELS)
    )
    # Cooldown de um modelo após 429 quando o provedor não informa o prazo.
    LLM_CIRCUIT_BREAKER_COOLDOWN_SEGUNDOS: int = 300
    # Tempo máximo que cada chamada de IA aguarda a liberação de um modelo
    # quando toda a cadeia está ocupada (limite por minuto ou sobrecarga).
    LLM_ESPERA_MAXIMA_SEGUNDOS: int = 40

    @field_validator("LLM_PRIMARY_PROVIDER", mode="before")
    @classmethod
    def _normalizar_provedor_primario(cls, valor: object) -> str:
        if valor is None:
            return "groq"
        texto = str(valor).strip().lower()
        if not texto:
            return "groq"
        if texto not in {"groq", "gemini"}:
            raise ValueError(
                "LLM_PRIMARY_PROVIDER inválido: utilize 'groq' ou 'gemini'."
            )
        return texto

    @property
    def origens_cors(self) -> list[str]:
        """FRONTEND_URL + ALLOWED_ORIGINS + frontend local, sem duplicatas."""
        origens: list[str] = []
        candidatas = [
            *separar_origens(self.FRONTEND_URL),
            *separar_origens(self.ALLOWED_ORIGINS),
            *ORIGENS_LOCAIS_PADRAO,
        ]
        for origem in candidatas:
            if origem not in origens:
                origens.append(origem)
        return origens

    model_config = SettingsConfigDict(
        env_file=(str(ROOT_DIR / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
