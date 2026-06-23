from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    app_name: str = "AI Turtle Soup Host"
    app_env: str = "local"
    app_host: str = "0.0.0.0"
    app_port: int = 8000
    database_url_override: str = Field(default="", alias="DATABASE_URL")
    local_database_file: str = "turtle-soup.local.db"
    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com"
    deepseek_model: str = "deepseek-v4-flash"
    deepseek_import_model: str = "deepseek-v4-pro"
    deepseek_ask_model: str = "deepseek-v4-flash"
    ai_temperature: float = 0.1
    host_debug: bool = True
    access_password: str = Field(default="", description="Dev access password.")

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def database_url(self) -> str:
        if self.database_url_override.strip():
            return self.database_url_override.strip()

        data_dir = BACKEND_ROOT / "data"
        data_dir.mkdir(parents=True, exist_ok=True)
        db_path = data_dir / self.local_database_file
        return f"sqlite+aiosqlite:///{db_path.as_posix()}"

    @property
    def has_ai_key(self) -> bool:
        value = (self.deepseek_api_key or "").strip()
        return bool(value and "在这里填写" not in value and "your" not in value.lower())


@lru_cache
def get_settings() -> Settings:
    return Settings()
