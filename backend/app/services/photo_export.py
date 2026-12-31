"""Local batch photo export service with resizing, compression, naming, and metadata controls.

Does not modify or delete original source files.
"""

from __future__ import annotations

import io
import os
import re
import tempfile
import zipfile
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Literal

from PIL import Image

from app.services.image_loader import load_pil_image

ExportPreset = Literal["original", "high", "balanced", "small", "custom"]
ExportFormat = Literal["jpeg", "webp", "png"]
MetadataMode = Literal["preserve", "strip_location", "strip_all"]
CollisionPolicy = Literal["rename", "skip"]

MAX_EXPORT_PHOTOS = 500
MAX_EXPORT_BYTES = 2 * 1024 * 1024 * 1024  # 2 GiB
MAX_PREVIEW_ITEMS = 100
MIN_QUALITY = 1
MAX_QUALITY = 100
MIN_LONG_EDGE = 64
MAX_LONG_EDGE = 16384
MAX_SUFFIX_LEN = 40

_EXIF_IFD_TAG = 0x8769
_GPS_IFD_TAG = 0x8825
_INTEROP_IFD_TAG = 0xA005
_EXIF_ORIENTATION_TAG = 0x0112
_EXIF_MAKER_NOTE_TAG = 0x927C
_EXIF_THUMB_OFFSET_TAG = 0x0201
_EXIF_THUMB_LENGTH_TAG = 0x0202

_FORMAT_TO_EXT: dict[str, str] = {
    "jpeg": ".jpg",
    "webp": ".webp",
    "png": ".png",
}

_FORMAT_TO_MEDIA_TYPE: dict[str, str] = {
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "png": "image/png",
}

_RAW_EXT_TO_MEDIA_TYPE: dict[str, str] = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".heic": "image/heic",
    ".heif": "image/heif",
    ".dng": "image/x-adobe-dng",
}

_UNSAFE_NAME_CHARS = re.compile(r'[<>:"/\\|?*\x00-\x1f]+')


@dataclass(frozen=True)
class ExportOptions:
    preset: ExportPreset = "balanced"
    output_format: ExportFormat = "jpeg"
    quality: int = 82
    max_long_edge: int | None = 2048
    metadata_mode: MetadataMode = "preserve"
    keep_original_name: bool = True
    suffix: str = ""
    collision_policy: CollisionPolicy = "rename"
    allow_offline_preview: bool = False
    single_file_if_one: bool = False


@dataclass(frozen=True)
class ResolvedExportConfig:
    preset: ExportPreset
    is_original: bool
    output_format: ExportFormat
    quality: int
    max_long_edge: int | None
    metadata_mode: MetadataMode
    keep_original_name: bool
    suffix: str
    collision_policy: CollisionPolicy
    allow_offline_preview: bool
    single_file_if_one: bool
    warnings: tuple[str, ...]


def sanitize_filename_component(raw: str, fallback: str = "photo") -> str:
    """Strip path separators and filesystem-unsafe characters from a filename stem or suffix."""
    cleaned = _UNSAFE_NAME_CHARS.sub("_", (raw or "").strip())
    cleaned = cleaned.strip(" .")
    return cleaned or fallback


def sanitize_suffix(raw: str) -> str:
    """Sanitize optional filename suffix and bound its length."""
    if not raw:
        return ""
    cleaned = _UNSAFE_NAME_CHARS.sub("", raw.strip())
    return cleaned[:MAX_SUFFIX_LEN]


