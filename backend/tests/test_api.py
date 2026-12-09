import io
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


class MockFaceEngine(FaceEngine):
    """Deterministic face engine keyed by dominant image RGB color for fast offline tests."""

    def __init__(self) -> None:
        self.model_name = "mock-buffalo_l"
        self.det_size = (640, 640)
        self.providers = ["CPUExecutionProvider"]
        self._app = object()

    def load(self) -> None:
        return None

    def extract_faces(self, image_bgr: np.ndarray) -> list[DetectedFace]:
        mean_bgr = image_bgr.mean(axis=(0, 1))
        vec = np.zeros(512, dtype=np.float32)
        if mean_bgr[2] > 180 and mean_bgr[0] < 80:  # Red-ish -> Person A
            vec[0] = 1.0
        elif mean_bgr[0] > 180 and mean_bgr[2] < 80:  # Blue-ish -> Person B
            vec[1] = 1.0
        else:
            vec[2] = 1.0
        return [DetectedFace(bbox=[10.0, 10.0, 90.0, 90.0], det_score=0.99, embedding=vec)]


@pytest.fixture
def test_schema() -> str:
    schema = f"kwikpic_test_{uuid.uuid4().hex[:8]}"
    yield schema
    clean_url, _ = _sanitize_conninfo(settings.database_url)
    with psycopg.connect(clean_url, autocommit=True) as conn:
        conn.execute(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE')


def _make_png(path: Path, color: tuple[int, int, int]) -> None:
    img = Image.new("RGB", (120, 120), color=color)
    img.save(path, format="PNG")


def _png_bytes(color: tuple[int, int, int]) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (120, 120), color=color).save(buf, format="PNG")
    return buf.getvalue()


def test_health_and_stats(tmp_path: Path, test_schema: str) -> None:
    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )
    with TestClient(app) as client:
        res = client.get("/api/health")
        assert res.status_code == 200
        assert res.json()["status"] == "ok"

        stats = client.get("/api/stats")
        assert stats.status_code == 200
        assert stats.json()["photo_count"] == 0


def test_index_invalid_folder(tmp_path: Path, test_schema: str) -> None:
    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )
    with TestClient(app) as client:
        res = client.post("/api/index", json={"folder_path": str(tmp_path / "does-not-exist")})
        assert res.status_code == 400


def test_index_and_search_flow(tmp_path: Path, test_schema: str) -> None:
    photos_dir = tmp_path / "photos"
    photos_dir.mkdir()
    older_path = photos_dir / "alice_1.png"
    newer_path = photos_dir / "alice_2.png"
    _make_png(older_path, (230, 20, 20))
    _make_png(newer_path, (220, 30, 30))
    _make_png(photos_dir / "bob.png", (20, 20, 230))
    os.utime(older_path, (1_700_000_000, 1_700_000_000))
    os.utime(newer_path, (1_750_000_000, 1_750_000_000))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )
    with TestClient(app) as client:
        res = client.post("/api/index", json={"folder_path": str(photos_dir)})
        assert res.status_code == 200

        stats = {}
        for _ in range(100):
            stats = client.get("/api/stats").json()
            if stats["scan"]["status"] in ("completed", "error"):
                break
            time.sleep(0.05)

        assert stats["scan"]["status"] == "completed", stats
        assert stats["photo_count"] == 3
        assert stats["face_count"] == 3
        assert len(stats["synced_folders"]) == 1
        assert stats["synced_folders"][0]["folder_path"] == str(photos_dir.resolve())
        assert stats["synced_folders"][0]["photo_count"] == 3
        assert stats["synced_folders"][0]["face_count"] == 3

        search_res = client.post(
            "/api/search",
            files={"file": ("ref.png", _png_bytes((240, 10, 10)), "image/png")},
            data={"threshold": "0.5", "face_index": "0"},
        )
        assert search_res.status_code == 200
        body = search_res.json()
        assert isinstance(body["search_ms"], (int, float))
        assert body["search_ms"] >= 0
        filenames = [m["filename"] for m in body["matches"]]
        assert filenames == ["alice_2.png", "alice_1.png"]
        assert "bob.png" not in filenames
        assert body["matches"][0]["format"] == "PNG"
        assert body["matches"][0]["file_size"] > 0
        assert isinstance(body["matches"][0]["taken_at"], str)
        assert body["matches"][0]["taken_at"] > body["matches"][1]["taken_at"]

        # Verify force re-sync re-indexes unchanged files
        force_res = client.post(
            "/api/index",
            json={"folder_path": str(photos_dir), "force": True},
        )
        assert force_res.status_code == 200
        for _ in range(100):
            stats = client.get("/api/stats").json()
            if stats["scan"]["status"] in ("completed", "error"):
                break
            time.sleep(0.05)
        assert stats["scan"]["indexed_new"] == 3

        pid = body["matches"][0]["photo_id"]
        assert client.get(f"/api/thumbnails/{pid}").status_code == 200
        assert client.get(f"/api/images/{pid}").status_code == 200
        assert client.post("/api/photos/999999/reveal").status_code == 404


def test_reveal_in_finder(tmp_path: Path, test_schema: str, monkeypatch) -> None:
    photos_dir = tmp_path / "photos"
    photos_dir.mkdir()
    photo_path = photos_dir / "alice.png"
    _make_png(photo_path, (230, 20, 20))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )

    called: list[list[str]] = []

    def fake_run(cmd, check=False):
        called.append(cmd)
        return None

    monkeypatch.setattr("app.main.subprocess.run", fake_run)
    monkeypatch.setattr("app.main.sys.platform", "darwin")

    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(photos_dir)})
        for _ in range(100):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        search_res = client.post(
            "/api/search",
            files={"file": ("ref.png", _png_bytes((240, 10, 10)), "image/png")},
            data={"threshold": "0.5", "face_index": "0"},
        )
        pid = search_res.json()["matches"][0]["photo_id"]
        reveal_res = client.post(f"/api/photos/{pid}/reveal")
        assert reveal_res.status_code == 200
        assert called == [["open", "-R", str(photo_path)]]


