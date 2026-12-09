import asyncio
import hashlib
import json
import os
import shutil
import tempfile
import threading
import zipfile
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image

from app.config import settings


@dataclass
class TakeoutImportStatus:
    """Progress snapshot for a Google Takeout import job."""

    status: str = "idle"
    account_label: str = ""
    source_path: str = ""
    dest_path: str = ""
    scanned_files: int = 0
    imported_files: int = 0
    skipped_duplicates: int = 0
    metadata_merged: int = 0
    error: str | None = None
    started_at: str | None = None
    finished_at: str | None = None

    def to_dict(self) -> dict:
        return asdict(self)


def find_sidecar_json(media_path: Path) -> Path | None:
    """Locate Google Takeout JSON sidecar for a media file (handles supplemental-metadata & truncation)."""
    parent = media_path.parent
    name = media_path.name
    stem = media_path.stem
    suffix = media_path.suffix

    candidates = [
        parent / f"{name}.json",
        parent / f"{name}.supplemental-metadata.json",
        parent / f"{stem}.json",
        parent / f"{stem}.supplemental-metadata.json",
    ]
    # Handle Google's "-edited" suffix (e.g. photo-edited.jpg -> photo.jpg.json)
    if stem.endswith("-edited"):
        orig_stem = stem[: -len("-edited")]
        orig_name = f"{orig_stem}{suffix}"
        candidates.extend(
            [
                parent / f"{orig_name}.json",
                parent / f"{orig_name}.supplemental-metadata.json",
            ]
        )

    for cand in candidates:
        if cand.is_file():
            return cand

    # Fallback for truncated sidecar names (Google truncates at ~46 chars)
    prefix = name[:36]
    if len(prefix) >= 8:
        for entry in parent.iterdir():
            if entry.is_file() and entry.suffix.lower() == ".json" and entry.name.startswith(prefix):
                return entry
    return None


def parse_takeout_metadata(json_path: Path) -> dict:
    """Extract timestamp, GPS, description, and favorite flag from a Takeout JSON sidecar."""
    try:
        data = json.loads(json_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}

    taken_ts: float | None = None
    for key in ("photoTakenTime", "creationTime"):
        block = data.get(key)
        if isinstance(block, dict) and block.get("timestamp"):
            try:
                val = float(block["timestamp"])
                if val > 0:
                    taken_ts = val
                    break
            except (TypeError, ValueError):
                pass

    lat: float | None = None
    lon: float | None = None
    alt: float | None = None
    for geo_key in ("geoDataExif", "geoData"):
        geo = data.get(geo_key)
        if isinstance(geo, dict):
            raw_lat = float(geo.get("latitude") or 0.0)
            raw_lon = float(geo.get("longitude") or 0.0)
            raw_alt = float(geo.get("altitude") or 0.0)
            if raw_lat != 0.0 or raw_lon != 0.0:
                lat, lon, alt = raw_lat, raw_lon, raw_alt
                break

    return {
        "taken_ts": taken_ts,
        "latitude": lat,
        "longitude": lon,
        "altitude": alt,
        "favorited": bool(data.get("favorited", False)),
        "description": str(data.get("description") or "").strip(),
    }


def _to_dms_rational(deg: float) -> tuple[tuple[int, int], tuple[int, int], tuple[int, int]]:
    abs_deg = abs(deg)
    d = int(abs_deg)
    m_float = (abs_deg - d) * 60.0
    m = int(m_float)
    s = int(round((m_float - m) * 60.0 * 10000))
    return ((d, 1), (m, 1), (s, 10000))


