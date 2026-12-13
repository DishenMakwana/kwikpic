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
from app.services.clip_engine import ClipEngine
from app.services.culling import find_culling_groups, score_photo_quality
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
        return [DetectedFace(bbox=[10.0, 10.0, 90.0, 90.0], det_score=0.98, embedding=vec)]


class MockClipEngine(ClipEngine):
    def __init__(self, models_dir: Path) -> None:
        super().__init__(model_id="mock/clip", models_dir=models_dir)
        self._provider = "CPUExecutionProvider"

    @property
    def is_loaded(self) -> bool:
        return True

    def ensure_loaded(self) -> None:
        return None

    def encode_image(self, image: Image.Image) -> np.ndarray:
        arr = np.asarray(image.convert("RGB"), dtype=np.float32)
        mean_rgb = arr.mean(axis=(0, 1))
        vec = np.zeros(512, dtype=np.float32)
        if mean_rgb[0] > 180 and mean_rgb[2] < 80:
            vec[0] = 1.0
        else:
            vec[1] = 1.0
        return vec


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


def test_score_and_find_culling_groups() -> None:
    fav = {
        "photo_id": 1,
        "folder_id": 10,
        "taken_ts": 1000.0,
        "width": 1920,
        "height": 1080,
        "file_size": 2_000_000,
        "is_favorite": True,
        "face_count": 1,
        "max_blur_score": 5.0,
        "min_yaw_ratio": 0.2,
        "max_eye_span_ratio": 0.3,
        "avg_det_score": 0.8,
    }
    sharp = {**fav, "photo_id": 2, "taken_ts": 1002.0, "is_favorite": False, "max_blur_score": 30.0}
    blurry = {**fav, "photo_id": 3, "taken_ts": 1003.0, "is_favorite": False, "max_blur_score": 1.0, "min_yaw_ratio": 0.8}
    unrelated = {**fav, "photo_id": 4, "taken_ts": 1100.0, "is_favorite": False}

    assert score_photo_quality(fav) > score_photo_quality(sharp) > score_photo_quality(blurry)

    v1 = np.zeros(512, dtype=np.float32)
    v1[0] = 1.0
    v2 = np.zeros(512, dtype=np.float32)
    v2[1] = 1.0
    ids = np.array([1, 2, 3, 4], dtype=np.int64)
    mat = np.vstack([v1, v1, v1, v2])

    groups = find_culling_groups(
        candidates=[fav, sharp, blurry, unrelated],
        clip_photo_ids=ids,
        clip_matrix=mat,
        mode="bursts",
        min_similarity=0.90,
        max_gap_seconds=5,
    )
    assert len(groups) == 1
    assert groups[0]["best_photo_id"] == 1
    assert groups[0]["reclaimable_bytes"] == 4_000_000


def test_culling_groups_api_endpoint(tmp_path: Path, test_schema: str) -> None:
    folder_a = tmp_path / "wedding_burst"
    p1 = folder_a / "burst_1.png"
    p2 = folder_a / "burst_2.png"
    p3 = folder_a / "later.png"
    _make_png(p1, (220, 40, 40))
    _make_png(p2, (220, 40, 40))
    _make_png(p3, (40, 40, 220))
    os.utime(p1, (1_700_000_000, 1_700_000_000))
    os.utime(p2, (1_700_000_002, 1_700_000_002))
    os.utime(p3, (1_700_000_200, 1_700_000_200))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
        clip_engine=MockClipEngine(tmp_path / "models"),
    )
    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(folder_a)})
        for _ in range(50):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        res = client.get("/api/culling/groups", params={"mode": "all"})
        assert res.status_code == 200
        data = res.json()
        assert data["total_groups"] == 1
        assert data["total_redundant_photos"] == 1
        assert len(data["groups"][0]["photos"]) == 2
        assert data["groups"][0]["photos"][0]["is_best"] is True
        assert data["groups"][0]["photos"][1]["recommended_delete"] is True
