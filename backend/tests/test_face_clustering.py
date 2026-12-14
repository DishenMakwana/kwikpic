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
from app.services.face_clustering import cluster_unknown_faces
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
        mean_bgr = image_bgr.mean(axis=(0, 1))
        vec = np.zeros(512, dtype=np.float32)
        if mean_bgr[2] > 180 and mean_bgr[0] < 80:
            vec[0] = 1.0
        elif mean_bgr[0] > 180 and mean_bgr[2] < 80:
            vec[1] = 1.0
        else:
            vec[2] = 1.0
        return [
            DetectedFace(
                bbox=[10.0, 10.0, 110.0, 110.0],
                det_score=0.95,
                embedding=vec,
                kps=[[35.0, 45.0], [75.0, 45.0], [55.0, 65.0], [40.0, 85.0], [70.0, 85.0]],
            )
        ]


@pytest.fixture
def test_schema() -> str:
    schema = f"kwikpic_test_{uuid.uuid4().hex[:8]}"
    yield schema
    clean_url, _ = _sanitize_conninfo(settings.database_url)
    with psycopg.connect(clean_url, autocommit=True) as conn:
        conn.execute(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE')


def _make_png(path: Path, color: tuple[int, int, int]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGB", (140, 140), color=color)
    # Add crisp inner edges so Laplacian blur_score exceeds face_strip_min_blur_score
    for x in range(35, 105):
        for y in range(35, 105):
            if (x + y) % 4 == 0:
                img.putpixel((x, y), (255, 255, 255))
    img.save(path, format="PNG")


def test_cluster_unknown_faces_excludes_saved_and_picks_sharpest() -> None:
    v_saved = np.zeros(512, dtype=np.float32)
    v_saved[0] = 1.0
    v_guest = np.zeros(512, dtype=np.float32)
    v_guest[1] = 1.0

    records = [
        {"face_id": 1, "photo_id": 10, "det_score": 0.9, "blur_score": 12.0, "yaw_ratio": 0.1},
        {"face_id": 2, "photo_id": 11, "det_score": 0.9, "blur_score": 15.0, "yaw_ratio": 0.1},
        {"face_id": 3, "photo_id": 12, "det_score": 0.9, "blur_score": 5.0, "yaw_ratio": 0.3},
        {"face_id": 4, "photo_id": 13, "det_score": 0.95, "blur_score": 32.0, "yaw_ratio": 0.05},
        {"face_id": 5, "photo_id": 14, "det_score": 0.9, "blur_score": 10.0, "yaw_ratio": 0.2},
    ]
    embs = np.vstack([v_saved, v_saved, v_guest, v_guest, v_guest])
    saved = np.vstack([v_saved])

    clusters = cluster_unknown_faces(
        records=records,
        embeddings=embs,
        saved_people_embeddings=saved,
        min_photos=3,
    )
    assert len(clusters) == 1
    assert clusters[0]["photo_count"] == 3
    assert clusters[0]["rep_face_id"] == 4


def test_people_clusters_and_dismiss_api(tmp_path: Path, test_schema: str) -> None:
    folder = tmp_path / "guests"
    for idx in range(3):
        _make_png(folder / f"guest_{idx}.png", (220, 40, 40))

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

        res = client.get("/api/people/clusters", params={"min_photos": 3})
        assert res.status_code == 200
        data = res.json()
        assert data["total_clusters"] == 1
        cluster = data["clusters"][0]
        assert cluster["photo_count"] == 3

        dis = client.post(
            "/api/people/clusters/dismiss",
            json={"face_ids": cluster["face_ids"]},
        )
        assert dis.status_code == 200
        assert dis.json()["dismissed_count"] == 3

        after = client.get("/api/people/clusters", params={"min_photos": 3}).json()
        assert after["total_clusters"] == 0
