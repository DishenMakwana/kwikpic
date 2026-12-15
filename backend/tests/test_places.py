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


def test_places_points_and_bounds_api(tmp_path: Path, test_schema: str) -> None:
    folder = tmp_path / "trips"
    p_mumbai = folder / "mumbai.png"
    p_goa = folder / "goa.png"
    p_none = folder / "nogps.png"
    _make_png(p_mumbai, (220, 40, 40))
    _make_png(p_goa, (40, 220, 40))
    _make_png(p_none, (40, 40, 220))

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

        clean_url, _ = _sanitize_conninfo(settings.database_url)
        with psycopg.connect(clean_url, autocommit=True) as conn:
            conn.execute(
                f'UPDATE "{test_schema}".photos SET gps_latitude = 19.11, gps_longitude = 72.82 WHERE filename = %s',
                ("mumbai.png",),
            )
            conn.execute(
                f'UPDATE "{test_schema}".photos SET gps_latitude = 15.55, gps_longitude = 73.76 WHERE filename = %s',
                ("goa.png",),
            )

        pts = client.get("/api/places/points")
        assert pts.status_code == 200
        assert pts.json()["total_points"] == 2

        mumbai_box = client.get(
            "/api/places/photos",
            params={
                "min_lat": 18.5,
                "max_lat": 19.5,
                "min_lng": 72.0,
                "max_lng": 73.5,
            },
        )
        assert mumbai_box.status_code == 200
        data = mumbai_box.json()
        assert data["total"] == 1
        assert data["photos"][0]["filename"] == "mumbai.png"
