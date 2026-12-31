"""Unit tests for batch photo export, resizing, naming, and metadata controls."""

from __future__ import annotations

import hashlib
import io
import zipfile
from datetime import datetime
from pathlib import Path

import pytest
from PIL import Image

from app.services.photo_export import (
    ExportOptions,
    FilenameAllocator,
    build_export_preview,
    execute_photo_export,
    resolve_export_config,
)


def _make_jpeg_with_exif(
    path: Path,
    size: tuple[int, int] = (4000, 3000),
    orientation: int = 1,
    include_gps: bool = True,
    date_str: str = "2025:06:15 14:30:00",
    color: tuple[int, int, int] = (60, 120, 200),
) -> Path:
    img = Image.new("RGB", size, color=color)
    exif = Image.Exif()
    exif[271] = "TestCam"
    exif[272] = "Model X"
    exif[274] = orientation
    exif[0x8769] = {
        36867: date_str,  # DateTimeOriginal
        33434: (1, 125),
    }
    if include_gps:
        exif[0x8825] = {
            1: "N",
            2: (37.0, 46.0, 29.6),
            3: "W",
            4: (122.0, 25.0, 9.8),
        }
    img.save(path, format="JPEG", quality=92, exif=exif.tobytes())
    return path


def test_filename_allocator_avoids_presuffixed_collisions() -> None:
    alloc = FilenameAllocator(collision_policy="rename")
    assert alloc.allocate("IMG_1.jpg", ".jpg") == "IMG_1.jpg"
    # Second IMG_1.jpg gets _2
    assert alloc.allocate("IMG_1.jpg", ".jpg") == "IMG_1_2.jpg"
    # An original named IMG_1_2.jpg must NOT collide with the already allocated IMG_1_2.jpg
    assert alloc.allocate("IMG_1_2.jpg", ".jpg") == "IMG_1_2_2.jpg"
    # Case-insensitive collision check
    assert alloc.allocate("img_1.JPG", ".jpg") == "img_1_3.jpg"


def test_filename_allocator_skip_policy() -> None:
    alloc = FilenameAllocator(collision_policy="skip")
    assert alloc.allocate("shot.png", ".webp", suffix="-web") == "shot-web.webp"
    assert alloc.allocate("shot.png", ".webp", suffix="-web") is None


def test_original_mode_preserves_sha256_bytes(tmp_path: Path) -> None:
    src = _make_jpeg_with_exif(tmp_path / "orig.jpg", size=(640, 480))
    orig_hash = hashlib.sha256(src.read_bytes()).hexdigest()

    result = execute_photo_export(
        photos=[{"id": 1, "path": str(src), "filename": "orig.jpg", "taken_at": datetime(2025, 6, 15, 14, 30)}],
        preview_dir=tmp_path / "previews",
        options=ExportOptions(preset="original", single_file_if_one=True),
    )
    try:
        exported_bytes = Path(result.file_path).read_bytes()
        assert hashlib.sha256(exported_bytes).hexdigest() == orig_hash
        assert result.completed == 1
        assert result.offline_previews == 0
    finally:
        Path(result.file_path).unlink(missing_ok=True)


def test_resize_4000x3000_to_max_edge_1600(tmp_path: Path) -> None:
    src = _make_jpeg_with_exif(tmp_path / "wide.jpg", size=(4000, 3000))
    result = execute_photo_export(
        photos=[{"id": 2, "path": str(src), "filename": "wide.jpg"}],
        preview_dir=tmp_path / "previews",
        options=ExportOptions(
            preset="custom",
            output_format="jpeg",
            quality=85,
            max_long_edge=1600,
            metadata_mode="strip_location",
            single_file_if_one=True,
        ),
    )
    try:
        with Image.open(result.file_path) as out:
            assert out.size == (1600, 1200)
    finally:
        Path(result.file_path).unlink(missing_ok=True)


