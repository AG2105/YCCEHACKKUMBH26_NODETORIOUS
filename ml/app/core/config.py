from pathlib import Path
from typing import Literal

from pydantic import AnyHttpUrl, Field, TypeAdapter, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.core.constants import ROOT


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="ML_", env_file=ROOT / ".env", env_file_encoding="utf-8",
        extra="ignore",
    )
    host: str = Field("0.0.0.0", min_length=1)
    port: int = Field(8001, ge=1, le=65535)
    env: str = "development"
    debug: bool = False
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    random_seed: int = Field(42, ge=0, lt=2**32)
    data_dir: Path = Path("data")
    model_dir: Path = Path("models")
    reference_genome: Literal["GRCh37", "GRCh38"] = "GRCh38"
    max_upload_mb: int = Field(50, gt=0)
    allowed_origins: str = (
        "http://localhost:5173,http://localhost:3000,http://localhost:8000"
    )

    @field_validator("data_dir", "model_dir")
    @classmethod
    def resolve_path(cls, path: Path) -> Path:
        return (ROOT / path).resolve()

    @field_validator("allowed_origins")
    @classmethod
    def validate_origins(cls, origins: str) -> str:
        result = []
        for item in origins.split(","):
            if not item.strip():
                continue
            url = TypeAdapter(AnyHttpUrl).validate_python(item.strip())
            if (url.username or url.password or url.query or url.fragment
                    or url.path not in ("", "/", None)):
                raise ValueError("Expected a bare HTTP origin")
            result.append(str(url).rstrip("/"))
        return ",".join(result)


settings = Settings()