class MultiFaceMockEngine(FaceEngine):
    """Detects a red face on the left half and/or a blue face on the right half."""

    def __init__(self) -> None:
        self.model_name = "mock-multi"
        self.det_size = (640, 640)
        self.providers = ["CPUExecutionProvider"]
        self._app = object()

    def load(self) -> None:
        return None

    def extract_faces(self, image_bgr: np.ndarray) -> list[DetectedFace]:
        h, w, _ = image_bgr.shape
        faces: list[DetectedFace] = []
        left_mean = image_bgr[:, : w // 2].mean(axis=(0, 1))
        right_mean = image_bgr[:, w // 2 :].mean(axis=(0, 1))
        if left_mean[2] > 180 and left_mean[0] < 80:
            v = np.zeros(512, dtype=np.float32)
            v[0] = 1.0
            faces.append(DetectedFace(bbox=[5.0, 5.0, 50.0, 50.0], det_score=0.99, embedding=v))
        if right_mean[0] > 180 and right_mean[2] < 80:
            v = np.zeros(512, dtype=np.float32)
            v[1] = 1.0
            faces.append(DetectedFace(bbox=[65.0, 5.0, 110.0, 50.0], det_score=0.98, embedding=v))
        return faces


def _split_png(left_rgb: tuple[int, int, int], right_rgb: tuple[int, int, int]) -> bytes:
    img = Image.new("RGB", (120, 120))
    for x in range(120):
        color = left_rgb if x < 60 else right_rgb
        for y in range(120):
            img.putpixel((x, y), color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_search_multiple_faces_intersection(tmp_path: Path, test_schema: str) -> None:
    photos_dir = tmp_path / "photos"
    photos_dir.mkdir()
    (photos_dir / "alice_only.png").write_bytes(_split_png((230, 20, 20), (20, 230, 20)))
    (photos_dir / "bob_only.png").write_bytes(_split_png((20, 230, 20), (20, 20, 230)))
    (photos_dir / "both.png").write_bytes(_split_png((230, 20, 20), (20, 20, 230)))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MultiFaceMockEngine(),
    )
    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(photos_dir)})
        for _ in range(100):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        res = client.post(
            "/api/search",
            files={"file": ("ref.png", _split_png((230, 20, 20), (20, 20, 230)), "image/png")},
            data={"threshold": "0.5", "face_indices": "0,1"},
        )
        assert res.status_code == 200
        body = res.json()
        assert [m["filename"] for m in body["matches"]] == ["both.png"]
        assert len(body["matches"][0]["bboxes"]) == 2
        ref_indices = {mf["ref_index"] for mf in body["matches"][0]["matched_faces"]}
        assert ref_indices == {0, 1}


class CollageMockEngine(FaceEngine):
    """Simulates a collage where Person A (red) and Person B (blue) each appear twice."""

    def __init__(self) -> None:
        self.model_name = "mock-collage"
        self.det_size = (1024, 1024)
        self.providers = ["CPUExecutionProvider"]
        self._app = object()

    def load(self) -> None:
        return None

    def extract_faces(self, image_bgr: np.ndarray) -> list[DetectedFace]:
        # Reference image is 120x120; collage image is 240x240
        h, w, _ = image_bgr.shape
        red = np.zeros(512, dtype=np.float32)
        red[0] = 1.0
        blue = np.zeros(512, dtype=np.float32)
        blue[1] = 1.0
        if w == 120:
            return [
                DetectedFace(bbox=[5.0, 5.0, 50.0, 50.0], det_score=0.99, embedding=red),
                DetectedFace(bbox=[65.0, 5.0, 110.0, 50.0], det_score=0.98, embedding=blue),
            ]
        return [
            DetectedFace(bbox=[10.0, 10.0, 50.0, 50.0], det_score=0.99, embedding=red),
            DetectedFace(bbox=[130.0, 10.0, 170.0, 50.0], det_score=0.98, embedding=blue),
            DetectedFace(bbox=[10.0, 130.0, 50.0, 170.0], det_score=0.97, embedding=red),
            DetectedFace(bbox=[130.0, 130.0, 170.0, 170.0], det_score=0.96, embedding=blue),
        ]


def test_search_multiple_occurrences_same_person(tmp_path: Path, test_schema: str) -> None:
    photos_dir = tmp_path / "photos"
    photos_dir.mkdir()
    Image.new("RGB", (240, 240), color=(100, 100, 100)).save(photos_dir / "collage.png")

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=CollageMockEngine(),
    )
    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(photos_dir)})
        for _ in range(100):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        # Single-face search should highlight both occurrences of Person A
        single_res = client.post(
            "/api/search",
            files={"file": ("ref.png", _png_bytes((200, 200, 200)), "image/png")},
            data={"threshold": "0.5", "face_indices": "0"},
        )
        assert single_res.status_code == 200
        assert len(single_res.json()["matches"][0]["matched_faces"]) == 2

        # Both-faces search should highlight all 4 occurrences (2x ref 0, 2x ref 1)
        both_res = client.post(
            "/api/search",
            files={"file": ("ref.png", _png_bytes((200, 200, 200)), "image/png")},
            data={"threshold": "0.5", "face_indices": "0,1"},
        )
        assert both_res.status_code == 200
        matched = both_res.json()["matches"][0]["matched_faces"]
        assert len(matched) == 4
        assert sum(1 for m in matched if m["ref_index"] == 0) == 2
        assert sum(1 for m in matched if m["ref_index"] == 1) == 2


class SlowMockFaceEngine(MockFaceEngine):
    def extract_faces(self, image_bgr: np.ndarray) -> list[DetectedFace]:
        time.sleep(0.15)
        return super().extract_faces(image_bgr)


