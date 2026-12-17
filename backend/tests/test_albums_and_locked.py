import io
import time
import uuid
import zipfile
from pathlib import Path

import numpy as np
import psycopg
import pytest
from fastapi.testclient import TestClient
from PIL import Image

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
        vec = np.zeros(512, dtype=np.float32)
        vec[0] = 1.0
        return [
            DetectedFace(bbox=[10.0, 10.0, 90.0, 90.0], det_score=0.99, embedding=vec)
        ]


@pytest.fixture()
def test_schema():
    schema_name = f"kwikpic_test_{uuid.uuid4().hex[:8]}"
    yield schema_name
    conninfo, _ = _sanitize_conninfo(settings.database_url)
    with psycopg.connect(conninfo, autocommit=True) as conn:
        conn.execute(f"DROP SCHEMA IF EXISTS {schema_name} CASCADE")


def _make_png(path: Path, color: tuple[int, int, int]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (64, 64), color=color).save(path, format="PNG")


def test_custom_albums(tmp_path: Path, test_schema: str) -> None:
    folder = tmp_path / "photos"
    _make_png(folder / "one.png", (200, 40, 40))
    _make_png(folder / "two.png", (40, 200, 40))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )
    with TestClient(app) as client:
        res = client.post("/api/index", json={"folder_path": str(folder)})
        assert res.status_code == 200
        for _ in range(60):
            st = client.get("/api/index/status").json()
            progress = st.get("progress", st)
            if progress.get("status") == "completed":
                break
            time.sleep(0.05)

        photos_res = client.get("/api/photos").json()
        assert photos_res["total"] == 2
        pids = [p["photo_id"] for p in photos_res["photos"]]

        # Create album with first photo
        created = client.post(
            "/api/albums",
            json={"title": "Wedding", "photo_ids": [pids[0]]},
        )
        assert created.status_code == 200
        album_id = created.json()["album"]["id"]

        # Add second photo & verify detail
        added = client.post(
            f"/api/albums/{album_id}/photos",
            json={"photo_ids": [pids[1]]},
        )
        assert added.status_code == 200
        assert added.json()["photo_count"] == 2

        detail = client.get(f"/api/albums/{album_id}")
        assert detail.status_code == 200
        assert len(detail.json()["photos"]) == 2

        # ZIP export contains both photos
        zip_res = client.get(f"/api/albums/{album_id}/download")
        assert zip_res.status_code == 200
        with zipfile.ZipFile(io.BytesIO(zip_res.content)) as zf:
            assert len(zf.namelist()) == 2
