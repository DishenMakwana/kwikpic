import time
import uuid
from datetime import datetime, timezone

import numpy as np
import psycopg
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db import Database, _sanitize_conninfo
from app.main import create_app
from app.services.clip_engine import ClipEngine
from app.services.face_engine import DetectedFace, FaceEngine


class MockFaceEngine(FaceEngine):
    def __init__(self) -> None:
        self.model_name = "mock-face"
        self.det_size = (640, 640)
        self.providers = ["CPUExecutionProvider"]
        self._app = object()

    def load(self) -> None:
        return None

    def extract_faces(self, image_bgr: np.ndarray) -> list[DetectedFace]:
        return []


class MockClipEngine(ClipEngine):
    def __init__(self) -> None:
        self.model_id = "mock-clip"

    def encode_text(self, query: str) -> np.ndarray:
        vec = np.zeros((512,), dtype=np.float32)
        if "award-winning" in query.lower() or "candid" in query.lower():
            vec[0] = 1.0
        else:
            vec[1] = 1.0
        return vec


@pytest.fixture()
def test_schema():
    schema_name = f"kwikpic_test_{uuid.uuid4().hex[:8]}"
    yield schema_name
    conninfo, _ = _sanitize_conninfo(settings.database_url)
    with psycopg.connect(conninfo, autocommit=True) as conn:
        conn.execute(f"DROP SCHEMA IF EXISTS {schema_name} CASCADE")


def test_best_shots_scoring_and_filters(test_schema: str, tmp_path) -> None:
    app = create_app(
        database_url=settings.database_url,
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
        clip_engine=MockClipEngine(),
    )

    with TestClient(app) as client:
        db = Database(settings.database_url, schema=test_schema)
        with db._connect() as conn:
            fid = conn.execute(
                "INSERT INTO synced_folders (folder_path, display_name) VALUES (%s, %s) RETURNING id",
                ("/tmp/portfolio", "Portfolio"),
            ).fetchone()["id"]
            now = datetime.now(timezone.utc)

            # High-aesthetic portrait (sharp + favorite + positive CLIP)
            p_hero = conn.execute(
                """
                INSERT INTO photos (folder_id, path, filename, width, height, mtime, taken_at, file_size, face_count, overall_blur_score, is_favorite, is_locked)
                VALUES (%s, '/tmp/portfolio/hero.jpg', 'hero.jpg', 4000, 3000, %s, %s, 8000000, 1, 140.0, TRUE, FALSE)
                RETURNING id
                """,
                (fid, time.time(), now),
            ).fetchone()["id"]
            # Low-aesthetic scenic shot (blurry + negative CLIP)
            p_blur = conn.execute(
                """
                INSERT INTO photos (folder_id, path, filename, width, height, mtime, taken_at, file_size, face_count, overall_blur_score, is_favorite, is_locked)
                VALUES (%s, '/tmp/portfolio/blur.jpg', 'blur.jpg', 1000, 800, %s, %s, 500000, 0, 12.0, FALSE, FALSE)
                RETURNING id
                """,
                (fid, time.time(), now),
            ).fetchone()["id"]
            # Screenshot utility (excluded by default)
            p_screen = conn.execute(
                """
                INSERT INTO photos (folder_id, path, filename, width, height, mtime, taken_at, file_size, utility_category, is_locked)
                VALUES (%s, '/tmp/portfolio/screen.png', 'screen.png', 1920, 1080, %s, %s, 400000, 'screenshot', FALSE)
                RETURNING id
                """,
                (fid, time.time(), now),
            ).fetchone()["id"]
            # Locked photo (must be excluded)
            p_locked = conn.execute(
                """
                INSERT INTO photos (folder_id, path, filename, width, height, mtime, taken_at, file_size, is_locked)
                VALUES (%s, '/tmp/portfolio/secret.jpg', 'secret.jpg', 4000, 3000, %s, %s, 9000000, TRUE)
                RETURNING id
                """,
                (fid, time.time(), now),
            ).fetchone()["id"]

        pos_vec = np.zeros((512,), dtype=np.float32)
        pos_vec[0] = 1.0
        neg_vec = np.zeros((512,), dtype=np.float32)
        neg_vec[1] = 1.0

        db.upsert_photo_embedding(p_hero, pos_vec)
        db.upsert_photo_embedding(p_blur, neg_vec)
        db.upsert_photo_embedding(p_screen, pos_vec)
        db.upsert_photo_embedding(p_locked, pos_vec)

        res = client.get("/api/best-shots", params={"tier": "all", "fresh": "true"})
        assert res.status_code == 200
        data = res.json()
        assert data["scored_total"] == 2  # screenshot & locked excluded
        assert [p["photo_id"] for p in data["photos"]] == [p_hero, p_blur]
        assert data["photos"][0]["similarity"] > data["photos"][1]["similarity"]

        people_res = client.get("/api/best-shots", params={"tier": "all", "focus": "people"})
        assert people_res.status_code == 200
        assert [p["photo_id"] for p in people_res.json()["photos"]] == [p_hero]

        scenic_res = client.get("/api/best-shots", params={"tier": "all", "focus": "scenic"})
        assert scenic_res.status_code == 200
        assert [p["photo_id"] for p in scenic_res.json()["photos"]] == [p_blur]
