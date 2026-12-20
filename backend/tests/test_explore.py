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
        q = query.lower()
        if "wedding" in q or "bride" in q or "haldi" in q:
            vec[0] = 1.0
        elif "landscape" in q or "nature" in q or "mountain" in q:
            vec[1] = 1.0
        else:
            vec[2] = 1.0
        return vec


@pytest.fixture()
def test_schema():
    schema_name = f"kwikpic_test_{uuid.uuid4().hex[:8]}"
    yield schema_name
    conninfo, _ = _sanitize_conninfo(settings.database_url)
    with psycopg.connect(conninfo, autocommit=True) as conn:
        conn.execute(f"DROP SCHEMA IF EXISTS {schema_name} CASCADE")


def test_explore_summary_and_detail(test_schema: str, tmp_path) -> None:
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
            f1 = conn.execute(
                "INSERT INTO synced_folders (folder_path, display_name) VALUES (%s, %s) RETURNING id",
                ("/tmp/wed", "Wedding"),
            ).fetchone()["id"]
            f2 = conn.execute(
                "INSERT INTO synced_folders (folder_path, display_name) VALUES (%s, %s) RETURNING id",
                ("/tmp/nat", "Nature"),
            ).fetchone()["id"]

            t1 = datetime(2025, 2, 1, tzinfo=timezone.utc)
            t2 = datetime(2025, 3, 1, tzinfo=timezone.utc)

            p1 = conn.execute(
                """
                INSERT INTO photos (folder_id, path, filename, width, height, mtime, taken_at, file_size, is_locked)
                VALUES (%s, '/tmp/wed/1.jpg', '1.jpg', 1000, 1000, %s, %s, 500000, FALSE)
                RETURNING id
                """,
                (f1, time.time(), t1),
            ).fetchone()["id"]
            p2 = conn.execute(
                """
                INSERT INTO photos (folder_id, path, filename, width, height, mtime, taken_at, file_size, is_locked)
                VALUES (%s, '/tmp/nat/2.jpg', '2.jpg', 1000, 1000, %s, %s, 900000, FALSE)
                RETURNING id
                """,
                (f2, time.time(), t2),
            ).fetchone()["id"]
            p_locked = conn.execute(
                """
                INSERT INTO photos (folder_id, path, filename, width, height, mtime, taken_at, file_size, is_locked)
                VALUES (%s, '/tmp/wed/secret.jpg', 'secret.jpg', 1000, 1000, %s, %s, 999999, TRUE)
                RETURNING id
                """,
                (f1, time.time(), t2),
            ).fetchone()["id"]

        wed_vec = np.zeros((512,), dtype=np.float32)
        wed_vec[0] = 1.0
        nat_vec = np.zeros((512,), dtype=np.float32)
        nat_vec[1] = 1.0

        db.upsert_photo_embedding(p1, wed_vec)
        db.upsert_photo_embedding(p2, nat_vec)
        db.upsert_photo_embedding(p_locked, wed_vec)

        res = client.get("/api/explore", params={"fresh": "true"})
        assert res.status_code == 200
        data = res.json()
        assert data["indexed_photos"] == 2  # locked excluded
        by_slug = {c["slug"]: c for c in data["categories"]}
        assert by_slug["weddings"]["photo_count"] == 1
        assert by_slug["weddings"]["cover_photo_ids"] == [p1]
        assert by_slug["nature"]["photo_count"] == 1

        detail_res = client.get("/api/explore/weddings", params={"threshold": 0.2})
        assert detail_res.status_code == 200
        detail = detail_res.json()
        assert detail["total"] == 1
        assert [p["photo_id"] for p in detail["photos"]] == [p1]

        bad_res = client.get("/api/explore/not-a-category")
        assert bad_res.status_code == 404