def resolve_export_config(options: ExportOptions) -> ResolvedExportConfig:
    """Resolve preset defaults, validate bounds, and emit user-facing warnings."""
    warnings: list[str] = []
    suffix = sanitize_suffix(options.suffix)
    if options.preset == "original":
        meta_mode: MetadataMode = "preserve"
        if options.metadata_mode != "preserve":
            warnings.append(
                "Original mode exports unchanged bytes, so metadata cannot be stripped. "
                "Choose High Quality, Balanced, Small, or Custom to remove location or metadata."
            )
        if options.allow_offline_preview:
            warnings.append(
                "Offline photos will fall back to 2048px JPEG previews labeled as previews, not originals."
            )
        return ResolvedExportConfig(
            preset="original",
            is_original=True,
            output_format="jpeg",
            quality=95,
            max_long_edge=None,
            metadata_mode=meta_mode,
            keep_original_name=options.keep_original_name,
            suffix=suffix,
            collision_policy=options.collision_policy,
            allow_offline_preview=options.allow_offline_preview,
            single_file_if_one=options.single_file_if_one,
            warnings=tuple(warnings),
        )

    if options.preset == "high":
        fmt: ExportFormat = "jpeg"
        quality = 92
        max_long_edge: int | None = None
    elif options.preset == "balanced":
        fmt = "jpeg"
        quality = 82
        max_long_edge = 2048
    elif options.preset == "small":
        fmt = "webp"
        quality = 75
        max_long_edge = 1280
    else:
        fmt = options.output_format
        quality = max(MIN_QUALITY, min(MAX_QUALITY, int(options.quality)))
        if options.max_long_edge is not None:
            edge = int(options.max_long_edge)
            if edge < MIN_LONG_EDGE or edge > MAX_LONG_EDGE:
                raise ValueError(
                    f"max_long_edge must be between {MIN_LONG_EDGE} and {MAX_LONG_EDGE} pixels."
                )
            max_long_edge = edge
        else:
            max_long_edge = None

    if fmt == "png" and options.metadata_mode != "strip_all":
        warnings.append(
            "PNG has limited EXIF metadata compatibility across viewers; ICC profile is preserved when available."
        )

    if options.allow_offline_preview:
        warnings.append(
            "Offline photos without originals will be exported from cached 2048px previews."
        )

    return ResolvedExportConfig(
        preset=options.preset,
        is_original=False,
        output_format=fmt,
        quality=quality,
        max_long_edge=max_long_edge,
        metadata_mode=options.metadata_mode,
        keep_original_name=options.keep_original_name,
        suffix=suffix,
        collision_policy=options.collision_policy,
        allow_offline_preview=options.allow_offline_preview,
        single_file_if_one=options.single_file_if_one,
        warnings=tuple(warnings),
    )


class FilenameAllocator:
    """Case-insensitive unique output filename allocator preventing collisions including pre-suffixed names."""

    def __init__(self, collision_policy: CollisionPolicy = "rename") -> None:
        self._collision_policy = collision_policy
        self._used_lower: set[str] = set()

    def allocate(
        self,
        source_filename: str,
        output_ext: str,
        suffix: str = "",
        index_fallback: int = 1,
        keep_original_name: bool = True,
    ) -> str | None:
        """Reserve and return a unique filename, or None if collision_policy='skip' and name is taken."""
        ext = output_ext if output_ext.startswith(".") else f".{output_ext}"
        ext = ext.lower() if ext else ""

        if keep_original_name:
            raw_stem = Path(source_filename).stem
            stem = sanitize_filename_component(raw_stem, fallback=f"photo_{index_fallback}")
        else:
            stem = f"photo_{index_fallback:04d}"

        base_stem = f"{stem}{suffix}" if suffix else stem
        candidate = f"{base_stem}{ext}"
        if candidate.lower() not in self._used_lower:
            self._used_lower.add(candidate.lower())
            return candidate

        if self._collision_policy == "skip":
            return None

        counter = 2
        while True:
            deduped = f"{base_stem}_{counter}{ext}"
            if deduped.lower() not in self._used_lower:
                self._used_lower.add(deduped.lower())
                return deduped
            counter += 1