def test_rotated_exif_exports_upright_with_orientation_1(tmp_path: Path) -> None:
    # Orientation 6 means image is stored rotated 90° CCW, displayed 90° CW (so 800x400 -> 400x800 upright)
    src = _make_jpeg_with_exif(tmp_path / "rotated.jpg", size=(800, 400), orientation=6)
    result = execute_photo_export(
        photos=[{"id": 3, "path": str(src), "filename": "rotated.jpg"}],
        preview_dir=tmp_path / "previews",
        options=ExportOptions(
            preset="high",
            metadata_mode="preserve",
            single_file_if_one=True,
        ),
    )
    try:
        with Image.open(result.file_path) as out:
            assert out.size == (400, 800)
            exif = out.getexif()
            assert exif.get(274) == 1
    finally:
        Path(result.file_path).unlink(missing_ok=True)


def test_metadata_modes_strip_location_keeps_date_and_strip_all_removes_exif(tmp_path: Path) -> None:
    src = _make_jpeg_with_exif(tmp_path / "gps.jpg", size=(640, 480), include_gps=True)

    # strip_location: GPS gone, capture date & camera remain
    res_loc = execute_photo_export(
        photos=[{"id": 4, "path": str(src), "filename": "gps.jpg"}],
        preview_dir=tmp_path / "previews",
        options=ExportOptions(preset="high", metadata_mode="strip_location", single_file_if_one=True),
    )
    try:
        with Image.open(res_loc.file_path) as out:
            exif = out.getexif()
            assert exif.get(271) == "TestCam"
            assert exif.get_ifd(0x8769).get(36867) == "2025:06:15 14:30:00"
            assert not exif.get_ifd(0x8825)
    finally:
        Path(res_loc.file_path).unlink(missing_ok=True)

    # strip_all: no EXIF tags remain
    res_all = execute_photo_export(
        photos=[{"id": 4, "path": str(src), "filename": "gps.jpg"}],
        preview_dir=tmp_path / "previews",
        options=ExportOptions(preset="high", metadata_mode="strip_all", single_file_if_one=True),
    )
    try:
        with Image.open(res_all.file_path) as out:
            assert len(out.getexif()) == 0
    finally:
        Path(res_all.file_path).unlink(missing_ok=True)


def test_offline_preview_opt_in_and_zip_contents(tmp_path: Path) -> None:
    previews = tmp_path / "previews"
    previews.mkdir()
    preview_file = previews / "99.webp"
    Image.new("RGB", (800, 600), color=(20, 180, 90)).save(preview_file, format="WEBP")

    offline_photo = {
        "id": 99,
        "path": str(tmp_path / "missing_drive" / "vacation.jpg"),
        "filename": "vacation.jpg",
        "width": 800,
        "height": 600,
        "gps_latitude": None,
        "gps_longitude": None,
    }

    # Default allow_offline_preview=False skips offline source
    preview_off = build_export_preview(
        photos=[offline_photo],
        requested_count=1,
        preview_dir=previews,
        options=ExportOptions(preset="balanced", allow_offline_preview=False),
    )
    assert preview_off["eligible_count"] == 0
    assert preview_off["unavailable_count"] == 1

    # Opt-in exports preview labeled preview_2048
    preview_on = build_export_preview(
        photos=[offline_photo],
        requested_count=1,
        preview_dir=previews,
        options=ExportOptions(preset="balanced", allow_offline_preview=True),
    )
    assert preview_on["eligible_count"] == 1
    assert preview_on["offline_preview_count"] == 1
    assert preview_on["items"][0]["source_kind"] == "preview_2048"

    res = execute_photo_export(
        photos=[offline_photo],
        preview_dir=previews,
        options=ExportOptions(preset="balanced", allow_offline_preview=True, single_file_if_one=False),
    )
    try:
        assert res.offline_previews == 1
        assert res.completed == 1
        with zipfile.ZipFile(res.file_path, "r") as zf:
            assert zf.namelist() == ["vacation.jpg"]
            data = zf.read("vacation.jpg")
            with Image.open(io.BytesIO(data)) as img:
                assert img.format == "JPEG"
    finally:
        Path(res.file_path).unlink(missing_ok=True)


def test_original_preset_warns_when_strip_metadata_requested() -> None:
    cfg = resolve_export_config(ExportOptions(preset="original", metadata_mode="strip_location"))
    assert cfg.is_original is True
    assert cfg.metadata_mode == "preserve"
    assert any("unchanged bytes" in w for w in cfg.warnings)


def test_invalid_max_long_edge_rejected() -> None:
    with pytest.raises(ValueError):
        resolve_export_config(ExportOptions(preset="custom", max_long_edge=16))
