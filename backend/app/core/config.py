"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Application
    app_name: str = "ThulasiConnect"
    app_env: str = "development"
    app_debug: bool = True
    app_secret_key: str = "dev-only-set-in-env"
    jwt_secret_key: str = "dev-only-set-jwt-in-env"
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 480

    # Server & CORS
    backend_host: str = "127.0.0.1"
    backend_port: int = 8000
    cors_allowed_origins: str = "http://127.0.0.1:5173,http://localhost:5173"

    # Authentication Rate Limiting
    rate_limit_enabled: bool = True
    login_rate_limit_max_attempts: int = 8
    login_rate_limit_window_seconds: int = 300
    reset_rate_limit_max_attempts: int = 5
    reset_rate_limit_window_seconds: int = 300

    # Database
    database_url: str = "postgresql+psycopg://postgres@127.0.0.1:5432/thulasiconnect_dev"

    @field_validator("database_url", mode="before")
    @classmethod
    def normalize_database_url(cls, v: str) -> str:
        if isinstance(v, str):
            if v.startswith("postgres://"):
                return v.replace("postgres://", "postgresql+psycopg://", 1)
            elif v.startswith("postgresql://") and not v.startswith("postgresql+psycopg://"):
                return v.replace("postgresql://", "postgresql+psycopg://", 1)
        return v

    # Ollama local LLM
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "qwen2.5:1.5b"
    ollama_request_timeout_seconds: int = 45

    # Speech-to-Text provider selection & fallback policy
    # Automatically prefers "sarvam" when a non-placeholder SARVAM_API_KEY is configured and
    # TRANSCRIPTION_PROVIDER is not explicitly pinned; safely uses "faster_whisper" otherwise.
    transcription_provider: Literal["sarvam", "faster_whisper", "indiaspeaks"] = "sarvam"
    transcription_fallback_enabled: bool = True

    # Sarvam AI Saaras v4 Realtime Streaming (backend-only secret, never expose to VITE_* or responses)
    sarvam_api_key: str = ""
    sarvam_ws_url: str = "wss://api.sarvam.ai/speech-to-text-realtime/ws"
    sarvam_stt_model: str = "saaras:v4"
    sarvam_sample_rate: int = 16000
    sarvam_endpointing: Literal["vad", "manual"] = "vad"
    sarvam_reconnect_max_attempts: int = 3
    sarvam_buffer_max_seconds: int = 4
    sarvam_chunk_bytes: int = 3200
    sarvam_keyterms_csv: str = ""

    # Faster-Whisper local CPU INT8 STT (in-memory only)
    whisper_model_size: str = "base"
    whisper_device: str = "cpu"
    whisper_compute_type: str = "int8"
    whisper_cpu_threads: int = 4
    whisper_beam_size: int = 3
    whisper_vad_filter: bool = True
    whisper_download_root: str = "ai-services/models"

    # Audio storage prohibition guard (always False)
    audio_storage_enabled: bool = False

    # Default escalation thresholds (minutes overdue)
    escalation_branch_manager_overdue_minutes: int = 60
    escalation_zonal_manager_overdue_minutes: int = 240
    escalation_owner_overdue_minutes: int = 1440

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_allowed_origins.split(",") if o.strip()]

    @property
    def resolved_whisper_download_root(self) -> str:
        p = Path(self.whisper_download_root)
        if not p.is_absolute():
            p = PROJECT_ROOT / p
        return str(p)

    @model_validator(mode="after")
    def _resolve_default_transcription_provider(self) -> "Settings":
        # If provider wasn't explicitly pinned via env/kwarg and Sarvam key is absent,
        # default safely to local Faster-Whisper so fresh installs stay operational.
        if "transcription_provider" not in self.model_fields_set and not is_sarvam_key_usable(
            self.sarvam_api_key
        ):
            self.transcription_provider = "faster_whisper"
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


_INSECURE_SECRET_MARKERS = (
    "dev-only",
    "replace",
    "change-me",
    "changeme",
    "insecure",
    "default",
    "placeholder",
    "secret",
)


def is_sarvam_key_usable(key: str | None) -> bool:
    """Return True when key looks like a configured non-placeholder Sarvam subscription key."""
    cleaned = (key or "").strip()
    if len(cleaned) < 16:
        return False
    lower = cleaned.lower()
    return not any(marker in lower for marker in _INSECURE_SECRET_MARKERS)


def validate_production_security(settings: Settings) -> None:
    """Fail closed at startup when APP_ENV=production uses missing, short, or placeholder secrets."""
    if (settings.app_env or "").strip().lower() != "production":
        return

    for field_name in ("app_secret_key", "jwt_secret_key"):
        val = (getattr(settings, field_name, "") or "").strip()
        lower = val.lower()
        if not val or len(val) < 32 or any(marker in lower for marker in _INSECURE_SECRET_MARKERS):
            raise RuntimeError(
                f"Security configuration error: {field_name.upper()} must be a strong (>=32 chars), non-placeholder secret in production."
            )

    if (settings.transcription_provider or "").strip().lower() == "sarvam":
        sarvam_key = (settings.sarvam_api_key or "").strip()
        sarvam_lower = sarvam_key.lower()
        if (
            not sarvam_key
            or len(sarvam_key) < 16
            or any(marker in sarvam_lower for marker in _INSECURE_SECRET_MARKERS)
        ):
            raise RuntimeError(
                "Security configuration error: SARVAM_API_KEY must be a non-placeholder key in production when TRANSCRIPTION_PROVIDER=sarvam."
            )

    if "*" in settings.cors_origins_list:
        raise RuntimeError(
            "Security configuration error: CORS_ALLOWED_ORIGINS cannot contain '*' wildcard in production."
        )