def build_sanitized_exif_bytes(
    pil_img: Image.Image,
    metadata_mode: MetadataMode,
) -> bytes | None:
    """Rebuild EXIF bytes with Orientation normalized to 1 and unsafe/disallowed tags removed."""
    if metadata_mode == "strip_all":
        return None

    raw_exif = getattr(pil_img, "_kwikpic_raw_exif", None)
    if raw_exif is None:
        try:
            raw_exif = pil_img.getexif()
        except Exception:
            return None
    if not raw_exif:
        return None

    try:
        clean_exif = Image.Exif()
        for tag, value in raw_exif.items():
            # Skip sub-IFD pointers handled explicitly below, and stale thumbnail tags.
            if tag in (
                _EXIF_IFD_TAG,
                _GPS_IFD_TAG,
                _INTEROP_IFD_TAG,
                _EXIF_THUMB_OFFSET_TAG,
                _EXIF_THUMB_LENGTH_TAG,
            ):
                continue
            if tag == _EXIF_ORIENTATION_TAG:
                clean_exif[tag] = 1
                continue
            clean_exif[tag] = value

        # Always normalize Orientation to 1 because pixels are already exif_transposed upright.
        clean_exif[_EXIF_ORIENTATION_TAG] = 1

        # Copy Exif Sub-IFD without MakerNote (offsets become invalid after re-encode).
        try:
            exif_ifd = raw_exif.get_ifd(_EXIF_IFD_TAG)
        except Exception:
            exif_ifd = {}
        if exif_ifd:
            clean_sub = {}
            for sub_tag, sub_val in exif_ifd.items():
                if sub_tag in (_EXIF_MAKER_NOTE_TAG, _INTEROP_IFD_TAG):
                    continue
                clean_sub[sub_tag] = sub_val
            if clean_sub:
                clean_exif[_EXIF_IFD_TAG] = clean_sub

        # Copy GPS IFD only when user explicitly selected 'preserve'.
        if metadata_mode == "preserve":
            try:
                gps_ifd = raw_exif.get_ifd(_GPS_IFD_TAG)
            except Exception:
                gps_ifd = {}
            if gps_ifd:
                clean_exif[_GPS_IFD_TAG] = dict(gps_ifd)

        encoded = clean_exif.tobytes()
        return encoded if encoded else None
    except Exception:
        return None


def resize_to_long_edge(img: Image.Image, max_long_edge: int | None) -> Image.Image:
    """Downscale image preserving aspect ratio so its longest edge <= max_long_edge."""
    if max_long_edge is None:
        return img
    w, h = img.size
    longest = max(w, h)
    if longest <= max_long_edge:
        return img
    scale = max_long_edge / float(longest)
    new_w = max(1, int(round(w * scale)))
    new_h = max(1, int(round(h * scale)))
    return img.resize((new_w, new_h), Image.Resampling.LANCZOS)


def encode_export_image(
    pil_img: Image.Image,
    config: ResolvedExportConfig,
) -> tuple[bytes, str, str]:
    """Encode an oriented RGB PIL image according to export config.

    Returns (encoded_bytes, extension, media_type).
    """
    out_img = resize_to_long_edge(pil_img, config.max_long_edge)
    fmt = config.output_format
    ext = _FORMAT_TO_EXT[fmt]
    media_type = _FORMAT_TO_MEDIA_TYPE[fmt]

    save_kwargs: dict = {}
    if fmt == "jpeg":
        save_kwargs["format"] = "JPEG"
        save_kwargs["quality"] = config.quality
        save_kwargs["optimize"] = True
    elif fmt == "webp":
        save_kwargs["format"] = "WEBP"
        save_kwargs["quality"] = config.quality
        save_kwargs["method"] = 4
    else:
        save_kwargs["format"] = "PNG"
        save_kwargs["optimize"] = True

    if config.metadata_mode != "strip_all":
        raw_info: dict = getattr(pil_img, "_kwikpic_raw_info", None) or {}
        icc_profile = raw_info.get("icc_profile")
        if isinstance(icc_profile, (bytes, bytearray)) and icc_profile:
            save_kwargs["icc_profile"] = bytes(icc_profile)

        exif_bytes = build_sanitized_exif_bytes(pil_img, config.metadata_mode)
        if exif_bytes:
            save_kwargs["exif"] = exif_bytes

    buf = io.BytesIO()
    try:
        out_img.save(buf, **save_kwargs)
    except Exception:
        # Retry cleanly without EXIF if Pillow rejects a malformed source tag.
        save_kwargs.pop("exif", None)
        buf = io.BytesIO()
        out_img.save(buf, **save_kwargs)
    return buf.getvalue(), ext, media_type


