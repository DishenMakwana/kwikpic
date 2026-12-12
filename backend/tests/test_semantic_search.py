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
        return [DetectedFace(bbox=[10.0, 10.0, 90.0, 90.0], det_score=0.99, embedding=vec)]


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
            vec[0] = 1.0  # red / haldi
        elif mean_rgb[2] > 180 and mean_rgb[0] < 80:
            vec[1] = 1.0  # blue / ocean
        else:
            vec[2] = 1.0  # other
        return vec

    def encode_text(self, query: str) -> np.ndarray:
        q = query.lower()
        vec = np.zeros(512, dtype=np.float32)
        if "red" in q or "haldi" in q:
            vec[0] = 1.0
        elif "blue" in q or "ocean" in q:
            vec[1] = 1.0
        else:
            vec[2] = 1.0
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


def test_semantic_search_and_filters(tmp_path: Path, test_schema: str) -> None:
    folder_a = tmp_path / "wedding"
    folder_b = tmp_path / "beach"
    _make_png(folder_a / "haldi.png", (220, 40, 40))
    _make_png(folder_b / "ocean.png", (40, 40, 220))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
        clip_engine=MockClipEngine(tmp_path / "models"),
    )
    with TestClient(app) as client:
        # Empty index returns 0 results cleanly
        empty_res = client.get("/api/search/semantic", params={"q": "haldi"})
        assert empty_res.status_code == 200
        assert empty_res.json()["total"] == 0
        assert empty_res.json()["embedded_photos"] == 0

        # Index both folders
        res_a = client.post("/api/index", json={"folder_path": str(folder_a)})
        assert res_a.status_code == 200
        # Wait briefly for background indexing to finish
        for _ in range(50):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            import time
            time.sleep(0.05)

        res_b = client.post("/api/index", json={"folder_path": str(folder_b)})
        assert res_b.status_code == 200
        for _ in range(50):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            import time
            time.sleep(0.05)

        status_res = client.get("/api/search/semantic/status")
        assert status_res.status_code == 200
        status_json = status_res.json()
        assert status_json["total_photos"] == 2
        assert status_json["embedded_photos"] == 2
        assert status_json["pending_photos"] == 0

        # Query for haldi -> returns haldi.png with similarity 1.0
        sem_res = client.get("/api/search/semantic", params={"q": "haldi"})
        assert sem_res.status_code == 200
        payload = sem_res.json()
        assert payload["total"] == 1
        assert payload["photos"][0]["filename"] == "haldi.png"
        assert payload["photos"][0]["similarity"] == pytest.approx(1.0, abs=1e-3)

        # Storage filter excluding internal returns 0
        ext_res = client.get(
            "/api/search/semantic",
            params={"q": "haldi", "storage_type": "external"},
        )
        assert ext_res.status_code == 200
        assert ext_res.json()["total"] == 0


def test_semantic_backfill_on_already_synced_photos(
    tmp_path: Path, test_schema: str
) -> None:
    """Photos synced before CLIP was available are backfilled via /api/search/semantic/backfill."""

    class LazyMockClipEngine(MockClipEngine):
        def __init__(self, models_dir: Path) -> None:
            super().__init__(models_dir)
            self._ready = False

        @property
        def is_loaded(self) -> bool:
            return self._ready

        @property
        def is_available_locally(self) -> bool:
            return self._ready

        def ensure_loaded(self) -> None:
            self._ready = True

    folder = tmp_path / "existing_wedding"
    _make_png(folder / "sangeet.png", (220, 40, 40))
    _make_png(folder / "beach.png", (40, 40, 220))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
        clip_engine=LazyMockClipEngine(tmp_path / "models"),
    )
    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(folder)})
        for _ in range(50):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            import time
            time.sleep(0.05)

        before = client.get("/api/search/semantic/status").json()
        assert before["total_photos"] == 2
        assert before["embedded_photos"] == 0
        assert before["pending_photos"] == 2

        client.post("/api/search/semantic/backfill")
        for _ in range(60):
            st = client.get("/api/search/semantic/status").json()
            if st["backfill"]["status"] == "completed":
                break
            import time
            time.sleep(0.05)

        after = client.get("/api/search/semantic/status").json()
        assert after["embedded_photos"] == 2
        assert after["pending_photos"] == 0

        res = client.get("/api/search/semantic", params={"q": "haldi"}).json()
        assert res["total"] == 1
        assert res["photos"][0]["filename"] == "sangeet.png"


def test_query_parser_and_hybrid_search(tmp_path: Path, test_schema: str) -> None:
    from datetime import datetime, timezone
    from app.services.query_parser import parse_search_query

    people = [
        {"id": 1, "name": "Dishen"},
        {"id": 2, "name": "Nenu"},
        {"id": 3, "name": "Dishu & Nenu"},
    ]
    parsed = parse_search_query(
        "Dishen in black car Dec 2024",
        people,
        now=datetime(2026, 12, 9, tzinfo=timezone.utc),
    )
    assert parsed.person_ids == [1]
    assert parsed.date_label == "Dec 2024"
    assert parsed.visual_query == "black car"
    assert parsed.color_pairs == [("black", "car")]
    assert parsed.mode == "hybrid"

    meta_only = parse_search_query("Dishen", people)
    assert meta_only.person_ids == [1]
    assert meta_only.visual_query == ""
    assert meta_only.mode == "metadata"

    folder = tmp_path / "hybrid_wedding"
    img_a = folder / "a.png"
    img_b = folder / "b.png"
    _make_png(img_a, (220, 40, 40))
    _make_png(img_b, (40, 40, 220))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
        clip_engine=MockClipEngine(tmp_path / "models"),
    )
    with TestClient(app) as client:
        # < 3 chars rejected
        short_res = client.get("/api/search/semantic", params={"q": "ca"})
        assert short_res.status_code == 422

        client.post("/api/index", json={"folder_path": str(folder)})
        for _ in range(50):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            import time
            time.sleep(0.05)

        with img_a.open("rb") as fh:
            client.post(
                "/api/people",
                files={"file": ("ref.png", fh, "image/png")},
                data={"name": "Dishen", "face_index": "0", "threshold": "0.55"},
            )

        # Pure person metadata query returns Dishen's photos without CLIP
        person_res = client.get("/api/search/semantic", params={"q": "Dishen"})
        assert person_res.status_code == 200
        pj = person_res.json()
        assert pj["applied_filters"]["mode"] == "metadata"
        assert pj["applied_filters"]["people"] == ["Dishen"]
        assert pj["total"] == 2

        # Hybrid person + scene query
        hybrid_res = client.get("/api/search/semantic", params={"q": "Dishen haldi"})
        assert hybrid_res.status_code == 200
        hj = hybrid_res.json()
        assert hj["applied_filters"]["mode"] == "hybrid"
        assert hj["applied_filters"]["people"] == ["Dishen"]
        assert hj["applied_filters"]["visual_query"] == "haldi"
        assert hj["total"] == 1
        assert hj["photos"][0]["filename"] == "a.png"
