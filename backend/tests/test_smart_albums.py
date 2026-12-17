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


@pytest.fixture()
def test_schema():
    schema_name = f"kwikpic_test_{uuid.uuid4().hex[:8]}"
    yield schema_name
    conninfo, _ = _sanitize_conninfo(settings.database_url)
    with psycopg.connect(conninfo, autocommit=True) as conn:
        conn.execute(f"DROP SCHEMA IF EXISTS {schema_name} CASCADE")


def test_smart_albums_preview_create_and_auto_update(test_schema: str, tmp_path) -> None:
    app = create_app(
        database_url=settings.database_url,
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )

    with TestClient(app) as client:
        db = Database(settings.database_url, schema=test_schema)
        with db._connect() as conn:
            fid = conn.execute(
                "INSERT INTO synced_folders (folder_path, display_name) VALUES (%s, %s) RETURNING id",
                ("/tmp/haldi", "Haldi"),
            ).fetchone()["id"]
            now = datetime.now(timezone.utc)
            p1 = conn.execute(
                """
                INSERT INTO photos (
                    folder_id, path, filename, width, height, mtime, taken_at,
                    file_size, camera_model, is_favorite, is_locked
                ) VALUES (
                    %s, '/tmp/haldi/1.jpg', '1.jpg', 4000, 3000, %s, %s,
                    6000000, 'ILCE-7M4', TRUE, FALSE
                ) RETURNING id
                """,
                (fid, time.time(), now),
            ).fetchone()["id"]
            p_locked = conn.execute(
                """
                INSERT INTO photos (
                    folder_id, path, filename, width, height, mtime, taken_at,
                    file_size, camera_model, is_favorite, is_locked
                ) VALUES (
                    %s, '/tmp/haldi/secret.jpg', 'secret.jpg', 4000, 3000, %s, %s,
                    6000000, 'ILCE-7M4', TRUE, TRUE
                ) RETURNING id
                """,
                (fid, time.time(), now),
            ).fetchone()["id"]
            assert p_locked > 0

        rules = {
            "match": "all",
            "folder_ids": [fid],
            "camera_models": ["ILCE-7M4"],
            "favorites_only": True,
            "min_size_mb": 5.0,
        }
        prev_res = client.post("/api/albums/smart-preview", json=rules)
        assert prev_res.status_code == 200
        assert prev_res.json()["total"] == 1
        assert prev_res.json()["sample_photo_ids"] == [p1]

        create_res = client.post(
            "/api/albums",
            json={
                "title": "Golden Favorites",
                "description": "Auto-updated",
                "is_smart": True,
                "rules": rules,
            },
        )
        assert create_res.status_code == 200
        album = create_res.json()["album"]
        assert album["is_smart"] is True
        assert album["photo_count"] == 1
        album_id = album["id"]

        # Newly synced matching photo automatically appears
        with db._connect() as conn:
            p2 = conn.execute(
                """
                INSERT INTO photos (
                    folder_id, path, filename, width, height, mtime, taken_at,
                    file_size, camera_model, is_favorite, is_locked
                ) VALUES (
                    %s, '/tmp/haldi/2.jpg', '2.jpg', 4000, 3000, %s, %s,
                    7000000, 'ILCE-7M4', TRUE, FALSE
                ) RETURNING id
                """,
                (fid, time.time(), now),
            ).fetchone()["id"]

        detail_res = client.get(f"/api/albums/{album_id}")
        assert detail_res.status_code == 200
        detail = detail_res.json()
        assert detail["album"]["photo_count"] == 2
        assert {p["photo_id"] for p in detail["photos"]} == {p1, p2}

        # Manual photo mutation on smart album is rejected
        add_res = client.post(
            f"/api/albums/{album_id}/photos", json={"photo_ids": [p1]}
        )
        assert add_res.status_code == 400