def test_cancel_scan(tmp_path: Path, test_schema: str) -> None:
    photos_dir = tmp_path / "photos"
    photos_dir.mkdir()
    for i in range(6):
        _make_png(photos_dir / f"img_{i}.png", (230, 20, 20))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=SlowMockFaceEngine(),
    )
    with TestClient(app) as client:
        start_res = client.post("/api/index", json={"folder_path": str(photos_dir)})
        assert start_res.status_code == 200

        time.sleep(0.1)
        cancel_res = client.post("/api/index/cancel")
        assert cancel_res.status_code == 200

        stats = {}
        for _ in range(100):
            stats = client.get("/api/stats").json()
            if stats["scan"]["status"] in ("cancelled", "completed", "error"):
                break
            time.sleep(0.05)

        assert stats["scan"]["status"] == "cancelled"
        assert stats["scan"]["processed"] < 6


def test_parallel_batch_indexing(tmp_path: Path, test_schema: str) -> None:
    photos_dir = tmp_path / "photos"
    photos_dir.mkdir()
    for i in range(7):
        _make_png(photos_dir / f"batch_{i}.png", (230, 20, 20))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )
    with TestClient(app) as client:
        res = client.post(
            "/api/index",
            json={"folder_path": str(photos_dir), "concurrency": 3},
        )
        assert res.status_code == 200

        stats = {}
        for _ in range(100):
            stats = client.get("/api/stats").json()
            if stats["scan"]["status"] in ("completed", "error"):
                break
            time.sleep(0.05)

        assert stats["scan"]["status"] == "completed"
        assert stats["photo_count"] == 7
        assert stats["face_count"] == 7


def test_rename_and_delete_synced_folder(tmp_path: Path, test_schema: str) -> None:
    photos_dir = tmp_path / "photos"
    photos_dir.mkdir()
    photo_file = photos_dir / "keep_on_disk.png"
    _make_png(photo_file, (230, 20, 20))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )
    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(photos_dir)})
        for _ in range(100):
            stats = client.get("/api/stats").json()
            if stats["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        folder_id = stats["synced_folders"][0]["id"]

        rename_res = client.patch(
            f"/api/folders/{folder_id}",
            json={"display_name": "Wedding Album"},
        )
        assert rename_res.status_code == 200
        assert rename_res.json()["display_name"] == "Wedding Album"

        del_res = client.delete(f"/api/folders/{folder_id}")
        assert del_res.status_code == 200
        assert del_res.json()["deleted_photos"] == 1

        after_stats = client.get("/api/stats").json()
        assert after_stats["photo_count"] == 0
        assert after_stats["face_count"] == 0
        assert after_stats["synced_folders"] == []
        # Original file on disk must remain untouched
        assert photo_file.exists()


def test_exif_metadata_extraction_and_null_fallback(tmp_path: Path, test_schema: str) -> None:
    from PIL.TiffImagePlugin import IFDRational

    photos_dir = tmp_path / "photos"
    photos_dir.mkdir()

    # Photo 1: JPEG with synthesized EXIF + GPS IFD
    jpg_path = photos_dir / "with_exif.jpg"
    img = Image.new("RGB", (120, 120), color=(230, 20, 20))
    exif = Image.Exif()
    exif[271] = "Canon"
    exif[272] = "Canon EOS R3"
    exif[305] = "Adobe Lightroom"
    exif_ifd = exif.get_ifd(0x8769)
    exif_ifd[33437] = IFDRational(20, 10)  # f/2.0
    exif_ifd[33434] = IFDRational(1, 250)  # 1/250
    exif_ifd[34855] = 800
    exif_ifd[37386] = IFDRational(50, 1)   # 50mm
    exif_ifd[42036] = "RF 50mm F1.2 L USM"
    gps_ifd = exif.get_ifd(0x8825)
    gps_ifd[1] = "N"
    gps_ifd[2] = (IFDRational(23, 1), IFDRational(1, 1), IFDRational(20, 1))
    gps_ifd[3] = "E"
    gps_ifd[4] = (IFDRational(72, 1), IFDRational(34, 1), IFDRational(18, 1))
    img.save(jpg_path, format="JPEG", exif=exif.tobytes())

    # Photo 2: Plain PNG without EXIF -> optional columns must be None (NULL)
    png_path = photos_dir / "no_exif.png"
    _make_png(png_path, (230, 20, 20))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )
    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(photos_dir)})
        for _ in range(100):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        res = client.post(
            "/api/search",
            files={"file": ("ref.png", _png_bytes((240, 10, 10)), "image/png")},
            data={"threshold": "0.5"},
        )
        assert res.status_code == 200
        by_name = {m["filename"]: m for m in res.json()["matches"]}

        exif_m = by_name["with_exif.jpg"]
        assert exif_m["camera_make"] == "Canon"
        assert exif_m["camera_model"] == "Canon EOS R3"
        assert exif_m["lens_model"] == "RF 50mm F1.2 L USM"
        assert exif_m["f_number"] == 2.0
        assert exif_m["exposure_time"] == "1/250"
        assert exif_m["iso"] == 800
        assert exif_m["focal_length"] == 50.0
        assert exif_m["software"] == "Adobe Lightroom"
        assert exif_m["gps_latitude"] is not None and exif_m["gps_latitude"] > 23.0
        assert exif_m["gps_longitude"] is not None and exif_m["gps_longitude"] > 72.5

        plain_m = by_name["no_exif.png"]
        assert plain_m["camera_make"] is None
        assert plain_m["lens_model"] is None
        assert plain_m["f_number"] is None
        assert plain_m["gps_latitude"] is None
        assert plain_m["software"] is None


