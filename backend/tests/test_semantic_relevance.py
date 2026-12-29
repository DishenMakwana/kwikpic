import uuid
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import psycopg
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.config import settings
from app.db import Database, _sanitize_conninfo
from app.main import create_app
from app.services.clip_engine import ClipEngine
from app.services.face_engine import DetectedFace, FaceEngine
from app.services.query_parser import parse_search_query
from app.services.semantic_ranker import (
    compute_adaptive_cutoff,
    compute_centered_scores,
    encode_prompt_ensemble,
    fuse_hybrid_scores,
)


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


class MockClipEngine(ClipEngine):
    def __init__(self, models_dir: Path) -> None:
        super().__init__(model_id="mock/clip", models_dir=models_dir)
        self._provider = "CPUExecutionProvider"

    @property
    def is_loaded(self) -> bool:
        return True

    def ensure_loaded(self) -> None:
        return None

    def encode_text(self, query: str) -> np.ndarray:
        q = query.lower()
        vec = np.zeros(512, dtype=np.float32)
        if "sunset" in q:
            vec[0] = 1.0
        elif "inv" in q or "invoice" in q or "img" in q:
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


def test_mean_centering_demotes_hub_vector() -> None:
    # Construct 10 photos where most sit along axis 0 (the "hub" direction)
    # and one specific photo sits closer to query axis 1.
    target = np.zeros(4, dtype=np.float32)
    target[1] = 1.0
    hub = np.array([0.85, 0.52, 0.0, 0.0], dtype=np.float32)
    hub /= np.linalg.norm(hub)

    rows = [hub] * 8 + [target, np.array([1.0, 0.0, 0.0, 0.0], dtype=np.float32)]
    mat = np.vstack(rows).astype(np.float32)
    mean_vec = mat.mean(axis=0)
    mean_vec /= np.linalg.norm(mean_vec)

    query = np.array([0.0, 1.0, 0.0, 0.0], dtype=np.float32)
    raw = compute_centered_scores(mat, query, mean_vec, alpha=0.0)
    centered = compute_centered_scores(mat, query, mean_vec, alpha=0.4)

    # Hub similarity drops after centering while target stays strong
    assert float(centered[0]) < float(raw[0])
    assert float(centered[8]) > float(centered[0])


def test_encode_prompt_ensemble_normalizes(tmp_path: Path) -> None:
    clip = MockClipEngine(tmp_path / "models")
    vec = encode_prompt_ensemble(clip, "sunset")
    assert vec.shape == (512,)
    assert abs(float(np.linalg.norm(vec)) - 1.0) < 1e-5


def test_adaptive_cutoff_handles_flat_noise_and_peaks() -> None:
    flat_scores = np.full(50, 0.20, dtype=np.float32)
    mask = np.ones(50, dtype=bool)
    assert compute_adaptive_cutoff(flat_scores, mask, base_floor=0.18) >= 0.199

    peaked = np.full(50, 0.15, dtype=np.float32)
    peaked[0] = 0.42
    peaked[1] = 0.40
    cutoff = compute_adaptive_cutoff(peaked, mask, base_floor=0.18)
    assert 0.18 <= cutoff <= 0.40


def test_query_parser_folders_favorites_month_time_and_utility() -> None:
    people = [{"id": 1, "name": "Dishu"}]
    folders = [{"id": 10, "name": "Goa Trip"}, {"id": 11, "name": "Wedding"}]
    parsed = parse_search_query(
        "favorite Dishu in Goa Trip December night",
        known_people=people,
        known_folders=folders,
    )
    assert parsed.person_ids == [1]
    assert parsed.folder_ids == [10]
    assert parsed.favorites_only is True
    assert parsed.month_only == 12
    assert parsed.hour_range == (20, 5)
    assert parsed.wants_utility is False

    util_parsed = parse_search_query("screenshot invoice", known_people=[])
    assert util_parsed.wants_utility is True


