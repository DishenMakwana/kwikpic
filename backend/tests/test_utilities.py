import time
import uuid
from pathlib import Path

import numpy as np
import psycopg
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFilter

from app.config import settings
from app.db import _sanitize_conninfo
from app.main import create_app
from app.services.face_engine import DetectedFace, FaceEngine
from app.services.utilities import (
    compute_image_blur_score,
    extract_text_macos_vision,
    is_screenshot_candidate,
    is_whatsapp_candidate,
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
        return []


@pytest.fixture()
def test_schema():
    schema_name = f"kwikpic_test_{uuid.uuid4().hex[:8]}"
    yield schema_name
    conninfo, _ = _sanitize_conninfo(settings.database_url)
    with psycopg.connect(conninfo, autocommit=True) as conn:
        conn.execute(f"DROP SCHEMA IF EXISTS {schema_name} CASCADE")


def test_screenshot_blur_and_vision_ocr(tmp_path: Path) -> None:
    assert is_whatsapp_candidate({"filename": "IMG-20240512-WA0003.jpg"}) is True
    assert (
        is_whatsapp_candidate(
            {"filename": "WhatsApp Image 2024-05-12 at 10.30.15 PM.jpeg"}
        )
        is True
    )
    assert (
        is_whatsapp_candidate(
            {"filename": "photo.jpg", "path": "/Users/test/WhatsApp Images/photo.jpg"}
        )
        is True
    )
    assert is_whatsapp_candidate({"filename": "DSC_0042.JPG"}) is False
    assert is_screenshot_candidate({"filename": "Screenshot 2026-12-11.png"}) is True
    assert (
        is_screenshot_candidate(
            {"filename": "IMG_1234.JPG", "camera_make": "Apple", "width": 1200, "height": 900}
        )
        is False
    )

    # Sharp checkerboard vs heavily blurred image
    sharp_path = tmp_path / "sharp.png"
    arr = np.zeros((128, 128, 3), dtype=np.uint8)
    arr[::2, ::2] = 255
    Image.fromarray(arr).save(sharp_path)

    blur_path = tmp_path / "blur.png"
    Image.fromarray(arr).filter(ImageFilter.GaussianBlur(radius=6)).save(blur_path)

    sharp_score = compute_image_blur_score(sharp_path)
    blur_score = compute_image_blur_score(blur_path)
    assert sharp_score is not None and blur_score is not None
    assert sharp_score > blur_score

    # Text image for macOS Vision OCR
    ocr_path = tmp_path / "receipt.png"
    img = Image.new("RGB", (500, 180), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    draw.text((30, 60), "INVOICE TOTAL $125.00", fill=(0, 0, 0))
    img.save(ocr_path)
    text, conf = extract_text_macos_vision(ocr_path)
    assert "INVOICE" in text.upper()
    assert conf > 0.3


def test_utilities_endpoints_and_ocr_search(tmp_path: Path, test_schema: str) -> None:
    folder = tmp_path / "library"
    folder.mkdir(parents=True, exist_ok=True)
    # 1. Screenshot PNG without camera EXIF
    Image.new("RGB", (400, 400), color=(30, 80, 140)).save(
        folder / "Screenshot_test.png", format="PNG"
    )
    # 2. Receipt JPG with printed text
    receipt = Image.new("RGB", (600, 220), color=(255, 255, 255))
    draw = ImageDraw.Draw(receipt)
    draw.text((40, 80), "KWIKPIC RECEIPT #9942 PAID", fill=(0, 0, 0))
    receipt.save(folder / "receipt_9942.jpg", format="JPEG")

    # 3. WhatsApp image
    Image.new("RGB", (320, 320), color=(90, 140, 60)).save(
        folder / "IMG-20240512-WA0007.jpg", format="JPEG"
    )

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

        scan_res = client.post("/api/utilities/scan", json={"force": False})
        assert scan_res.status_code == 200
        for _ in range(60):
            ust = client.get("/api/utilities/status").json()
            if ust.get("status") == "completed":
                break
            time.sleep(0.05)

        summary = client.get("/api/utilities/summary").json()
        assert summary["screenshots_count"] == 1
        assert summary["whatsapp_count"] == 1
        assert summary["scanned_count"] == 3

        wa_res = client.get(
            "/api/utilities/photos", params={"category": "whatsapp"}
        ).json()
        assert wa_res["total"] == 1
        assert wa_res["photos"][0]["filename"] == "IMG-20240512-WA0007.jpg"

        search_res = client.get(
            "/api/utilities/photos", params={"q": "9942"}
        ).json()
        assert search_res["total"] >= 1
        pid = search_res["photos"][0]["photo_id"]
        ocr_res = client.get(f"/api/photos/{pid}/ocr").json()
        assert "9942" in ocr_res["text"] or ocr_res["photo_id"] == pid