def _split_png_bytes() -> bytes:
    img = Image.new("RGB", (120, 120), color=(230, 20, 20))
    right = Image.new("RGB", (60, 120), color=(20, 20, 230))
    img.paste(right, (60, 0))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_people_precompute_and_hybrid_search(tmp_path: Path, test_schema: str) -> None:
    photos_dir1 = tmp_path / "photos1"
    photos_dir2 = tmp_path / "photos2"
    photos_dir1.mkdir()
    photos_dir2.mkdir()

    # Photo 1: contains both Face 0 (red left) and Face 1 (blue right) via MultiFaceMockEngine
    (photos_dir1 / "group_1.png").write_bytes(_split_png_bytes())
    # Photo 2: contains only Face 0
    _make_png(photos_dir1 / "solo_1.png", (230, 20, 20))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MultiFaceMockEngine(),
    )
    with TestClient(app) as client:
        res = client.post("/api/index", json={"folder_path": str(photos_dir1)})
        assert res.status_code == 200
        for _ in range(100):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        # Save Face 0 as "Alice"
        create_res = client.post(
            "/api/people",
            files={"file": ("ref.png", _png_bytes((230, 20, 20)), "image/png")},
            data={"name": "Alice", "face_index": "0"},
        )
        assert create_res.status_code == 200
        person = create_res.json()
        pid = person["id"]
        assert person["name"] == "Alice"
        assert person["photo_count"] == 2

        # List people
        list_res = client.get("/api/people")
        assert list_res.status_code == 200
        assert len(list_res.json()["people"]) == 1

        # Avatar
        avatar_res = client.get(f"/api/people/{pid}/avatar")
        assert avatar_res.status_code == 200
        assert avatar_res.headers["content-type"] == "image/jpeg"

        # Rename & Pin
        assert person["is_pinned"] is False
        rename_res = client.patch(f"/api/people/{pid}", json={"name": "Alice Smith"})
        assert rename_res.status_code == 200
        assert rename_res.json()["name"] == "Alice Smith"

        pin_res = client.patch(f"/api/people/{pid}", json={"is_pinned": True})
        assert pin_res.status_code == 200
        assert pin_res.json()["is_pinned"] is True

        unpin_res = client.patch(f"/api/people/{pid}", json={"is_pinned": False})
        assert unpin_res.status_code == 200
        assert unpin_res.json()["is_pinned"] is False

        # Timeline
        tl_res = client.get(f"/api/people/{pid}")
        assert tl_res.status_code == 200
        assert len(tl_res.json()["matches"]) == 2

        # Single-face search uses precomputed
        single_search = client.post(
            "/api/search",
            files={"file": ("ref.png", _png_bytes((230, 20, 20)), "image/png")},
            data={"threshold": "0.5"},
        )
        assert single_search.status_code == 200
        s_json = single_search.json()
        assert s_json["used_precomputed"] is True
        assert s_json["matched_people"] == [{"ref_index": 0, "person_id": pid, "name": "Alice Smith"}]
        assert len(s_json["matches"]) == 2

        # Hybrid multi-face search: ref face 0 is saved ("Alice Smith"), ref face 1 is unsaved
        hybrid_search = client.post(
            "/api/search",
            files={"file": ("ref_group.png", _split_png_bytes(), "image/png")},
            data={"threshold": "0.5", "face_indices": "0,1"},
        )
        assert hybrid_search.status_code == 200
        h_json = hybrid_search.json()
        assert h_json["used_precomputed"] is True
        assert h_json["matched_people"] == [{"ref_index": 0, "person_id": pid, "name": "Alice Smith"}]
        assert len(h_json["matches"]) == 1
        assert h_json["matches"][0]["filename"] == "group_1.png"

        # Incremental sync hook: index a second folder with another photo of Face 0
        _make_png(photos_dir2 / "solo_2.png", (230, 20, 20))
        res2 = client.post("/api/index", json={"folder_path": str(photos_dir2)})
        assert res2.status_code == 200
        for _ in range(100):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        tl_res2 = client.get(f"/api/people/{pid}")
        assert tl_res2.status_code == 200
        assert len(tl_res2.json()["matches"]) == 3

        # Recompute matches and persist in DB
        recompute_res = client.post(f"/api/people/{pid}/recompute?threshold=0.4&order=desc")
        assert recompute_res.status_code == 200
        assert len(recompute_res.json()["matches"]) == 3

        # Save Face 1 as "Bob" and create a couple group "Alice & Bob"
        create_bob = client.post(
            "/api/people",
            files={"file": ("bob.png", _png_bytes((20, 20, 230)), "image/png")},
            data={"name": "Bob", "face_index": "0"},
        )
        assert create_bob.status_code == 200
        bob_id = create_bob.json()["id"]

        group_res = client.post(
            "/api/people/group",
            json={"name": "Alice & Bob", "member_ids": [pid, bob_id]},
        )
        assert group_res.status_code == 200
        group_data = group_res.json()
        assert group_data["name"] == "Alice & Bob"
        assert group_data["photo_count"] == 1
        group_id = group_data["id"]

        group_tl = client.get(f"/api/people/{group_id}")
        assert group_tl.status_code == 200
        assert len(group_tl.json()["matches"]) == 1
        assert group_tl.json()["matches"][0]["filename"] == "group_1.png"

        assert client.delete(f"/api/people/{group_id}").status_code == 200
        assert client.delete(f"/api/people/{bob_id}").status_code == 200

        # Delete person
        del_res = client.delete(f"/api/people/{pid}")
        assert del_res.status_code == 200
        assert client.get(f"/api/people/{pid}").status_code == 404
        assert client.get(f"/api/people/{pid}/avatar").status_code == 404


def test_tiled_detection_deduplication() -> None:
    class TiledMockEngine(FaceEngine):
        def __init__(self) -> None:
            super().__init__(tiled_detection=True)
            self.calls = 0

        def load(self) -> None:
            return None

        def _extract_raw(self, image_bgr: np.ndarray) -> list[DetectedFace]:
            self.calls += 1
            h, w = image_bgr.shape[:2]
            v = np.zeros(512, dtype=np.float32)
            v[0] = 1.0
            # Full frame sees a face in top-left; top-left tile sees the same face with higher det_score
            if w >= 2000:
                return [DetectedFace(bbox=[100.0, 100.0, 220.0, 220.0], det_score=0.80, embedding=v)]
            if self.calls == 2:
                return [
                    DetectedFace(bbox=[102.0, 102.0, 222.0, 222.0], det_score=0.95, embedding=v),
                    DetectedFace(bbox=[300.0, 300.0, 360.0, 360.0], det_score=0.42, embedding=v),
                ]
            return []

    engine = TiledMockEngine()
    large_img = np.zeros((2200, 2400, 3), dtype=np.uint8)
    faces = engine.extract_faces(large_img)
    # 1 full-frame + 4 tiles = 5 calls, deduplicated to 2 unique faces (keeping 0.95 over 0.80)
    assert engine.calls == 5
    assert len(faces) == 2
    assert faces[0].det_score == 0.95
    assert faces[1].det_score == 0.42


