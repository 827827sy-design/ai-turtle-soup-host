from functools import lru_cache
from urllib.parse import quote_plus

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "AI Turtle Soup Host"
    app_env: str = "local"
    app_host: str = "0.0.0.0"
    app_port: int = 8000
    mysql_host: str = "127.0.0.1"
    mysql_port: int = 3306
    mysql_user: str = "root"
    mysql_password: str = ""
    mysql_database: str = "turtle_soup_ai"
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
        user = quote_plus(self.mysql_user)
        password = quote_plus(self.mysql_password)
        auth = f"{user}:{password}" if password else user
        return f"mysql+aiomysql://{auth}@{self.mysql_host}:{self.mysql_port}/{self.mysql_database}?charset=utf8mb4"

    @property
    def has_ai_key(self) -> bool:
        value = (self.deepseek_api_key or "").strip()
        return bool(value and "在这里填写" not in value and "your" not in value.lower())


@lru_cache
def get_settings() -> Settings:
    return Settings()
