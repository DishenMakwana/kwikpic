import io
import math
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from PIL import Image, ImageCms, ImageOps
from pillow_heif import register_heif_opener

register_heif_opener()

_EXIF_IFD_TAG = 0x8769
_GPS_IFD_TAG = 0x8825

_EXIF_DATETIME_ORIGINAL = 36867
_EXIF_DATETIME_DIGITIZED = 36868
_EXIF_DATETIME = 306
_EXIF_MAKE = 271
_EXIF_MODEL = 272
_EXIF_ORIENTATION = 274
_EXIF_X_RESOLUTION = 282
_EXIF_Y_RESOLUTION = 283
_EXIF_SOFTWARE = 305
_EXIF_ARTIST = 315
_EXIF_COPYRIGHT = 33432
_EXIF_DESCRIPTION = 270
_EXIF_OFFSET_TIME_ORIG = 36881
_EXIF_OFFSET_TIME = 36880
_EXIF_SUBSEC_TIME_ORIG = 37521
_EXIF_SUBSEC_TIME_DIG = 37522

_EXIF_EXPOSURE_TIME = 33434
_EXIF_F_NUMBER = 33437
_EXIF_ISO = 34855
_EXIF_FLASH = 37385
_EXIF_FOCAL_LENGTH = 37386
_EXIF_COLOR_SPACE = 40961
_EXIF_WHITE_BALANCE = 41987
_EXIF_FOCAL_LENGTH_35MM = 41989
_EXIF_LENS_MAKE = 42035
_EXIF_LENS_MODEL = 42036

_GPS_LAT_REF = 1
_GPS_LAT = 2
_GPS_LON_REF = 3
_GPS_LON = 4
_GPS_ALT_REF = 5
_GPS_ALT = 6


def _clean_str(value: object) -> str | None:
    if isinstance(value, bytes):
        try:
            value = value.decode("utf-8", errors="ignore")
        except Exception:
            return None
    if not isinstance(value, str):
        return None
    cleaned = value.strip().replace("\x00", "")
    return cleaned or None


def _to_float(value: object) -> float | None:
    if value is None:
        return None
    try:
        if isinstance(value, tuple) and len(value) == 2 and value[1] != 0:
            num = float(value[0]) / float(value[1])
        else:
            num = float(value)
        return None if math.isnan(num) or math.isinf(num) else num
    except Exception:
        return None


def _to_int(value: object) -> int | None:
    if value is None:
        return None
    if isinstance(value, (list, tuple)) and value:
        value = value[0]
    try:
        return int(round(float(value)))
    except Exception:
        return None


def _format_exposure(value: object) -> str | None:
    sec = _to_float(value)
    if sec is None or sec <= 0:
        return None
    if sec < 1:
        denom = int(round(1.0 / sec))
        return f"1/{denom}" if denom > 0 else f"{sec:.4f}"
    if sec.is_integer():
        return f"{int(sec)}s"
    return f"{sec:.2f}s"


def _dms_to_decimal(dms: object, ref: object) -> float | None:
    if not isinstance(dms, (list, tuple)) or len(dms) != 3:
        return None
    d = _to_float(dms[0])
    m = _to_float(dms[1])
    s = _to_float(dms[2])
    if d is None or m is None or s is None:
        return None
    dec = d + m / 60.0 + s / 3600.0
    ref_str = _clean_str(ref)
    if ref_str and ref_str.upper() in ("S", "W"):
        dec = -abs(dec)
    return round(dec, 7)


def _parse_exif_timestamp(value: object) -> datetime | None:
    cleaned = _clean_str(value)
    if not cleaned:
        return None
    for fmt in ("%Y:%m:%d %H:%M:%S", "%Y-%m-%d %H:%M:%S", "%Y:%m:%d %H:%M"):
        try:
            return datetime.strptime(cleaned, fmt)
        except ValueError:
            continue
    return None


def _parse_offset_tz(offset_str: str | None) -> timezone | None:
    if not offset_str or len(offset_str) < 5:
        return None
    sign = 1 if offset_str[0] == "+" else -1 if offset_str[0] == "-" else 0
    if sign == 0:
        return None
    parts = offset_str[1:].split(":")
    try:
        hours = int(parts[0])
        minutes = int(parts[1]) if len(parts) > 1 else 0
        return timezone(timedelta(hours=sign * hours, minutes=sign * minutes))
    except ValueError:
        return None