def test_list_all_photos_pagination_and_order(tmp_path: Path, test_schema: str) -> None:
    photos_dir_a = tmp_path / "photos_a"
    photos_dir_b = tmp_path / "photos_b"
    photos_dir_a.mkdir()
    photos_dir_b.mkdir()
    _make_png(photos_dir_a / "p1.png", (230, 20, 20))
    _make_png(photos_dir_a / "p2.png", (20, 230, 20))
    _make_png(photos_dir_b / "p3.png", (20, 20, 230))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )
    with TestClient(app) as client:
        for d in (photos_dir_a, photos_dir_b):
            client.post("/api/index", json={"folder_path": str(d)})
            for _ in range(100):
                if client.get("/api/stats").json()["scan"]["status"] == "completed":
                    break
                time.sleep(0.05)

        # Default desc order, paginated limit=2
        page1 = client.get("/api/photos?limit=2&offset=0").json()
        assert page1["total"] == 3
        assert page1["limit"] == 2
        assert page1["offset"] == 0
        assert page1["has_more"] is True
        assert len(page1["photos"]) == 2

        page2 = client.get("/api/photos?limit=2&offset=2").json()
        assert page2["total"] == 3
        assert page2["has_more"] is False
        assert len(page2["photos"]) == 1

        # Ascending order reverses the descending list
        asc_all = client.get("/api/photos?limit=10&order=asc").json()
        desc_ids = [p["photo_id"] for p in page1["photos"] + page2["photos"]]
        asc_ids = [p["photo_id"] for p in asc_all["photos"]]
        assert asc_ids == list(reversed(desc_ids))

        # Folder filter
        folders = client.get("/api/stats").json()["synced_folders"]
        folder_b = next(f for f in folders if f["folder_path"] == str(photos_dir_b))
        filtered = client.get(f"/api/photos?folder_id={folder_b['id']}").json()
        assert filtered["total"] == 1
        assert filtered["photos"][0]["filename"] == "p3.png"


def test_synced_folder_default_display_name_and_backfill(
    tmp_path: Path, test_schema: str
) -> None:
    from app.config import settings
    from app.db import Database

    photos_dir = tmp_path / "WaterPark"
    photos_dir.mkdir()
    _make_png(photos_dir / "p1.png", (230, 20, 20))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )
    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(photos_dir)})
        for _ in range(100):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        folders = client.get("/api/stats").json()["synced_folders"]
        assert len(folders) == 1
        folder_id = folders[0]["id"]
        assert folders[0]["display_name"] == "WaterPark"

        # Rename to a custom name and re-sync: custom name must be preserved
        client.patch(f"/api/folders/{folder_id}", json={"display_name": "Summer Trip"})
        client.post("/api/index", json={"folder_path": str(photos_dir)})
        for _ in range(100):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)
        folders = client.get("/api/stats").json()["synced_folders"]
        assert folders[0]["display_name"] == "Summer Trip"

    # Simulate legacy NULL row and verify Database._init_schema backfills it
    db = Database(settings.database_url, schema=test_schema)
    with db._connect() as conn:
        conn.execute(
            "INSERT INTO synced_folders (folder_path, display_name) VALUES (%s, NULL)",
            ("/Users/dishen/Documents/personal/Photos/VVP Rashutsav",),
        )
        conn.execute(
            "INSERT INTO synced_folders (folder_path, display_name) VALUES (%s, '')",
            (r"C:\Photos\Engagement Photo\\",),
        )
    db.close()

    reinit_db = Database(settings.database_url, schema=test_schema)
    try:
        names_by_path = {
            f["folder_path"]: f["display_name"]
            for f in reinit_db.get_synced_folders()
        }
        assert (
            names_by_path["/Users/dishen/Documents/personal/Photos/VVP Rashutsav"]
            == "VVP Rashutsav"
        )
        assert names_by_path[r"C:\Photos\Engagement Photo\\"] == "Engagement Photo"
        assert names_by_path[str(photos_dir)] == "Summer Trip"
    finally:
        reinit_db.close()


def test_person_saved_threshold_and_multi_reference(
    tmp_path: Path, test_schema: str
) -> None:
    photos_dir = tmp_path / "photos"
    photos_dir.mkdir()
    _make_png(photos_dir / "exact.png", (230, 20, 20))
    _make_png(photos_dir / "other.png", (20, 20, 230))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )
    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(photos_dir)})
        for _ in range(100):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        created = client.post(
            "/api/people",
            files={"file": ("ref.png", _png_bytes((235, 15, 15)), "image/png")},
            data={"name": "Dishen", "face_index": "0", "threshold": "0.55"},
        )
        assert created.status_code == 200
        person = created.json()
        assert person["default_threshold"] == 0.55
        assert person["reference_count"] == 1
        assert person["photo_count"] == 1

        # Default GET /api/people/{id} returns saved threshold (0.55)
        timeline = client.get(f"/api/people/{person['id']}").json()
        assert timeline["threshold"] == 0.55
        assert [m["filename"] for m in timeline["matches"]] == ["exact.png"]

        # Adding a second reference photo increments reference_count and recomputes
        ref2 = client.post(
            f"/api/people/{person['id']}/references",
            files={"file": ("ref2.png", _png_bytes((232, 18, 18)), "image/png")},
            data={"face_index": "0"},
        )
        assert ref2.status_code == 200
        assert ref2.json()["reference_count"] == 2
        assert ref2.json()["default_threshold"] == 0.55


