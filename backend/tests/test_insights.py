import time
import uuid
from datetime import datetime, timezone

import numpy as np
import psycopg
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db import Database, _sanitize_conninfo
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


def test_insights_endpoint_and_filters(test_schema: str, tmp_path) -> None:
    app = create_app(
        database_url=settings.database_url,
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )

    with TestClient(app) as client:
        # Empty library check
        empty_res = client.get("/api/insights")
        assert empty_res.status_code == 200
        empty_data = empty_res.json()
        assert empty_data["overview"]["total_photos"] == 0
        assert empty_data["overview"]["total_bytes"] == 0
        assert empty_data["largest_photos"] == []

        db = Database(settings.database_url, schema=test_schema)
        with db._connect() as conn:
            f1 = conn.execute(
                "INSERT INTO synced_folders (folder_path, display_name) VALUES (%s, %s) RETURNING id",
                ("/tmp/trip", "Trip"),
            ).fetchone()["id"]
            f2 = conn.execute(
                "INSERT INTO synced_folders (folder_path, display_name) VALUES (%s, %s) RETURNING id",
                ("/tmp/studio", "Studio"),
            ).fetchone()["id"]

            t2025 = datetime(2025, 6, 15, 14, 30, tzinfo=timezone.utc)
            t2024 = datetime(2024, 3, 10, 9, 15, tzinfo=timezone.utc)

            # Visible photo 1 (Folder 1, 2025)
            conn.execute(
                """
                INSERT INTO photos (
                    folder_id, path, filename, width, height, mtime, taken_at,
                    file_size, camera_make, camera_model, lens_model, format,
                    focal_length_35mm, f_number, iso, is_favorite, is_locked,
                    gps_latitude, gps_longitude
                ) VALUES (
                    %s, '/tmp/trip/a.jpg', 'a.jpg', 4000, 3000, %s, %s,
                    5000000, 'Sony', 'ILCE-7M4', 'FE 35mm F1.4 GM', 'JPEG',
                    35, 1.4, 100, TRUE, FALSE,
                    23.0225, 72.5714
                )
                """,
                (f1, time.time(), t2025),
            )
            # Visible photo 2 (Folder 2, 2024)
            conn.execute(
                """
                INSERT INTO photos (
                    folder_id, path, filename, width, height, mtime, taken_at,
                    file_size, camera_make, camera_model, lens_model, format,
                    focal_length_35mm, f_number, iso, is_favorite, is_locked
                ) VALUES (
                    %s, '/tmp/studio/b.dng', 'b.dng', 6000, 4000, %s, %s,
                    25000000, 'Canon', 'Canon EOS R5', 'RF 85mm F1.2L', 'DNG',
                    85, 2.0, 800, FALSE, FALSE
                )
                """,
                (f2, time.time(), t2024),
            )
            # Locked photo (MUST be excluded from insights)
            conn.execute(
                """
                INSERT INTO photos (
                    folder_id, path, filename, width, height, mtime, taken_at,
                    file_size, camera_make, camera_model, lens_model, format,
                    is_locked
                ) VALUES (
                    %s, '/tmp/studio/secret.jpg', 'secret.jpg', 8000, 6000, %s, %s,
                    99000000, 'Leica', 'M11', 'Summilux 50mm', 'JPEG',
                    TRUE
                )
                """,
                (f2, time.time(), t2025),
            )

        res = client.get("/api/insights", params={"fresh": "true"})
        assert res.status_code == 200
        data = res.json()
        assert data["overview"]["total_photos"] == 2
        assert data["overview"]["total_bytes"] == 30_000_000
        assert data["overview"]["favorites_count"] == 1
        assert data["overview"]["geotagged_count"] == 1
        assert data["overview"]["unique_cameras"] == 2
        assert data["overview"]["unique_lenses"] == 2
        assert [p["filename"] for p in data["largest_photos"]] == ["b.dng", "a.jpg"]
        assert all(c["name"] != "Leica M11" for c in data["cameras"])

        # Folder filter
        f1_res = client.get("/api/insights", params={"folder_id": f1})
        assert f1_res.status_code == 200
        f1_data = f1_res.json()
        assert f1_data["overview"]["total_photos"] == 1
        assert f1_data["overview"]["total_bytes"] == 5_000_000

        # Year filter
        y2024_res = client.get("/api/insights", params={"year": 2024})
        assert y2024_res.status_code == 200
        y2024_data = y2024_res.json()
        assert len(y2024_data["daily_heatmap"]) == 1
        assert y2024_data["daily_heatmap"][0]["date"] == "2024-03-10"