def estimate_output_bytes(
    source_bytes: int,
    width: int | None,
    height: int | None,
    config: ResolvedExportConfig,
) -> int:
    """Provide a rough client-side preview size estimate (actual size is reported after export)."""
    if config.is_original:
        return max(0, source_bytes)

    scale_factor = 1.0
    if config.max_long_edge and width and height:
        longest = max(width, height)
        if longest > config.max_long_edge:
            ratio = config.max_long_edge / float(longest)
            scale_factor = ratio * ratio

    if config.output_format == "png":
        format_factor = 0.85
    elif config.output_format == "webp":
        format_factor = 0.12 + (config.quality / 100.0) * 0.45
    else:
        format_factor = 0.15 + (config.quality / 100.0) * 0.58

    if source_bytes <= 0:
        # Fallback when file size is unknown (e.g. offline preview)
        est_pixels = (width or 2048) * (height or 1536) * scale_factor
        return int(max(32_000, est_pixels * 0.18 * format_factor))

    return int(max(16_000, source_bytes * scale_factor * format_factor))


def _zip_datetime_tuple(taken_at: object) -> tuple[int, int, int, int, int, int]:
    """Convert photo taken_at timestamp to a valid DOS ZIP date_time tuple."""
    if isinstance(taken_at, datetime):
        year = max(1980, min(2107, taken_at.year))
        return (
            year,
            taken_at.month,
            taken_at.day,
            taken_at.hour,
            taken_at.minute,
            taken_at.second,
        )
    now = datetime.now()
    return (max(1980, now.year), now.month, now.day, now.hour, now.minute, now.second)


def _output_extension_for_photo(
    photo: dict,
    source_kind: Literal["original", "preview_2048"],
    config: ResolvedExportConfig,
) -> str:
    raw_name = str(photo.get("filename") or Path(str(photo.get("path") or "photo")).name)
    if config.is_original:
        if source_kind == "preview_2048":
            return ".jpg"
        return Path(raw_name).suffix.lower() or ".jpg"
    return _FORMAT_TO_EXT[config.output_format]


def _resolve_source(
    photo: dict,
    preview_dir: Path,
    allow_offline_preview: bool,
) -> tuple[Literal["original", "preview_2048", "unavailable"], Path | None, str | None]:
    src = Path(str(photo.get("path") or ""))
    if src.exists() and src.is_file():
        return "original", src, None

    if allow_offline_preview:
        pid = int(photo["id"])
        preview_file = preview_dir / f"{pid}.webp"
        if preview_file.exists() and preview_file.is_file():
            return "preview_2048", preview_file, None
        return "unavailable", None, "original_and_preview_missing"

    return "unavailable", None, "original_offline"


def _has_gps(photo: dict) -> bool:
    return photo.get("gps_latitude") is not None and photo.get("gps_longitude") is not None