def test_favorites_zip_download_and_bulk_delete(
    tmp_path: Path, test_schema: str
) -> None:
    import zipfile

    photos_dir = tmp_path / "photos"
    photos_dir.mkdir()
    p1 = photos_dir / "one.png"
    p2 = photos_dir / "two.png"
    _make_png(p1, (230, 20, 20))
    _make_png(p2, (20, 230, 20))

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )
    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(photos_dir)})
        for _ in range(100):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        all_photos = client.get("/api/photos").json()["photos"]
        assert len(all_photos) == 2
        id_one = next(p["photo_id"] for p in all_photos if p["filename"] == "one.png")
        id_two = next(p["photo_id"] for p in all_photos if p["filename"] == "two.png")

        # Mark one.png as favorite
        fav_res = client.patch(
            f"/api/photos/{id_one}/favorite", json={"is_favorite": True}
        )
        assert fav_res.status_code == 200
        assert fav_res.json()["is_favorite"] is True

        favs = client.get("/api/photos?favorites_only=true").json()
        assert favs["total"] == 1
        assert favs["photos"][0]["filename"] == "one.png"

        # Download ZIP of both photos
        zip_res = client.post(
            "/api/photos/download-zip", json={"photo_ids": [id_one, id_two]}
        )
        assert zip_res.status_code == 200
        assert zip_res.headers["content-type"] == "application/zip"
        with zipfile.ZipFile(io.BytesIO(zip_res.content), "r") as zf:
            assert sorted(zf.namelist()) == ["one.png", "two.png"]

        # Bulk delete one.png (should remove from disk and DB)
        del_res = client.post(
            "/api/photos/bulk-delete", json={"photo_ids": [id_one]}
        )
        assert del_res.status_code == 200
        assert del_res.json()["deleted_count"] == 1
        assert not p1.exists()
        assert p2.exists()

        remaining = client.get("/api/photos").json()
        assert remaining["total"] == 1
        assert remaining["photos"][0]["filename"] == "two.png"


def test_smart_preview_offline_zip_jpg_and_storage_type(
    tmp_path: Path, test_schema: str
) -> None:
    import zipfile

    photos_dir = tmp_path / "photos"
    photos_dir.mkdir()
    p1 = photos_dir / "offline_test.png"
    _make_png(p1, (230, 20, 20))

    thumb_dir = tmp_path / "thumbs"
    app = create_app(
        db_schema=test_schema,
        thumb_dir=thumb_dir,
        engine=MockFaceEngine(),
    )
    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(photos_dir)})
        for _ in range(100):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        photos = client.get("/api/photos?storage_type=internal").json()["photos"]
        assert len(photos) == 1
        assert photos[0]["storage_type"] == "internal"
        pid = photos[0]["photo_id"]

        # Verify smart preview WebP was generated
        preview_file = tmp_path / "previews" / f"{pid}.webp"
        assert preview_file.exists()

        # Simulate external drive unplugged by deleting source file from disk
        p1.unlink()

        # Lightbox image endpoint should serve the WebP smart preview
        img_res = client.get(f"/api/images/{pid}")
        assert img_res.status_code == 200
        assert img_res.headers["content-type"] == "image/webp"
        assert img_res.headers["x-kwikpic-source"] == "preview"

        # Offline ZIP download should convert preview to .jpg
        zip_res = client.post("/api/photos/download-zip", json={"photo_ids": [pid]})
        assert zip_res.status_code == 200
        assert zip_res.headers["x-kwikpic-offline-previews"] == "1"
        with zipfile.ZipFile(io.BytesIO(zip_res.content), "r") as zf:
            assert zf.namelist() == ["offline_test.jpg"]

        # Verify /Volumes/... classification helper
        from app.db import Database

        assert Database._detect_storage_type("/Volumes/DISHEN/PHOTO") == "external"
        assert Database._detect_storage_type("/Users/dishen/Photos") == "internal"


def test_preview_folder_tree(tmp_path: Path, test_schema: str) -> None:
    root_dir = tmp_path / "event"
    sub_a = root_dir / "Haldi"
    sub_b = root_dir / "Reception"
    sub_a.mkdir(parents=True)
    sub_b.mkdir(parents=True)

    _make_png(root_dir / "cover.png", (200, 30, 30))
    _make_png(sub_a / "h1.png", (30, 200, 30))
    _make_png(sub_a / "h2.png", (30, 30, 200))
    _make_png(sub_b / "r1.png", (200, 200, 30))
    (sub_b / "notes.txt").write_text("ignore me")

    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )

    with TestClient(app) as client:
        # Before syncing, all 4 images are new/pending
        res = client.get("/api/folders/preview-tree", params={"folder_path": str(root_dir)})
        assert res.status_code == 200
        body = res.json()
        assert body["total_images"] == 4
        assert body["synced_images"] == 0
        assert body["pending_images"] == 4
        assert body["total_subfolders"] == 2
        assert body["tree"]["direct_images"] == 1
        assert body["tree"]["total_images"] == 4
        children = {c["name"]: c for c in body["tree"]["children"]}
        assert children["Haldi"]["total_images"] == 2
        assert children["Reception"]["total_images"] == 1

        # Sync the folder, then verify synced_images updates to 4
        client.post("/api/index", json={"folder_path": str(root_dir)})
        for _ in range(50):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        res_after = client.get("/api/folders/preview-tree", params={"folder_path": str(root_dir)})
        assert res_after.status_code == 200
        after = res_after.json()
        assert after["synced_images"] == 4
        assert after["pending_images"] == 0