def test_clutter_reranking_and_favorite_boost() -> None:
    semantic_ranked = [(1, 0.30), (2, 0.30), (3, 0.30)]
    meta = {
        1: {"is_favorite": False, "utility_category": "screenshot", "overall_blur_score": 120.0},
        2: {"is_favorite": False, "utility_category": None, "overall_blur_score": 40.0},
        3: {"is_favorite": True, "utility_category": None, "overall_blur_score": 150.0},
    }
    fused = fuse_hybrid_scores(semantic_ranked, [], meta, wants_utility=False)
    ids = [pid for pid, _, _ in fused]
    assert ids[0] == 3  # favorite & sharp
    assert ids[-1] == 1  # screenshot demoted

    # When user explicitly asks for screenshots, no clutter demotion applies
    fused_util = fuse_hybrid_scores(semantic_ranked, [], meta, wants_utility=True)
    assert fused_util[0][0] == 3
    assert fused_util[1][1] >= fused_util[2][1]


def test_hybrid_ocr_filename_and_float16_cache_and_locked_exclusion(
    tmp_path: Path, test_schema: str
) -> None:
    folder = tmp_path / "GoaPhotos"
    p_ocr = folder / "receipt.png"
    p_fname = folder / "IMG_4821.png"
    p_locked = folder / "locked_receipt.png"
    _make_png(p_ocr, (200, 200, 200))
    _make_png(p_fname, (180, 180, 180))
    _make_png(p_locked, (190, 190, 190))

    db = Database(settings.database_url, schema=test_schema)
    folder_id = db.get_or_create_synced_folder(str(folder))
    base_ts = datetime(2025, 12, 1, 21, 0, 0, tzinfo=timezone.utc).timestamp()

    def insert_photo(path: Path, mtime: float, locked: bool = False) -> int:
        with db._connect() as conn:
            row = conn.execute(
                """
                INSERT INTO photos (folder_id, path, filename, width, height, mtime, taken_at, is_locked)
                VALUES (%s, %s, %s, 120, 120, %s, %s, %s)
                RETURNING id
                """,
                (
                    folder_id,
                    str(path),
                    path.name,
                    mtime,
                    datetime.fromtimestamp(mtime, tz=timezone.utc),
                    locked,
                ),
            ).fetchone()
        return int(row["id"])

    id_ocr = insert_photo(p_ocr, base_ts)
    id_fname = insert_photo(p_fname, base_ts + 10)
    id_locked = insert_photo(p_locked, base_ts + 20, locked=True)

    # Give all photos unrelated CLIP vectors (axis 2) so only OCR/filename finds them
    v_other = np.zeros(512, dtype=np.float32)
    v_other[2] = 1.0
    db.upsert_photo_embedding(id_ocr, v_other, "mock/clip")
    db.upsert_photo_embedding(id_fname, v_other, "mock/clip")
    db.upsert_photo_embedding(id_locked, v_other, "mock/clip")

    with db._connect() as conn:
        conn.execute(
            """
            INSERT INTO photo_ocr (photo_id, extracted_text, confidence, updated_at)
            VALUES (%s, %s, %s, NOW()), (%s, %s, %s, NOW())
            """,
            (
                id_ocr,
                "Store Tax Invoice INV-94821 Total 450",
                0.95,
                id_locked,
                "Secret Invoice INV-94821",
                0.95,
            ),
        )

    # Verify float16 embedding cache
    _, mat_fp16, mean_fp32 = db.load_all_photo_embeddings_with_mean()
    assert mat_fp16.dtype == np.float16
    assert mean_fp32.dtype == np.float32
    db.close()

    app = create_app(
        database_url=settings.database_url,
        db_schema=test_schema,
        engine=MockFaceEngine(),
        clip_engine=MockClipEngine(tmp_path / "models"),
    )
    with TestClient(app) as client:
        r_ocr = client.get("/api/search/semantic?q=INV-94821")
        assert r_ocr.status_code == 200
        photos_ocr = r_ocr.json()["photos"]
        assert [p["photo_id"] for p in photos_ocr] == [id_ocr]
        assert photos_ocr[0]["match_source"] == "ocr"
        assert id_locked not in [p["photo_id"] for p in photos_ocr]

        r_fn = client.get("/api/search/semantic?q=IMG_4821")
        assert r_fn.status_code == 200
        photos_fn = r_fn.json()["photos"]
        assert [p["photo_id"] for p in photos_fn] == [id_fname]
        assert photos_fn[0]["match_source"] == "filename"