def extract_photo_metadata(
    pil_img: Image.Image, file_path: Path, mtime: float
) -> dict:
    """Extract all 4 EXIF/image metadata categories, returning None for missing fields."""
    meta: dict = {
        "taken_at": datetime.fromtimestamp(mtime, tz=timezone.utc).astimezone(),
        "file_size": 0,
        "camera_make": None,
        "camera_model": None,
        "format": (pil_img.format or file_path.suffix.lstrip(".")).upper() or None,
        # Category 1: Camera & Lens
        "lens_make": None,
        "lens_model": None,
        "focal_length": None,
        "focal_length_35mm": None,
        "f_number": None,
        "exposure_time": None,
        "iso": None,
        "flash": None,
        "white_balance": None,
        # Category 2: GPS Location
        "gps_latitude": None,
        "gps_longitude": None,
        "gps_altitude": None,
        # Category 3: Timezone, Author & Software
        "offset_time": None,
        "software": None,
        "artist": None,
        "copyright": None,
        "description": None,
        # Category 4: Color & Image Properties
        "color_space": None,
        "dpi_x": None,
        "dpi_y": None,
        "orientation": getattr(pil_img, "_kwikpic_raw_orientation", None),
    }

    try:
        meta["file_size"] = int(file_path.stat().st_size)
    except OSError:
        pass

    raw_info: dict = getattr(pil_img, "_kwikpic_raw_info", None) or pil_img.info or {}
    dpi = raw_info.get("dpi")
    if isinstance(dpi, (list, tuple)) and len(dpi) == 2:
        dx = _to_float(dpi[0])
        dy = _to_float(dpi[1])
        if dx and dx > 0:
            meta["dpi_x"] = round(dx, 2)
        if dy and dy > 0:
            meta["dpi_y"] = round(dy, 2)

    icc_bytes = raw_info.get("icc_profile")
    if isinstance(icc_bytes, (bytes, bytearray)) and icc_bytes:
        try:
            profile = ImageCms.ImageCmsProfile(io.BytesIO(icc_bytes))
            desc = _clean_str(profile.profile.profile_description)
            if desc:
                meta["color_space"] = desc
        except Exception:
            pass

    try:
        exif = getattr(pil_img, "_kwikpic_raw_exif", None) or pil_img.getexif()
        if exif:
            meta["camera_make"] = _clean_str(exif.get(_EXIF_MAKE))
            meta["camera_model"] = _clean_str(exif.get(_EXIF_MODEL))
            meta["software"] = _clean_str(exif.get(_EXIF_SOFTWARE))
            meta["artist"] = _clean_str(exif.get(_EXIF_ARTIST))
            meta["copyright"] = _clean_str(exif.get(_EXIF_COPYRIGHT))
            meta["description"] = _clean_str(exif.get(_EXIF_DESCRIPTION))

            if meta["orientation"] is None:
                meta["orientation"] = _to_int(exif.get(_EXIF_ORIENTATION))

            if meta["dpi_x"] is None:
                xr = _to_float(exif.get(_EXIF_X_RESOLUTION))
                if xr and xr > 0:
                    meta["dpi_x"] = round(xr, 2)
            if meta["dpi_y"] is None:
                yr = _to_float(exif.get(_EXIF_Y_RESOLUTION))
                if yr and yr > 0:
                    meta["dpi_y"] = round(yr, 2)

            exif_ifd = exif.get_ifd(_EXIF_IFD_TAG) if hasattr(exif, "get_ifd") else {}
            if exif_ifd:
                meta["lens_make"] = _clean_str(exif_ifd.get(_EXIF_LENS_MAKE))
                meta["lens_model"] = _clean_str(exif_ifd.get(_EXIF_LENS_MODEL))

                fl = _to_float(exif_ifd.get(_EXIF_FOCAL_LENGTH))
                if fl is not None:
                    meta["focal_length"] = round(fl, 2)
                meta["focal_length_35mm"] = _to_int(exif_ifd.get(_EXIF_FOCAL_LENGTH_35MM))

                fn = _to_float(exif_ifd.get(_EXIF_F_NUMBER))
                if fn is not None:
                    meta["f_number"] = round(fn, 2)
                meta["exposure_time"] = _format_exposure(exif_ifd.get(_EXIF_EXPOSURE_TIME))
                meta["iso"] = _to_int(exif_ifd.get(_EXIF_ISO))

                flash_val = _to_int(exif_ifd.get(_EXIF_FLASH))
                if flash_val is not None:
                    meta["flash"] = "Fired" if (flash_val & 1) else "No Flash"

                wb_val = _to_int(exif_ifd.get(_EXIF_WHITE_BALANCE))
                if wb_val is not None:
                    meta["white_balance"] = "Auto" if wb_val == 0 else "Manual"

                meta["offset_time"] = _clean_str(
                    exif_ifd.get(_EXIF_OFFSET_TIME_ORIG) or exif_ifd.get(_EXIF_OFFSET_TIME)
                )

                if meta["color_space"] is None:
                    cs_val = _to_int(exif_ifd.get(_EXIF_COLOR_SPACE))
                    if cs_val == 1:
                        meta["color_space"] = "sRGB"
                    elif cs_val == 65535:
                        meta["color_space"] = "Uncalibrated"

            for candidate, subsec_tag in (
                (
                    exif_ifd.get(_EXIF_DATETIME_ORIGINAL) if exif_ifd else None,
                    _EXIF_SUBSEC_TIME_ORIG,
                ),
                (
                    exif_ifd.get(_EXIF_DATETIME_DIGITIZED) if exif_ifd else None,
                    _EXIF_SUBSEC_TIME_DIG,
                ),
                (exif.get(_EXIF_DATETIME), None),
            ):
                parsed = _parse_exif_timestamp(candidate)
                if parsed is not None:
                    if subsec_tag and exif_ifd:
                        subsec_str = _clean_str(exif_ifd.get(subsec_tag))
                        if subsec_str and subsec_str.isdigit():
                            micros = int(subsec_str[:6].ljust(6, "0"))
                            parsed = parsed.replace(microsecond=micros)
                    tz = _parse_offset_tz(meta["offset_time"])
                    if tz is not None:
                        parsed = parsed.replace(tzinfo=tz)
                    else:
                        parsed = parsed.astimezone()
                    meta["taken_at"] = parsed
                    break

            gps_ifd = exif.get_ifd(_GPS_IFD_TAG) if hasattr(exif, "get_ifd") else {}
            if gps_ifd:
                meta["gps_latitude"] = _dms_to_decimal(
                    gps_ifd.get(_GPS_LAT), gps_ifd.get(_GPS_LAT_REF)
                )
                meta["gps_longitude"] = _dms_to_decimal(
                    gps_ifd.get(_GPS_LON), gps_ifd.get(_GPS_LON_REF)
                )
                alt = _to_float(gps_ifd.get(_GPS_ALT))
                if alt is not None:
                    alt_ref = _to_int(gps_ifd.get(_GPS_ALT_REF))
                    if alt_ref == 1:
                        alt = -abs(alt)
                    meta["gps_altitude"] = round(alt, 2)
    except Exception:
        pass

    return meta