def test_generate_missing_previews_without_face_redetection(
    tmp_path: Path, test_schema: str
) -> None:
    photos_dir = tmp_path / "internal_photos"
    photos_dir.mkdir()
    _make_png(photos_dir / "a.png", (180, 40, 40))
    _make_png(photos_dir / "b.png", (40, 180, 40))

    thumb_dir = tmp_path / "thumbs"
    preview_dir = tmp_path / "previews"
    app = create_app(
        db_schema=test_schema,
        thumb_dir=thumb_dir,
        engine=MockFaceEngine(),
    )

    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(photos_dir)})
        for _ in range(50):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        photos = client.get("/api/photos").json()["photos"]
        assert len(photos) == 2
        pid_a = photos[0]["photo_id"]
        preview_a = preview_dir / f"{pid_a}.webp"
        assert preview_a.exists()

        # Simulate pre-existing synced photo missing its .webp smart preview
        preview_a.unlink()
        assert client.get("/api/stats", params={"fresh": "true"}).json()["missing_previews"] == 1

        gen_res = client.post("/api/previews/generate", json={"concurrency": 2})
        assert gen_res.status_code == 200
        for _ in range(50):
            st = client.get("/api/stats").json()
            if st["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        assert preview_a.exists()
        st_done = client.get("/api/stats").json()
        assert st_done["missing_previews"] == 0
        assert st_done["scan"]["indexed_new"] == 1
        assert st_done["scan"]["skipped"] == 1


def test_photo_faces_and_face_crop(tmp_path: Path, test_schema: str) -> None:
    photos_dir = tmp_path / "group_photos"
    photos_dir.mkdir()
    img_path = photos_dir / "group.png"
    _make_png(img_path, (230, 20, 20))

    thumb_dir = tmp_path / "thumbs"
    app = create_app(
        db_schema=test_schema,
        thumb_dir=thumb_dir,
        engine=MockFaceEngine(),
    )

    with TestClient(app) as client:
        client.post("/api/index", json={"folder_path": str(photos_dir)})
        for _ in range(50):
            if client.get("/api/stats").json()["scan"]["status"] == "completed":
                break
            time.sleep(0.05)

        photos = client.get("/api/photos").json()["photos"]
        pid = photos[0]["photo_id"]

        # Save a person matching the red face
        with img_path.open("rb") as fh:
            create_res = client.post(
                "/api/people",
                files={"file": ("ref.png", fh, "image/png")},
                data={"name": "Dishen", "face_index": "0", "threshold": "0.55"},
            )
            assert create_res.status_code == 200

        faces_res = client.get(f"/api/photos/{pid}/faces")
        assert faces_res.status_code == 200
        faces = faces_res.json()["faces"]
        assert len(faces) == 1
        assert faces[0]["person"]["name"] == "Dishen"
        fid = faces[0]["face_id"]

        # Face crop from original
        crop_res = client.get(f"/api/faces/{fid}/crop")
        assert crop_res.status_code == 200
        assert crop_res.headers["content-type"] == "image/jpeg"

        # Offline preview fallback for face crop
        (tmp_path / "face_crops" / f"{fid}.jpg").unlink()
        img_path.unlink()
        offline_crop_res = client.get(f"/api/faces/{fid}/crop")
        assert offline_crop_res.status_code == 200
        assert offline_crop_res.headers["content-type"] == "image/jpeg"
        assert offline_crop_res.headers["cache-control"] == "public, max-age=3600"


def test_pose_and_blur_metrics() -> None:
    import cv2
    from app.services.face_engine import compute_face_blur_score, compute_pose_metrics

    # Frontal face: eyes at 30 and 70 inside [0, 0, 100, 100], nose centered at 50
    yaw_front, span_front = compute_pose_metrics(
        [0.0, 0.0, 100.0, 100.0],
        [[30.0, 35.0], [70.0, 35.0], [50.0, 55.0], [35.0, 75.0], [65.0, 75.0]],
    )
    assert yaw_front == 0.0
    assert span_front == 0.4

    # Extreme side profile: collapsed eyes and nose far to the left
    yaw_side, span_side = compute_pose_metrics(
        [0.0, 0.0, 100.0, 100.0],
        [[25.0, 35.0], [38.0, 35.0], [10.0, 55.0], [20.0, 75.0], [32.0, 75.0]],
    )
    assert yaw_side > 0.40
    assert span_side < 0.24

    # Sharp textured face vs heavy Gaussian blur
    sharp = np.zeros((200, 200, 3), dtype=np.uint8)
    sharp[::4, ::4] = 255
    sharp[2::4, 2::4] = 200
    blurred = cv2.GaussianBlur(sharp, (31, 31), 10.0)
    assert compute_face_blur_score(sharp, [10.0, 10.0, 190.0, 190.0]) > 4.0
    assert compute_face_blur_score(blurred, [10.0, 10.0, 190.0, 190.0]) < 4.0


def test_photo_faces_strip_filters_quality_and_keeps_saved_people(
    tmp_path: Path, test_schema: str
) -> None:
    from datetime import datetime, timezone
    from app.db import Database

    db = Database(
        database_url=os.environ.get(
            "TEST_DATABASE_URL",
            "postgresql://postgres:root1234@127.0.0.1:5432/postgres",
        ),
        schema=test_schema,
    )
    img_path = tmp_path / "party.jpg"
    _make_png(img_path, (100, 120, 140))

    def _unit_vec(seed: int) -> np.ndarray:
        v = np.zeros(512, dtype=np.float32)
        v[seed] = 1.0
        return v

    emb_saved = _unit_vec(0)
    photo_ids = db.batch_upsert_photo_faces(
        [
            {
                "path": str(img_path),
                "filename": "party.jpg",
                "width": 1000,
                "height": 1000,
                "mtime": 1.0,
                "file_size": 1000,
                "taken_at": datetime.now(timezone.utc),
                "indexed_at": datetime.now(timezone.utc),
                "faces": [
                    # 0: low det_score -> excluded
                    ([10.0, 10.0, 110.0, 110.0], 0.65, _unit_vec(1), 120.0, 0.1, 0.42),
                    # 1: sharp + frontal + high det_score -> included
                    ([120.0, 10.0, 220.0, 110.0], 0.90, _unit_vec(2), 120.0, 0.1, 0.42),
                    # 2: blurry -> excluded
                    ([240.0, 10.0, 340.0, 110.0], 0.90, _unit_vec(3), 2.0, 0.1, 0.42),
                    # 3: extreme side profile -> excluded
                    ([360.0, 10.0, 460.0, 110.0], 0.90, _unit_vec(4), 120.0, 0.7, 0.16),
                    # 4: saved person (even with low det/blur/pose) -> included
                    ([480.0, 10.0, 580.0, 110.0], 0.65, emb_saved, 2.0, 0.7, 0.16),
                ],
            }
        ]
    )
    pid = photo_ids[0]
    person = db.create_person("Dishen", emb_saved, None, 0.55)
    records, _ = db.load_all_face_records()
    saved_face_rec = next(r for r in records if int(r["bbox"][0]) == 480)
    db.upsert_person_matches(
        [(person["id"], pid, saved_face_rec["face_id"], 0.99, saved_face_rec["bbox"])]
    )

    visible = db.get_photo_faces_with_people(pid)
    assert len(visible) == 2
    assert [int(f["bbox"][0]) for f in visible] == [120, 480]
    assert visible[0]["person"] is None
    assert visible[1]["person"]["name"] == "Dishen"


def test_google_takeout_import_deduplicates_and_merges_json(
    tmp_path: Path, test_schema: str
) -> None:
    import json
    import shutil

    takeout_dir = tmp_path / "Takeout" / "Google Photos"
    year_dir = takeout_dir / "Photos from 2024"
    album_dir = takeout_dir / "Wedding"
    year_dir.mkdir(parents=True)
    album_dir.mkdir(parents=True)

    img_year = year_dir / "IMG_001.jpg"
    _make_png(img_year, (230, 20, 20))
    # Save duplicate copy in album folder
    img_album = album_dir / "IMG_001.jpg"
    shutil.copy2(img_year, img_album)

    sidecar = year_dir / "IMG_001.jpg.supplemental-metadata.json"
    sidecar.write_text(
        json.dumps(
            {
                "photoTakenTime": {"timestamp": "1704067200"},
                "geoData": {"latitude": 23.0225, "longitude": 72.5714, "altitude": 53.0},
                "favorited": True,
            }
        ),
        encoding="utf-8",
    )

    dest_dir = tmp_path / "imported"
    thumb_dir = tmp_path / "thumbs"
    app = create_app(
        db_schema=test_schema,
        thumb_dir=thumb_dir,
        engine=MockFaceEngine(),
    )

    with TestClient(app) as client:
        res = client.post(
            "/api/google-takeout/import",
            json={
                "source_path": str(takeout_dir),
                "dest_dir": str(dest_dir),
                "account_label": "personal_gmail",
            },
        )
        assert res.status_code == 200

        for _ in range(60):
            st = client.get("/api/google-takeout/status").json()
            if st["status"] in ("completed", "failed"):
                break
            time.sleep(0.05)

        assert st["status"] == "completed"
        assert st["scanned_files"] == 2
        assert st["imported_files"] == 1
        assert st["skipped_duplicates"] == 1
        assert st["metadata_merged"] == 1
        assert (dest_dir / "personal_gmail" / "2024" / "01" / "IMG_001.jpg").is_file()

        accounts_res = client.get("/api/google/accounts")
        assert accounts_res.status_code == 200
        assert "accounts" in accounts_res.json()


def test_person_timeline_folder_filter(tmp_path: Path, test_schema: str) -> None:
    folder_a = tmp_path / "Wedding"
    folder_b = tmp_path / "Haldi"
    folder_a.mkdir()
    folder_b.mkdir()
    img_a = folder_a / "a.png"
    img_b = folder_b / "b.png"
    _make_png(img_a, (230, 20, 20))
    _make_png(img_b, (230, 20, 20))

    thumb_dir = tmp_path / "thumbs"
    app = create_app(
        db_schema=test_schema,
        thumb_dir=thumb_dir,
        engine=MockFaceEngine(),
    )

    with TestClient(app) as client:
        for folder in (folder_a, folder_b):
            client.post("/api/index", json={"folder_path": str(folder)})
            for _ in range(50):
                if client.get("/api/stats").json()["scan"]["status"] == "completed":
                    break
                time.sleep(0.05)

        stats = client.get("/api/stats").json()
        folders = {Path(f["folder_path"]).name: f["id"] for f in stats["synced_folders"]}

        with img_a.open("rb") as fh:
            person = client.post(
                "/api/people",
                files={"file": ("ref.png", fh, "image/png")},
                data={"name": "Dishen", "face_index": "0", "threshold": "0.55"},
            ).json()

        all_res = client.get(f"/api/people/{person['id']}").json()
        assert all_res["total"] == 2
        assert len(all_res["matches"]) == 2

        haldi_res = client.get(
            f"/api/people/{person['id']}?folder_id={folders['Haldi']}"
        ).json()
        assert haldi_res["total"] == 1
        assert len(haldi_res["matches"]) == 1
        assert haldi_res["matches"][0]["filename"] == "b.png"


def test_save_group_avatar_six_members(tmp_path: Path) -> None:
    from PIL import Image
    from app.services.image_loader import save_group_avatar

    colors = [
        (220, 40, 40),
        (40, 220, 40),
        (40, 40, 220),
        (220, 220, 40),
        (220, 40, 220),
        (40, 220, 220),
    ]
    paths: list[Path] = []
    for idx, col in enumerate(colors):
        p = tmp_path / f"m{idx}.jpg"
        _make_png(p, col)
        paths.append(p)

    out = tmp_path / "group6.jpg"
    save_group_avatar(paths, out, size=320)
    assert out.is_file()
    with Image.open(out) as img:
        assert img.size == (320, 320)
        # Bottom-right tile (6th member: cyan) should not be dark zinc background
        r, g, b = img.getpixel((270, 250))
        assert b > 150 and g > 150
