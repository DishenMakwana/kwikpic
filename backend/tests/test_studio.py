import time
import uuid
from datetime import datetime, timezone

import numpy as np
import psycopg
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db import _sanitize_conninfo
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


def test_studio_photos_by_ids_and_album(test_schema: str, tmp_path) -> None:
    app = create_app(
        database_url=settings.database_url,
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )

    with TestClient(app) as client:
        from app.db import Database

        db = Database(settings.database_url, schema=test_schema)
        with db._connect() as conn:
            fid = conn.execute(
                "INSERT INTO synced_folders (folder_path, display_name) VALUES (%s, %s) RETURNING id",
                ("/tmp/studio", "StudioFolder"),
            ).fetchone()["id"]
            now = datetime.now(timezone.utc)
            p1 = conn.execute(
                "INSERT INTO photos (folder_id, path, filename, width, height, mtime, taken_at, is_locked) VALUES (%s, '/tmp/studio/1.jpg', '1.jpg', 1200, 800, %s, %s, FALSE) RETURNING id",
                (fid, time.time(), now),
            ).fetchone()["id"]
            p2 = conn.execute(
                "INSERT INTO photos (folder_id, path, filename, width, height, mtime, taken_at, is_locked) VALUES (%s, '/tmp/studio/2.jpg', '2.jpg', 1200, 800, %s, %s, FALSE) RETURNING id",
                (fid, time.time(), now),
            ).fetchone()["id"]
            p_locked = conn.execute(
                "INSERT INTO photos (folder_id, path, filename, width, height, mtime, taken_at, is_locked) VALUES (%s, '/tmp/studio/secret.jpg', 'secret.jpg', 1200, 800, %s, %s, TRUE) RETURNING id",
                (fid, time.time(), now),
            ).fetchone()["id"]

        res_ids = client.get(
            "/api/studio/photos", params={"ids": f"{p2},{p1},{p_locked}"}
        )
        assert res_ids.status_code == 200
        # Preserves caller order and excludes locked
        assert [p["photo_id"] for p in res_ids.json()["photos"]] == [p2, p1]

        album = client.post(
            "/api/albums",
            json={"title": "Trip Reel", "photo_ids": [p1, p2]},
        ).json()["album"]

        res_album = client.get(
            "/api/studio/photos", params={"album_id": album["id"]}
        )
        assert res_album.status_code == 200
        assert res_album.json()["title"] == "Trip Reel"
        assert {p["photo_id"] for p in res_album.json()["photos"]} == {p1, p2}
