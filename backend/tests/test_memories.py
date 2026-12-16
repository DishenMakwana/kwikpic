import os
import time
import uuid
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
from app.services.memories import pick_diverse_hero_shots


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
        return [DetectedFace(bbox=[10.0, 10.0, 90.0, 90.0], det_score=0.98, embedding=vec)]


@pytest.fixture
def test_schema() -> str:
    schema = f"kwikpic_test_{uuid.uuid4().hex[:8]}"
    yield schema
    clean_url, _ = _sanitize_conninfo(settings.database_url)
    with psycopg.connect(clean_url, autocommit=True) as conn:
        conn.execute(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE')


def _make_png(path: Path, color: tuple[int, int, int]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (120, 120), color=color).save(path, format="PNG")


def test_pick_diverse_hero_shots_enforces_spacing() -> None:
    items = [
        {"photo_id": 1, "folder_id": 1, "taken_ts": 1000.0, "is_favorite": True, "face_count": 1, "max_blur_score": 20.0},
        {"photo_id": 2, "folder_id": 1, "taken_ts": 1002.0, "is_favorite": False, "face_count": 1, "max_blur_score": 30.0},
        {"photo_id": 3, "folder_id": 1, "taken_ts": 1060.0, "is_favorite": False, "face_count": 1, "max_blur_score": 15.0},
    ]
    picked = pick_diverse_hero_shots(items, limit=2, min_gap_seconds=30)
    assert [p["photo_id"] for p in picked] == [1, 3]


def test_memories_api_endpoint(tmp_path: Path, test_schema: str) -> None:
    folder = tmp_path / "trip_2025"
    for idx in range(11):
        p = folder / f"img_{idx}.png"
        _make_png(p, (220, 40, 40))
        ts = 1_750_000_000 + idx * 120
        os.utime(p, (ts, ts))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )
    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(folder)})
        for _ in range(50):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        res = client.get("/api/memories")
        assert res.status_code == 200
        data = res.json()
        assert len(data["memories"]) >= 1
        assert any(m["kind"] == "year" for m in data["memories"])