def _decode_dng_with_sips(source: Path | bytes) -> Image.Image:
    """Decode a .dng (RAW/ProRAW) image to an RGB PIL Image using macOS sips."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_dir = Path(tmpdir)
        out_jpg = tmp_dir / "converted.jpg"
        if isinstance(source, (bytes, bytearray)):
            in_dng = tmp_dir / "input.dng"
            in_dng.write_bytes(bytes(source))
        else:
            in_dng = source

        proc = subprocess.run(
            [
                "sips",
                "-s",
                "format",
                "jpeg",
                "-s",
                "formatOptions",
                "92",
                str(in_dng),
                "--out",
                str(out_jpg),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0 or not out_jpg.exists():
            raise RuntimeError(
                f"sips failed to decode DNG: {proc.stderr.strip() or proc.stdout.strip()}"
            )
        decoded = Image.open(out_jpg)
        decoded.load()
        return decoded


def _looks_like_dng_bytes(raw: bytes) -> bool:
    """Heuristic check for TIFF/DNG bytes when loaded from an uploaded buffer."""
    # DNG is TIFF-based (II*\x00 or MM\x00*) containing the DNGVersion tag (0xC612)
    is_tiff = raw[:4] in (b"II*\x00", b"MM\x00*")
    return is_tiff and b"\x12\xc6" in raw[:4096] or (is_tiff and b"\xc6\x12" in raw[:4096])


def load_pil_image(source: Path | bytes) -> Image.Image:
    """Load an image from disk or bytes, preserving raw EXIF/info before RGB transpose."""
    is_dng = (
        isinstance(source, Path) and source.suffix.lower() == ".dng"
    ) or (
        isinstance(source, (bytes, bytearray)) and _looks_like_dng_bytes(bytes(source))
    )

    if is_dng and sys.platform == "darwin":
        img = _decode_dng_with_sips(source)
        img_format = "DNG"
    elif isinstance(source, (bytes, bytearray)):
        img = Image.open(io.BytesIO(source))
        img_format = img.format
    else:
        img = Image.open(source)
        img_format = img.format
    raw_info = dict(img.info)
    try:
        raw_exif = img.getexif()
        raw_orientation = _to_int(raw_exif.get(_EXIF_ORIENTATION)) if raw_exif else None
    except Exception:
        raw_exif = None
        raw_orientation = None

    img = ImageOps.exif_transpose(img)
    if img.mode != "RGB":
        img = img.convert("RGB")
    if not img.format and img_format:
        img.format = img_format

    img._kwikpic_raw_exif = raw_exif  # type: ignore[attr-defined]
    img._kwikpic_raw_orientation = raw_orientation  # type: ignore[attr-defined]
    img._kwikpic_raw_info = raw_info  # type: ignore[attr-defined]
    return img


def pil_to_bgr(img: Image.Image) -> np.ndarray:
    """Convert an RGB PIL Image to a BGR NumPy array for InsightFace/OpenCV."""
    rgb = np.asarray(img, dtype=np.uint8)
    return rgb[:, :, ::-1].copy()


def save_thumbnail(img: Image.Image, dest: Path, max_size: int = 480) -> None:
    """Save a JPEG thumbnail preserving aspect ratio."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    thumb = img.copy()
    thumb.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
    thumb.save(dest, format="JPEG", quality=85, optimize=True)


