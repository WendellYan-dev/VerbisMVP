from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[2]

DEFAULT_GROQ_FALLBACK_MODELS: list[str] = [
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
]


class Settings(BaseSettings):
    AMBIENTE: str = "local"
    DATABASE_URL: str = "sqlite:///./verbis.db"
    FRONTEND_URL: str = "http://localhost:5173"
    BACKEND_URL: str = "http://localhost:8000"
    GROQ_API_KEY: str = ""
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.8-flash"
    GROQ_LLM_MODEL: str = "openai/gpt-oss-120b"
    LLM_PRIMARY_PROVIDER: str = "groq"
    GROQ_FALLBACK_MODELS: list[str] = Field(
        default_factory=lambda: list(DEFAULT_GROQ_FALLBACK_MODELS)
    )
    LLM_CIRCUIT_BREAKER_COOLDOWN_SEGUNDOS: int = 300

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

    model_config = SettingsConfigDict(
        env_file=(str(ROOT_DIR / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