def apply_metadata_to_file(file_path: Path, meta: dict) -> bool:
    """Write DateTimeOriginal/GPS EXIF (for JPEGs when missing) and set file mtime."""
    if not meta:
        return False
    merged = False
    taken_ts = meta.get("taken_ts")
    lat = meta.get("latitude")
    lon = meta.get("longitude")

    if file_path.suffix.lower() in {".jpg", ".jpeg"} and (taken_ts or (lat is not None and lon is not None)):
        try:
            with Image.open(file_path) as img:
                exif = img.getexif()
                changed = False
                if taken_ts and 0x9003 not in exif and 0x0132 not in exif:
                    dt_str = datetime.fromtimestamp(taken_ts, tz=timezone.utc).strftime(
                        "%Y:%m:%d %H:%M:%S"
                    )
                    exif[0x9003] = dt_str
                    exif[0x9004] = dt_str
                    exif[0x0132] = dt_str
                    changed = True
                if lat is not None and lon is not None and 0x8825 not in exif:
                    gps_ifd = {
                        1: "N" if lat >= 0 else "S",
                        2: _to_dms_rational(lat),
                        3: "E" if lon >= 0 else "W",
                        4: _to_dms_rational(lon),
                    }
                    exif[0x8825] = gps_ifd
                    changed = True
                if changed:
                    img.save(file_path, exif=exif.tobytes(), quality=98)
                    merged = True
        except Exception:
            pass

    if taken_ts:
        try:
            os.utime(file_path, (taken_ts, taken_ts))
            merged = True
        except OSError:
            pass
    return merged


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        while chunk := fh.read(1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


class TakeoutImporter:
    """Imports Google Takeout archives/folders, merges JSON metadata, deduplicates, and triggers indexing."""

    def __init__(self, indexer) -> None:
        self.indexer = indexer
        self._lock = threading.Lock()
        self.status = TakeoutImportStatus()
        self._thread: threading.Thread | None = None
        self._loop: asyncio.AbstractEventLoop | None = None

    def get_status(self) -> dict:
        with self._lock:
            return self.status.to_dict()

    def start_import(
        self,
        source_path: str,
        dest_dir: str,
        account_label: str = "google_photos",
    ) -> dict:
        with self._lock:
            if self.status.status == "running":
                raise RuntimeError("A Google Takeout import is already running.")
            src = Path(source_path).expanduser().resolve()
            if not src.exists():
                raise FileNotFoundError(f"Source path not found: {source_path}")
            clean_label = "".join(
                c if c.isalnum() or c in ("-", "_", ".") else "_"
                for c in (account_label.strip() or "google_photos")
            )
            dest = Path(dest_dir).expanduser().resolve() / clean_label
            dest.mkdir(parents=True, exist_ok=True)
            self.status = TakeoutImportStatus(
                status="running",
                account_label=clean_label,
                source_path=str(src),
                dest_path=str(dest),
                started_at=datetime.now(timezone.utc).isoformat(),
            )
            try:
                self._loop = asyncio.get_running_loop()
            except RuntimeError:
                self._loop = None

        thread = threading.Thread(
            target=self._run_import,
            args=(src, dest),
            daemon=True,
        )
        self._thread = thread
        thread.start()
        return self.get_status()

    def _run_import(self, src: Path, dest: Path) -> None:
        temp_dir: tempfile.TemporaryDirectory | None = None
        try:
            scan_root = src
            if src.is_file() and src.suffix.lower() == ".zip":
                temp_dir = tempfile.TemporaryDirectory(prefix="kwikpic_takeout_")
                with zipfile.ZipFile(src, "r") as zf:
                    zf.extractall(temp_dir.name)
                scan_root = Path(temp_dir.name)
            elif src.is_dir():
                zips = sorted(src.glob("takeout-*.zip"))
                if zips and not any(
                    p.is_file() and p.suffix.lower() in settings.supported_extensions
                    for p in src.rglob("*")
                ):
                    temp_dir = tempfile.TemporaryDirectory(prefix="kwikpic_takeout_")
                    for zpath in zips:
                        with zipfile.ZipFile(zpath, "r") as zf:
                            zf.extractall(temp_dir.name)
                    scan_root = Path(temp_dir.name)

            supported = {ext.lower() for ext in settings.supported_extensions}
            seen_hashes: set[str] = set()
            # Pre-hash any existing files in dest so re-imports are idempotent
            for existing in dest.rglob("*"):
                if existing.is_file() and existing.suffix.lower() in supported:
                    seen_hashes.add(_sha256_file(existing))

            for file_path in sorted(scan_root.rglob("*")):
                if not file_path.is_file() or file_path.suffix.lower() not in supported:
                    continue
                with self._lock:
                    self.status.scanned_files += 1

                file_hash = _sha256_file(file_path)
                if file_hash in seen_hashes:
                    with self._lock:
                        self.status.skipped_duplicates += 1
                    continue
                seen_hashes.add(file_hash)

                sidecar = find_sidecar_json(file_path)
                meta = parse_takeout_metadata(sidecar) if sidecar else {}
                taken_ts = meta.get("taken_ts") or file_path.stat().st_mtime
                dt = datetime.fromtimestamp(taken_ts, tz=timezone.utc)
                target_dir = dest / f"{dt.year:04d}" / f"{dt.month:02d}"
                target_dir.mkdir(parents=True, exist_ok=True)

                target_file = target_dir / file_path.name
                counter = 1
                while target_file.exists():
                    target_file = target_dir / f"{file_path.stem}_{counter}{file_path.suffix}"
                    counter += 1

                shutil.copy2(file_path, target_file)
                merged = apply_metadata_to_file(target_file, meta)

                with self._lock:
                    self.status.imported_files += 1
                    if merged:
                        self.status.metadata_merged += 1

            with self._lock:
                self.status.status = "completed"
                self.status.finished_at = datetime.now(timezone.utc).isoformat()

            if self.status.imported_files > 0 and self._loop is not None:
                try:
                    fut = asyncio.run_coroutine_threadsafe(
                        self.indexer.start_scan(str(dest), source="google_photos"),
                        self._loop,
                    )
                    fut.result(timeout=10)
                except Exception:
                    # Indexer may already be running; user can trigger incremental sync
                    pass
        except Exception as exc:
            with self._lock:
                self.status.status = "failed"
                self.status.error = str(exc) or type(exc).__name__
                self.status.finished_at = datetime.now(timezone.utc).isoformat()
        finally:
            if temp_dir is not None:
                temp_dir.cleanup()
