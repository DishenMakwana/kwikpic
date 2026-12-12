from __future__ import annotations

import asyncio
from dataclasses import asdict, dataclass
from pathlib import Path

from PIL import Image

from app.db import Database
from app.services.clip_engine import ClipEngine
from app.services.image_loader import load_pil_image


@dataclass
class ClipBackfillProgress:
    """Snapshot of the background CLIP semantic embedding backfill job."""

    status: str = "idle"  # idle | running | completed | cancelled | error
    processed: int = 0
    total: int = 0
    embedded_new: int = 0
    errors: int = 0
    message: str | None = None

    def to_dict(self) -> dict:
        return asdict(self)


class ClipBackfillService:
    """Generates missing CLIP embeddings for already-indexed photos in the background."""

    def __init__(
        self,
        db: Database,
        clip_engine: ClipEngine,
        thumb_dir: Path,
        preview_dir: Path,
    ) -> None:
        self.db = db
        self.clip_engine = clip_engine
        self.thumb_dir = thumb_dir
        self.preview_dir = preview_dir
        self.progress = ClipBackfillProgress()
        self._task: asyncio.Task | None = None
        self._cancel_event = asyncio.Event()

    @property
    def is_running(self) -> bool:
        return self._task is not None and not self._task.done()

    def status_dict(self) -> dict:
        stats = self.db.get_clip_index_stats()
        return {
            **stats,
            "model_id": self.clip_engine.model_id,
            "provider": self.clip_engine.provider,
            "backfill": self.progress.to_dict(),
        }

    def start(self) -> dict:
        if self.is_running:
            return self.status_dict()
        self._cancel_event.clear()
        self._task = asyncio.create_task(self._run())
        return self.status_dict()

    def cancel(self) -> dict:
        if self.is_running:
            self._cancel_event.set()
        return self.status_dict()

    def _load_best_image(self, photo_id: int, raw_path: str) -> Image.Image:
        thumb = self.thumb_dir / f"{photo_id}.jpg"
        if thumb.exists():
            with Image.open(thumb) as img:
                return img.convert("RGB")
        preview = self.preview_dir / f"{photo_id}.webp"
        if preview.exists():
            with Image.open(preview) as img:
                return img.convert("RGB")
        return load_pil_image(Path(raw_path))

    async def _run(self) -> None:
        try:
            stats = await asyncio.to_thread(self.db.get_clip_index_stats)
            pending_total = int(stats.get("pending_photos", 0))
            self.progress = ClipBackfillProgress(
                status="running",
                processed=0,
                total=pending_total,
                embedded_new=0,
                errors=0,
                message="Loading CLIP model...",
            )
            await asyncio.to_thread(self.clip_engine.ensure_loaded)
            self.progress.message = f"Indexing {pending_total} photos..."

            if pending_total == 0:
                self.progress.status = "completed"
                self.progress.message = "All photos already have semantic embeddings."
                return

            while not self._cancel_event.is_set():
                batch = await asyncio.to_thread(
                    self.db.get_photos_missing_embeddings, 100
                )
                if not batch:
                    break

                def _process_one(row: dict) -> bool:
                    pid = int(row["id"])
                    try:
                        img = self._load_best_image(pid, str(row["path"]))
                        vec = self.clip_engine.encode_image(img)
                        self.db.upsert_photo_embedding(
                            pid,
                            vec,
                            self.clip_engine.model_id,
                            invalidate_cache=False,
                        )
                        return True
                    except Exception:
                        return False

                for row in batch:
                    if self._cancel_event.is_set():
                        break
                    ok = await asyncio.to_thread(_process_one, row)
                    self.progress.processed += 1
                    if ok:
                        self.progress.embedded_new += 1
                    else:
                        self.progress.errors += 1
                    if self.progress.processed % 20 == 0:
                        self.db.invalidate_clip_cache()
                        self.progress.message = (
                            f"Embedded {self.progress.embedded_new}/{self.progress.total} photos..."
                        )
                        await asyncio.sleep(0)

                self.db.invalidate_clip_cache()

            if self._cancel_event.is_set():
                self.progress.status = "cancelled"
                self.progress.message = (
                    f"Paused at {self.progress.processed}/{self.progress.total} "
                    f"({self.progress.embedded_new} indexed)."
                )
            else:
                self.progress.status = "completed"
                self.progress.message = (
                    f"Indexed {self.progress.embedded_new} photos"
                    + (
                        f" ({self.progress.errors} failed)."
                        if self.progress.errors
                        else "."
                    )
                )
        except Exception as exc:
            self.progress.status = "error"
            self.progress.message = str(exc)
