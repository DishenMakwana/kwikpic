from pathlib import Path
from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Runtime configuration for the local kwikpic FastAPI backend."""

    model_config = SettingsConfigDict(
        env_prefix="KWIKPIC_",
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    host: str = "127.0.0.1"
    port: int = 8000
    data_dir: Path = BASE_DIR / "data"
    database_url: str = Field(
        default="postgresql://postgres:root1234@127.0.0.1:5432/postgres?schema=kwikpic",
        validation_alias=AliasChoices("DATABASE_URL", "KWIKPIC_DATABASE_URL"),
    )
    db_schema: str = Field(
        default="kwikpic",
        validation_alias=AliasChoices("DB_SCHEMA", "KWIKPIC_DB_SCHEMA"),
    )
    model_name: str = "antelopev2"
    det_size: tuple[int, int] = (1600, 1600)
    det_thresh: float = 0.35
    tiled_detection: bool = True
    default_threshold: float = 0.55
    precompute_min_threshold: float = 0.25
    face_strip_min_det_score: float = 0.72
    face_strip_min_size_px: int = 64
    face_strip_min_blur_score: float = 4.0
    face_strip_max_yaw_ratio: float = 0.40
    face_strip_min_eye_span_ratio: float = 0.24
    thumbnail_max_size: int = 480
    preview_max_size: int = 2048
    preview_webp_quality: int = 85
    sync_concurrency: int = 5
    google_client_id: str = ""
    google_client_secret: str = ""
    google_photos_dir: Path = Path.home() / "Documents" / "personal" / "Photos"
    clip_model_id: str = "Xenova/clip-vit-base-patch32"
    clip_default_threshold: float = 0.18
    supported_extensions: tuple[str, ...] = (
        ".jpg",
        ".jpeg",
        ".png",
        ".webp",
        ".heic",
        ".heif",
        ".dng",
    )

    @property
    def thumb_dir(self) -> Path:
        return self.data_dir / "thumbs"

    @property
    def preview_dir(self) -> Path:
        return self.data_dir / "previews"

    @property
    def models_dir(self) -> Path:
        return self.data_dir / "models"


settings = Settings()