def build_export_preview(
    photos: list[dict],
    requested_count: int,
    preview_dir: Path,
    options: ExportOptions,
) -> dict:
    """Compute dry-run coverage, output filenames, warnings, and size estimate for an export."""
    config = resolve_export_config(options)
    allocator = FilenameAllocator(collision_policy=config.collision_policy)

    eligible_count = 0
    original_count = 0
    offline_preview_count = 0
    unavailable_count = 0
    skipped_collision_count = 0
    gps_photo_count = 0
    total_source_bytes = 0
    estimated_output_bytes = 0
    items: list[dict] = []

    warnings = list(config.warnings)

    for idx, photo in enumerate(photos, start=1):
        pid = int(photo["id"])
        raw_name = str(photo.get("filename") or Path(str(photo.get("path") or f"photo_{pid}")).name)
        src_kind, src_path, reason = _resolve_source(
            photo, preview_dir, config.allow_offline_preview
        )
        has_gps = _has_gps(photo)

        if src_kind == "unavailable" or src_path is None:
            unavailable_count += 1
            if len(items) < MAX_PREVIEW_ITEMS:
                items.append(
                    {
                        "photo_id": pid,
                        "source_name": raw_name,
                        "output_name": None,
                        "source_kind": "unavailable",
                        "has_gps": has_gps,
                        "status": "skipped",
                        "reason": reason or "unavailable",
                        "source_bytes": 0,
                        "estimated_bytes": 0,
                    }
                )
            continue

        out_ext = _output_extension_for_photo(photo, src_kind, config)
        allocated = allocator.allocate(
            source_filename=raw_name,
            output_ext=out_ext,
            suffix=config.suffix,
            index_fallback=idx,
            keep_original_name=config.keep_original_name,
        )
        if allocated is None:
            skipped_collision_count += 1
            if len(items) < MAX_PREVIEW_ITEMS:
                items.append(
                    {
                        "photo_id": pid,
                        "source_name": raw_name,
                        "output_name": None,
                        "source_kind": src_kind,
                        "has_gps": has_gps,
                        "status": "skipped",
                        "reason": "filename_collision",
                        "source_bytes": 0,
                        "estimated_bytes": 0,
                    }
                )
            continue

        try:
            src_bytes = int(src_path.stat().st_size)
        except OSError:
            src_bytes = int(photo.get("file_size") or 0)

        est_bytes = (
            src_bytes
            if (config.is_original and src_kind == "original")
            else estimate_output_bytes(
                src_bytes,
                photo.get("width"),
                photo.get("height"),
                config,
            )
        )

        eligible_count += 1
        total_source_bytes += src_bytes
        estimated_output_bytes += est_bytes
        if src_kind == "original":
            original_count += 1
        else:
            offline_preview_count += 1
        if has_gps:
            gps_photo_count += 1

        if len(items) < MAX_PREVIEW_ITEMS:
            items.append(
                {
                    "photo_id": pid,
                    "source_name": raw_name,
                    "output_name": allocated,
                    "source_kind": src_kind,
                    "has_gps": has_gps,
                    "status": "ready",
                    "reason": None,
                    "source_bytes": src_bytes,
                    "estimated_bytes": est_bytes,
                }
            )

    locked_or_missing_count = max(0, requested_count - len(photos))
    if locked_or_missing_count > 0:
        warnings.append(
            f"{locked_or_missing_count} requested photo(s) are unavailable or hidden and will not be exported."
        )

    will_preserve_location = gps_photo_count > 0 and config.metadata_mode == "preserve"
    if will_preserve_location:
        warnings.append(
            f"{gps_photo_count} photo(s) include GPS location metadata that will be preserved in the export."
        )

    if unavailable_count > 0 and not config.allow_offline_preview:
        warnings.append(
            f"{unavailable_count} photo(s) are offline. Enable 'Allow 2048px preview fallback' to include cached previews."
        )

    return {
        "preset": config.preset,
        "output_format": config.output_format if not config.is_original else "original",
        "quality": config.quality,
        "max_long_edge": config.max_long_edge,
        "metadata_mode": config.metadata_mode,
        "total_requested": requested_count,
        "eligible_count": eligible_count,
        "original_count": original_count,
        "offline_preview_count": offline_preview_count,
        "unavailable_count": unavailable_count,
        "skipped_collision_count": skipped_collision_count,
        "locked_or_missing_count": locked_or_missing_count,
        "gps_photo_count": gps_photo_count,
        "will_preserve_location": will_preserve_location,
        "total_source_bytes": total_source_bytes,
        "estimated_output_bytes": estimated_output_bytes,
        "warnings": warnings,
        "items": items,
        "items_truncated": len(photos) > MAX_PREVIEW_ITEMS,
    }


@dataclass
class ExportArchiveResult:
    file_path: str
    filename: str
    media_type: str
    completed: int
    skipped: int
    failed: int
    offline_previews: int
    total_bytes: int
    metadata_mode: MetadataMode
    preset: ExportPreset
    output_format: str
    errors: list[dict]


