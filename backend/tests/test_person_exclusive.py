import uuid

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


def test_person_and_group_exclusive_only_filter(tmp_path, test_schema: str) -> None:
    app = create_app(
        db_schema=test_schema,
        thumb_dir=tmp_path / "thumbs",
        engine=MockFaceEngine(),
    )
    db = Database(database_url=settings.database_url, schema=test_schema)

    with db._connect() as conn:
        fid = int(
            conn.execute(
                "INSERT INTO synced_folders (folder_path, display_name) VALUES ('/tmp/p', 'Trip') RETURNING id"
            ).fetchone()["id"]
        )
        p_solo = int(
            conn.execute(
                "INSERT INTO photos (folder_id, path, filename, width, height, mtime, face_count) VALUES (%s, '/tmp/p/solo.jpg', 'solo.jpg', 100, 100, 1000, 1) RETURNING id",
                (fid,),
            ).fetchone()["id"]
        )
        p_couple = int(
            conn.execute(
                "INSERT INTO photos (folder_id, path, filename, width, height, mtime, face_count) VALUES (%s, '/tmp/p/couple.jpg', 'couple.jpg', 100, 100, 2000, 2) RETURNING id",
                (fid,),
            ).fetchone()["id"]
        )
        p_trio = int(
            conn.execute(
                "INSERT INTO photos (folder_id, path, filename, width, height, mtime, face_count) VALUES (%s, '/tmp/p/trio.jpg', 'trio.jpg', 100, 100, 3000, 3) RETURNING id",
                (fid,),
            ).fetchone()["id"]
        )

        # Create 2 people + 1 group
        emb_a = np.zeros(512, dtype=np.float32)
        emb_a[0] = 1.0
        emb_b = np.zeros(512, dtype=np.float32)
        emb_b[1] = 1.0
        a_id = int(db.create_person("Dishen", emb_a, None, 0.55)["id"])
        b_id = int(db.create_person("Nenu", emb_b, None, 0.55)["id"])
        group = db.create_group_person("Dishu & Nenu", [a_id, b_id])
        g_id = int(group["id"])

        # Fake face rows & precomputed matches:
        # solo.jpg -> Dishen only (face_count=1)
        # couple.jpg -> Dishen + Nenu (face_count=2)
        # trio.jpg -> Dishen + Nenu + unknown (face_count=3)
        for pid, person_list in [
            (p_solo, [a_id]),
            (p_couple, [a_id, b_id]),
            (p_trio, [a_id, b_id]),
        ]:
            for idx, person_id in enumerate(person_list):
                face_id = int(
                    conn.execute(
                        "INSERT INTO faces (photo_id, bbox_json, det_score, embedding) VALUES (%s, '[0,0,10,10]', 0.99, %s) RETURNING id",
                        (pid, emb_a.tobytes()),
                    ).fetchone()["id"]
                )
                conn.execute(
                    "INSERT INTO person_photo_matches (person_id, photo_id, face_id, similarity, bbox_json) VALUES (%s, %s, %s, 0.95, '[0,0,10,10]')",
                    (person_id, pid, face_id),
                )

    with TestClient(app) as client:
        # Single person: all=3, only=true -> solo only (1)
        res_all = client.get(f"/api/people/{a_id}").json()
        assert res_all["total"] == 3

        res_only = client.get(f"/api/people/{a_id}?only=true").json()
        assert res_only["total"] == 1
        assert [m["photo_id"] for m in res_only["matches"]] == [p_solo]
        assert res_only["folders"][0]["photo_count"] == 1

        # Group: all=2 (couple + trio), only=true -> couple only (1)
        g_all = client.get(f"/api/people/{g_id}").json()
        assert g_all["total"] == 2

        g_only = client.get(f"/api/people/{g_id}?only=true").json()
        assert g_only["total"] == 1
        assert [m["photo_id"] for m in g_only["matches"]] == [p_couple]
        assert g_only["folders"][0]["photo_count"] == 1
