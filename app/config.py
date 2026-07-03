from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "sqlite:///./petrol.db"
    debug: bool = False
    host: str = "0.0.0.0"
    port: int = 8000
    cors_origins: str = "https://petrol-1oz7.onrender.com"
    refresh_min_interval: int = 300
    refresh_minutes: int = 15
    report_ttl_hours: int = 6
    benzuber_minutes: int = 60
    data_source: str = "russiabase"
    # API-ключ для мутирующих эндпоинтов (POST). Пустой = без защиты (dev).
    api_key: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        raw = [o.strip() for o in self.cors_origins.split(",") if o.strip()]
        if self.debug and "http://localhost:8001" not in raw:
            raw.append("http://localhost:8001")
        return raw


settings = Settings()
