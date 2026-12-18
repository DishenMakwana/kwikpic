from __future__ import annotations

import threading
import time
from pathlib import Path

from app.db import Database
from app.services.utilities import classify_photo_utility


class UtilitiesBackfillService:
    """Background worker that classifies screenshots, documents, blurry shots and runs local OCR."""

    def __init__(self, db: Database, thumb_dir: Path, preview_dir: Path) -> None:
        self.db = db
        self.thumb_dir = thumb_dir
        self.preview_dir = preview_dir
        self._lock = threading.Lock()
        self._cancel_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._state: dict = {
            "status": "idle",
            "processed": 0,
            "total": 0,
            "whatsapp": 0,
            "screenshots": 0,
            "documents": 0,
            "blurry": 0,
            "ocr_found": 0,
            "error": None,
            "started_at": None,
            "finished_at": None,
        }

    def status_dict(self) -> dict:
        with self._lock:
            return dict(self._state)

    def cancel(self) -> dict:
        self._cancel_event.set()
        return self.status_dict()

    def start(self, force: bool = False) -> dict:
        with self._lock:
            if self._state["status"] == "running":
                return dict(self._state)
            self._cancel_event.clear()
            total = self.db.count_photos_for_utilities_scan(force=force)
            self._state = {
                "status": "running" if total > 0 else "completed",
                "processed": 0,
                "total": total,
                "whatsapp": 0,
                "screenshots": 0,
                "documents": 0,
                "blurry": 0,
                "ocr_found": 0,
                "error": None,
                "started_at": time.time(),
                "finished_at": None if total > 0 else time.time(),
            }
            if total == 0:
                return dict(self._state)
            self._thread = threading.Thread(
                target=self._run,
                args=(force,),
                daemon=True,
                name="kwikpic-utilities-backfill",
            )
            self._thread.start()
            return dict(self._state)

    def _resolve_image_path(self, photo: dict) -> Path | None:
        pid = int(photo["id"])
        preview = self.preview_dir / f"{pid}.webp"
        if preview.exists() and preview.is_file():
            return preview
        orig = Path(str(photo.get("path") or ""))
        if orig.exists() and orig.is_file():
            return orig
        thumb = self.thumb_dir / f"{pid}.jpg"
        if thumb.exists() and thumb.is_file():
            return thumb
        return None

    def _run(self, force: bool) -> None:
        last_id = 0
        try:
            while not self._cancel_event.is_set():
                batch = self.db.get_photos_for_utilities_scan(
                    force=force, limit=100, last_id=last_id
                )
                if not batch:
                    break
                for photo in batch:
                    if self._cancel_event.is_set():
                        break
                    pid = int(photo["id"])
                    last_id = pid
                    img_path = self._resolve_image_path(photo)
                    category, blur_score, text, conf = classify_photo_utility(
                        photo, img_path
                    )
                    self.db.upsert_photo_utility_and_ocr(
                        photo_id=pid,
                        category=category,
                        blur_score=blur_score,
                        extracted_text=text,
                        confidence=conf,
                    )
                    with self._lock:
                        self._state["processed"] += 1
                        if category == "whatsapp":
                            self._state["whatsapp"] += 1
                        elif category == "screenshot":
                            self._state["screenshots"] += 1
                        elif category == "document":
                            self._state["documents"] += 1
                        elif category == "blurry":
                            self._state["blurry"] += 1
                        if text.strip():
                            self._state["ocr_found"] += 1
            with self._lock:
                self._state["status"] = (
                    "cancelled" if self._cancel_event.is_set() else "completed"
                )
                self._state["finished_at"] = time.time()
        except Exception as exc:
            with self._lock:
                self._state["status"] = "error"
                self._state["error"] = str(exc)
                self._state["finished_at"] = time.time()