def save_smart_preview(
    img: Image.Image, dest: Path, max_size: int = 2048, quality: int = 85
) -> None:
    """Save a local 2048px WebP smart preview for offline viewing & fallback downloads."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    preview = img.copy()
    preview.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
    preview.save(dest, format="WEBP", quality=quality, method=4)


def save_face_avatar(
    img: Image.Image, bbox: list[float], dest: Path, size: int = 320
) -> None:
    """Crop a padded square portrait around a detected face bbox and save as JPEG."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    w, h = img.size
    x1, y1, x2, y2 = bbox
    bw = max(1.0, x2 - x1)
    bh = max(1.0, y2 - y1)
    cx = (x1 + x2) / 2.0
    cy = (y1 + y2) / 2.0
    half = max(bw, bh) * 0.85

    left = max(0, int(round(cx - half)))
    top = max(0, int(round(cy - half)))
    right = min(w, int(round(cx + half)))
    bottom = min(h, int(round(cy + half)))
    if right <= left or bottom <= top:
        crop = img.copy()
    else:
        crop = img.crop((left, top, right, bottom))

    avatar = ImageOps.fit(crop, (size, size), method=Image.Resampling.LANCZOS)
    avatar.save(dest, format="JPEG", quality=90, optimize=True)


def save_group_avatar(avatar_paths: list[Path], dest: Path, size: int = 320) -> None:
    """Create a split/grid square JPEG avatar from 2-9 member avatar images."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    imgs: list[Image.Image] = []
    for p in avatar_paths[:9]:
        if p.exists():
            imgs.append(load_pil_image(p))
    if not imgs:
        return
    if len(imgs) == 1:
        ImageOps.fit(imgs[0], (size, size), method=Image.Resampling.LANCZOS).save(
            dest, format="JPEG", quality=90, optimize=True
        )
        return

    canvas = Image.new("RGB", (size, size), color=(24, 24, 27))
    gap = 2
    if len(imgs) == 2:
        cols, rows = 2, 1
    elif len(imgs) <= 4:
        cols, rows = 2, 2
    elif len(imgs) <= 6:
        cols, rows = 3, 2
    else:
        cols, rows = 3, 3

    cell_w = (size - gap * (cols - 1)) // cols
    cell_h = (size - gap * (rows - 1)) // rows
    for idx, img in enumerate(imgs[: cols * rows]):
        r, c = divmod(idx, cols)
        px = c * (cell_w + gap)
        py = r * (cell_h + gap)
        w = size - px if c == cols - 1 else cell_w
        h = size - py if r == rows - 1 else cell_h
        tile = ImageOps.fit(img, (w, h), method=Image.Resampling.LANCZOS)
        canvas.paste(tile, (px, py))

    canvas.save(dest, format="JPEG", quality=90, optimize=True)


def encode_jpeg_bytes(img: Image.Image, quality: int = 92) -> bytes:
    """Encode a PIL Image as JPEG bytes (used to serve HEIC images to browsers)."""
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality)
    return buf.getvalue()
