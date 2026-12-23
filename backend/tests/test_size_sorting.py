from pathlib import Path

import numpy as np
from PIL import Image

from app.services.culling import find_culling_groups


def test_culling_size_sorting_desc_and_asc() -> None:
    candidates = [
        # Group A: 2s apart, reclaimable = 1_000_000 bytes
        {
            "photo_id": 1,
            "folder_id": 1,
            "path": "/tmp/a1.jpg",
            "filename": "a1.jpg",
            "width": 1000,
            "height": 1000,
            "taken_at": "2026-01-01T10:00:00+00:00",
            "taken_ts": 1700000000.0,
            "file_size": 1_200_000,
            "is_favorite": True,
            "storage_type": "internal",
            "face_count": 0,
            "max_blur_score": 10.0,
            "avg_det_score": 0.9,
            "min_yaw_ratio": 0.8,
            "max_eye_span_ratio": 0.5,
        },
        {
            "photo_id": 2,
            "folder_id": 1,
            "path": "/tmp/a2.jpg",
            "filename": "a2.jpg",
            "width": 1000,
            "height": 1000,
            "taken_at": "2026-01-01T10:00:01+00:00",
            "taken_ts": 1700000001.0,
            "file_size": 1_000_000,
            "is_favorite": False,
            "storage_type": "internal",
            "face_count": 0,
            "max_blur_score": 5.0,
            "avg_det_score": 0.8,
            "min_yaw_ratio": 0.8,
            "max_eye_span_ratio": 0.5,
        },
        # Group B: newer, 2s apart, reclaimable = 5_000_000 bytes
        {
            "photo_id": 3,
            "folder_id": 1,
            "path": "/tmp/b1.jpg",
            "filename": "b1.jpg",
            "width": 1000,
            "height": 1000,
            "taken_at": "2026-01-02T10:00:00+00:00",
            "taken_ts": 1700100000.0,
            "file_size": 6_000_000,
            "is_favorite": True,
            "storage_type": "internal",
            "face_count": 0,
            "max_blur_score": 10.0,
            "avg_det_score": 0.9,
            "min_yaw_ratio": 0.8,
            "max_eye_span_ratio": 0.5,
        },
        {
            "photo_id": 4,
            "folder_id": 1,
            "path": "/tmp/b2.jpg",
            "filename": "b2.jpg",
            "width": 1000,
            "height": 1000,
            "taken_at": "2026-01-02T10:00:01+00:00",
            "taken_ts": 1700100001.0,
            "file_size": 5_000_000,
            "is_favorite": False,
            "storage_type": "internal",
            "face_count": 0,
            "max_blur_score": 5.0,
            "avg_det_score": 0.8,
            "min_yaw_ratio": 0.8,
            "max_eye_span_ratio": 0.5,
        },
    ]
    empty_ids = np.array([], dtype=np.int64)
    empty_mat = np.empty((0, 512), dtype=np.float32)

    desc_groups = find_culling_groups(
        candidates, empty_ids, empty_mat, order="desc", sort_by="size"
    )
    assert [g["reclaimable_bytes"] for g in desc_groups] == [5_000_000, 1_000_000]

    asc_groups = find_culling_groups(
        candidates, empty_ids, empty_mat, order="asc", sort_by="size"
    )
    assert [g["reclaimable_bytes"] for g in asc_groups] == [1_000_000, 5_000_000]


def test_cross_folder_exact_duplicate_without_clip(tmp_path: Path) -> None:
    p1 = tmp_path / "folder_a" / "copy1.png"
    p2 = tmp_path / "folder_b" / "copy2.png"
    p1.parent.mkdir(parents=True, exist_ok=True)
    p2.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGB", (64, 64), color=(180, 90, 40))
    img.save(p1, format="PNG")
    img.save(p2, format="PNG")
    fsize = p1.stat().st_size

    candidates = [
        {
            "photo_id": 10,
            "folder_id": 1,
            "path": str(p1),
            "filename": "copy1.png",
            "width": 64,
            "height": 64,
            "taken_at": "2026-01-01T10:00:00+00:00",
            "taken_ts": 1700000000.0,
            "file_size": fsize,
            "is_favorite": False,
            "storage_type": "internal",
            "face_count": 0,
            "max_blur_score": 0.0,
            "avg_det_score": 0.0,
            "min_yaw_ratio": 1.0,
            "max_eye_span_ratio": 0.0,
        },
        {
            "photo_id": 20,
            "folder_id": 2,
            "path": str(p2),
            "filename": "copy2.png",
            "width": 64,
            "height": 64,
            "taken_at": "2026-02-15T12:00:00+00:00",
            "taken_ts": 1704000000.0,
            "file_size": fsize,
            "is_favorite": False,
            "storage_type": "internal",
            "face_count": 0,
            "max_blur_score": 0.0,
            "avg_det_score": 0.0,
            "min_yaw_ratio": 1.0,
            "max_eye_span_ratio": 0.0,
        },
    ]
    empty_ids = np.array([], dtype=np.int64)
    empty_mat = np.empty((0, 512), dtype=np.float32)

    groups = find_culling_groups(
        candidates, empty_ids, empty_mat, mode="all", order="desc"
    )
    assert len(groups) == 1
    assert groups[0]["kind"] == "duplicate"
    assert {p["photo_id"] for p in groups[0]["photos"]} == {10, 20}