def execute_photo_export(
    photos: list[dict],
    preview_dir: Path,
    options: ExportOptions,
) -> ExportArchiveResult:
    """Build a temporary single image or ZIP archive for the requested export options.

    Caller is responsible for deleting ``result.file_path`` after sending the response.
    """
    config = resolve_export_config(options)
    allocator = FilenameAllocator(collision_policy=config.collision_policy)

    # Plan eligible entries first to know if single-file export applies cleanly.
    planned: list[tuple[dict, Literal["original", "preview_2048"], Path, str]] = []
    skipped = 0
    errors: list[dict] = []

    for idx, photo in enumerate(photos, start=1):
        pid = int(photo["id"])
        raw_name = str(photo.get("filename") or Path(str(photo.get("path") or f"photo_{pid}")).name)
        src_kind, src_path, reason = _resolve_source(
            photo, preview_dir, config.allow_offline_preview
        )
        if src_kind == "unavailable" or src_path is None:
            skipped += 1
            errors.append({"photo_id": pid, "filename": raw_name, "reason": reason or "unavailable"})
            continue

        out_ext = _output_extension_for_photo(photo, src_kind, config)
        out_name = allocator.allocate(
            source_filename=raw_name,
            output_ext=out_ext,
            suffix=config.suffix,
            index_fallback=idx,
            keep_original_name=config.keep_original_name,
        )
        if out_name is None:
            skipped += 1
            errors.append({"photo_id": pid, "filename": raw_name, "reason": "filename_collision"})
            continue

        planned.append((photo, src_kind, src_path, out_name))

    if not planned:
        raise FileNotFoundError("No exportable photos match the selected options.")

    def _render_entry(
        photo: dict, src_kind: Literal["original", "preview_2048"], src_path: Path
    ) -> tuple[bytes, str]:
        if config.is_original and src_kind == "original":
            data = src_path.read_bytes()
            media_type = _RAW_EXT_TO_MEDIA_TYPE.get(
                src_path.suffix.lower(), "application/octet-stream"
            )
            return data, media_type

        pil_img = load_pil_image(src_path)
        if config.is_original and src_kind == "preview_2048":
            # Offline preview fallback for original mode: encode as high-quality JPEG
            buf = io.BytesIO()
            pil_img.save(buf, format="JPEG", quality=92, optimize=True)
            return buf.getvalue(), "image/jpeg"

        data, _ext, media_type = encode_export_image(pil_img, config)
        return data, media_type

    # Single-file response path (e.g., from Lightbox)
    if config.single_file_if_one and len(planned) == 1:
        photo, src_kind, src_path, out_name = planned[0]
        data, media_type = _render_entry(photo, src_kind, src_path)
        if len(data) > MAX_EXPORT_BYTES:
            raise ValueError("Export exceeds maximum allowed size.")
        fd, tmp_path = tempfile.mkstemp(prefix="kwikpic-export-", suffix=Path(out_name).suffix)
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(data)
        except Exception:
            Path(tmp_path).unlink(missing_ok=True)
            raise
        return ExportArchiveResult(
            file_path=tmp_path,
            filename=out_name,
            media_type=media_type,
            completed=1,
            skipped=skipped,
            failed=0,
            offline_previews=1 if src_kind == "preview_2048" else 0,
            total_bytes=len(data),
            metadata_mode=config.metadata_mode,
            preset=config.preset,
            output_format=config.output_format if not config.is_original else "original",
            errors=errors,
        )

    # Multi-file ZIP archive path (stream one photo at a time)
    fd, tmp_zip = tempfile.mkstemp(prefix="kwikpic-export-", suffix=".zip")
    os.close(fd)
    completed = 0
    failed = 0
    offline_previews = 0
    total_bytes = 0

    try:
        with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_STORED) as zf:
            for photo, src_kind, src_path, out_name in planned:
                pid = int(photo["id"])
                try:
                    data, _media_type = _render_entry(photo, src_kind, src_path)
                except Exception as exc:
                    failed += 1
                    errors.append(
                        {"photo_id": pid, "filename": out_name, "reason": str(exc) or "encode_failed"}
                    )
                    continue

                if total_bytes + len(data) > MAX_EXPORT_BYTES:
                    failed += 1
                    errors.append(
                        {
                            "photo_id": pid,
                            "filename": out_name,
                            "reason": "max_export_size_exceeded",
                        }
                    )
                    break

                info = zipfile.ZipInfo(
                    filename=out_name,
                    date_time=_zip_datetime_tuple(photo.get("taken_at")),
                )
                info.compress_type = zipfile.ZIP_STORED
                zf.writestr(info, data)
                completed += 1
                total_bytes += len(data)
                if src_kind == "preview_2048":
                    offline_previews += 1
    except Exception:
        Path(tmp_zip).unlink(missing_ok=True)
        raise

    if completed == 0:
        Path(tmp_zip).unlink(missing_ok=True)
        raise RuntimeError("Failed to export any of the selected photos.")

    zip_filename = "kwikpic-export.zip"
    return ExportArchiveResult(
        file_path=tmp_zip,
        filename=zip_filename,
        media_type="application/zip",
        completed=completed,
        skipped=skipped,
        failed=failed,
        offline_previews=offline_previews,
        total_bytes=total_bytes,
        metadata_mode=config.metadata_mode,
        preset=config.preset,
        output_format=config.output_format if not config.is_original else "original",
        errors=errors,
    )
