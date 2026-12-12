import asyncio
import json
import os
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import AsyncIterator

import numpy as np

from app.config import settings
from app.db import Database
from app.services.clip_engine import ClipEngine
from app.services.face_engine import (
    FaceEngine,
    compute_face_blur_score,
    compute_pose_metrics,
)
from app.services.image_loader import (
    extract_photo_metadata,
    load_pil_image,
    pil_to_bgr,
    save_smart_preview,
    save_thumbnail,
)


@dataclass
class ScanProgress:
    """Snapshot of the current or most recent folder indexing job."""

    status: str = "idle"  # idle | running | completed | cancelled | error
    folder_path: str | None = None
    processed: int = 0
    total: int = 0
    indexed_new: int = 0
    skipped: int = 0
    faces_found: int = 0
    errors: int = 0
    current_file: str | None = None
    message: str | None = None
    source: str = "local"

    def to_dict(self) -> dict:
        return asdict(self)


class FolderIndexer:
    """Manages incremental N-parallel recursive folder scanning and SSE progress."""

    def __init__(
        self,
        db: Database,
        engine: FaceEngine,
        thumb_dir: Path,
        preview_dir: Path | None = None,
        clip_engine: ClipEngine | None = None,
    ) -> None:
        self.db = db
        self.engine = engine
        self.clip_engine = clip_engine
        self.thumb_dir = thumb_dir
        self.preview_dir = preview_dir or (thumb_dir.parent / "previews")
        self.progress = ScanProgress()
        self._subscribers: set[asyncio.Queue[dict]] = set()
        self._task: asyncio.Task | None = None
        self._cancel_event = asyncio.Event()

    @property
    def is_running(self) -> bool:
        return self._task is not None and not self._task.done()

    def subscribe(self) -> asyncio.Queue[dict]:
        q: asyncio.Queue[dict] = asyncio.Queue(maxsize=100)
        self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[dict]) -> None:
        self._subscribers.discard(q)

    def _emit(self) -> None:
        payload = self.progress.to_dict()
        for q in list(self._subscribers):
            if q.full():
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                q.put_nowait(payload)
            except asyncio.QueueFull:
                pass

    async def start_scan(
        self,
        folder_path: str,
        force: bool = False,
        concurrency: int | None = None,
        source: str = "local",
    ) -> ScanProgress:
        target = Path(folder_path).expanduser().resolve()
        if not target.exists() or not target.is_dir():
            raise ValueError(f"Folder does not exist or is not a directory: {folder_path}")

        if self.is_running:
            return self.progress

        batch_size = max(1, min(int(concurrency or settings.sync_concurrency), 16))
        self._cancel_event.clear()
        self.progress = ScanProgress(
            status="running",
            folder_path=str(target),
            message="Discovering photos...",
            source=source,
        )
        self._emit()
        self._task = asyncio.create_task(
            self._run_scan(target, force=force, batch_size=batch_size)
        )
        return self.progress

    def cancel_scan(self) -> ScanProgress:
        if self.is_running:
            self._cancel_event.set()
            self.progress.message = "Stopping scan..."
            self._emit()
        return self.progress

    async def start_preview_backfill(
        self,
        folder_id: int | None = None,
        concurrency: int | None = None,
    ) -> ScanProgress:
        if self.is_running:
            return self.progress

        batch_size = max(1, min(int(concurrency or settings.sync_concurrency), 16))
        self._cancel_event.clear()
        self.progress = ScanProgress(
            status="running",
            folder_path=None,
            message="Checking for missing smart previews...",
        )
        self._emit()
        self._task = asyncio.create_task(
            self._run_preview_backfill(folder_id=folder_id, batch_size=batch_size)
        )
        return self.progress

    async def _run_preview_backfill(
        self,
        folder_id: int | None = None,
        batch_size: int = 4,
    ) -> None:
        try:
            self.preview_dir.mkdir(parents=True, exist_ok=True)
            photos = await asyncio.to_thread(
                self.db.get_photos_for_preview_backfill, folder_id
            )
            self.progress.total = len(photos)
            self._emit()

            pending: list[dict] = []
            offline_missing = 0
            for photo in photos:
                pid = int(photo["id"])
                preview_path = self.preview_dir / f"{pid}.webp"
                if preview_path.exists():
                    self.progress.skipped += 1
                    self.progress.processed += 1
                    continue
                if not Path(photo["path"]).exists():
                    offline_missing += 1
                    self.progress.errors += 1
                    self.progress.processed += 1
                    continue
                pending.append(photo)

            if self.progress.skipped > 0 or offline_missing > 0:
                self._emit()

            def _build_one(photo: dict) -> None:
                src = Path(photo["path"])
                dest = self.preview_dir / f"{int(photo['id'])}.webp"
                pil_img = load_pil_image(src)
                save_smart_preview(
                    pil_img,
                    dest,
                    settings.preview_max_size,
                    settings.preview_webp_quality,
                )

            for idx in range(0, len(pending), batch_size):
                if self._cancel_event.is_set():
                    self.progress.status = "cancelled"
                    self.progress.current_file = None
                    self.progress.message = (
                        f"Preview generation cancelled at {self.progress.processed}/{self.progress.total} "
                        f"({self.progress.indexed_new} generated, {self.progress.skipped} existing)."
                    )
                    self._emit()
                    return

                chunk = pending[idx : idx + batch_size]
                self.progress.current_file = (
                    f"{chunk[0]['filename']} (+{len(chunk) - 1})"
                    if len(chunk) > 1
                    else chunk[0]["filename"]
                )
                self._emit()

                results = await asyncio.gather(
                    *(asyncio.to_thread(_build_one, p) for p in chunk),
                    return_exceptions=True,
                )
                for res in results:
                    if isinstance(res, Exception):
                        self.progress.errors += 1
                    else:
                        self.progress.indexed_new += 1
                    self.progress.processed += 1

                self._emit()
                await asyncio.sleep(0)

            self.progress.status = "completed"
            self.progress.current_file = None
            self.progress.message = (
                f"Smart Previews ready: {self.progress.indexed_new} generated, "
                f"{self.progress.skipped} already existed"
                + (f", {offline_missing} offline/unreachable." if offline_missing else ".")
            )
            self._emit()
        except Exception as exc:
            self.progress.status = "error"
            self.progress.message = str(exc)
            self._emit()

    async def _run_scan(
        self, target: Path, force: bool = False, batch_size: int = 4
    ) -> None:
        try:
            folder_id = await asyncio.to_thread(
                self.db.get_or_create_synced_folder, str(target)
            )
            files, existing = await asyncio.gather(
                asyncio.to_thread(self._discover_files, target),
                asyncio.to_thread(self.db.get_all_photo_mtimes),
            )
            self.progress.total = len(files)
            self.progress.message = f"Scanning {len(files)} photos ({batch_size} parallel)..."
            self._emit()

            seen_paths: set[str] = set()
            pending: list[tuple[Path, float]] = []

            for file_path in files:
                path_str = str(file_path)
                seen_paths.add(path_str)
                try:
                    mtime = file_path.stat().st_mtime
                except OSError:
                    self.progress.errors += 1
                    self.progress.processed += 1
                    continue

                if (
                    not force
                    and path_str in existing
                    and abs(existing[path_str][1] - mtime) < 1e-6
                ):
                    photo_id = existing[path_str][0]
                    if (
                        (self.thumb_dir / f"{photo_id}.jpg").exists()
                        and (self.preview_dir / f"{photo_id}.webp").exists()
                    ):
                        self.progress.skipped += 1
                        self.progress.processed += 1
                        continue

                pending.append((file_path, mtime))

            if self.progress.skipped > 0:
                self._emit()

            if pending:
                # Ensure InsightFace model is initialized once before concurrent workers start
                await asyncio.to_thread(self.engine.load)

            for idx in range(0, len(pending), batch_size):
                if self._cancel_event.is_set():
                    await asyncio.to_thread(
                        self.db.update_synced_folder_counts, folder_id
                    )
                    self.progress.status = "cancelled"
                    self.progress.current_file = None
                    self.progress.message = (
                        f"Cancelled at {self.progress.processed}/{self.progress.total} "
                        f"({self.progress.indexed_new} indexed, {self.progress.skipped} unchanged)."
                    )
                    self._emit()
                    return

                chunk = pending[idx : idx + batch_size]
                self.progress.current_file = (
                    f"{chunk[0][0].name} (+{len(chunk) - 1})"
                    if len(chunk) > 1
                    else chunk[0][0].name
                )
                self._emit()

                results = await asyncio.gather(
                    *(
                        asyncio.to_thread(self._prepare_photo, fp, mtime)
                        for fp, mtime in chunk
                    ),
                    return_exceptions=True,
                )

                valid_items: list[dict] = []
                for res in results:
                    if isinstance(res, Exception):
                        self.progress.errors += 1
                        self.progress.processed += 1
                    else:
                        valid_items.append(res)

                if valid_items:
                    photo_ids = await asyncio.to_thread(
                        self.db.batch_upsert_photo_faces, valid_items, folder_id
                    )
                    await asyncio.to_thread(
                        self._precompute_people_matches_for_photos, photo_ids
                    )
                    if self.clip_engine is not None and self.clip_engine.is_available_locally:
                        def _embed_clip_batch() -> None:
                            for pid, item in zip(photo_ids, valid_items):
                                try:
                                    vec = self.clip_engine.encode_image(item["pil_img"])
                                    self.db.upsert_photo_embedding(
                                        pid,
                                        vec,
                                        self.clip_engine.model_id,
                                        invalidate_cache=False,
                                    )
                                except Exception:
                                    pass
                            self.db.invalidate_clip_cache()

                        await asyncio.to_thread(_embed_clip_batch)
                    await asyncio.gather(
                        *(
                            asyncio.to_thread(
                                save_thumbnail,
                                item["pil_img"],
                                self.thumb_dir / f"{pid}.jpg",
                                settings.thumbnail_max_size,
                            )
                            for pid, item in zip(photo_ids, valid_items)
                        ),
                        *(
                            asyncio.to_thread(
                                save_smart_preview,
                                item["pil_img"],
                                self.preview_dir / f"{pid}.webp",
                                settings.preview_max_size,
                                settings.preview_webp_quality,
                            )
                            for pid, item in zip(photo_ids, valid_items)
                        ),
                    )
                    for item in valid_items:
                        self.progress.indexed_new += 1
                        self.progress.faces_found += len(item["faces"])
                        self.progress.processed += 1

                self._emit()
                await asyncio.sleep(0)

            # Prune photos that were deleted from the scanned folder
            stale_ids = [
                pid
                for p, (pid, _) in existing.items()
                if p.startswith(str(target) + os.sep) and p not in seen_paths
            ]
            if stale_ids:
                await asyncio.to_thread(self.db.delete_photos_by_ids, stale_ids)
                for pid in stale_ids:
                    thumb = self.thumb_dir / f"{pid}.jpg"
                    if thumb.exists():
                        thumb.unlink(missing_ok=True)
                    preview = self.preview_dir / f"{pid}.webp"
                    if preview.exists():
                        preview.unlink(missing_ok=True)

            await asyncio.to_thread(
                self.db.update_synced_folder_counts, folder_id
            )
            self.progress.status = "completed"
            self.progress.current_file = None
            self.progress.message = (
                f"Done: {self.progress.indexed_new} indexed, "
                f"{self.progress.skipped} unchanged, "
                f"{self.progress.faces_found} faces found."
            )
            self._emit()
        except Exception as exc:
            self.progress.status = "error"
            self.progress.message = str(exc)
            self._emit()

    def _discover_files(self, target: Path) -> list[Path]:
        exts = set(settings.supported_extensions)
        discovered: list[Path] = []
        for root, dirs, files in os.walk(target):
            dirs[:] = [d for d in dirs if not d.startswith(".")]
            for name in sorted(files):
                if name.startswith("."):
                    continue
                p = Path(root) / name
                if p.suffix.lower() in exts:
                    discovered.append(p)
        return discovered

    def _precompute_people_matches_for_photos(self, photo_ids: list[int]) -> None:
        if not photo_ids:
            return
        people = self.db.load_people_embeddings()
        if not people:
            return
        faces = self.db.get_faces_for_photo_ids(photo_ids)
        if not faces:
            return
        match_rows: list[tuple[int, int, int, float, list[int]]] = []
        for f in faces:
            emb = f["embedding"]
            norm = float(np.linalg.norm(emb))
            if norm > 0:
                emb = emb / norm
            for pid, _name, _avatar, p_thresh, p_vec in people:
                sim = float(np.dot(p_vec, emb))
                if sim >= p_thresh:
                    match_rows.append((pid, f["photo_id"], f["face_id"], sim, f["bbox"]))
        if match_rows:
            self.db.upsert_person_matches(match_rows)

    def _prepare_photo(self, file_path: Path, mtime: float) -> dict:
        pil_img = load_pil_image(file_path)
        meta = extract_photo_metadata(pil_img, file_path, mtime)
        width, height = pil_img.size
        bgr = pil_to_bgr(pil_img)
        detected = self.engine.extract_faces(bgr)
        faces_payload = []
        for f in detected:
            blur_score = compute_face_blur_score(bgr, f.bbox)
            if f.kps is not None:
                yaw_ratio, eye_span_ratio = compute_pose_metrics(f.bbox, f.kps)
            else:
                yaw_ratio, eye_span_ratio = None, None
            faces_payload.append(
                (f.bbox, f.det_score, f.embedding, blur_score, yaw_ratio, eye_span_ratio)
            )
        return {
            **meta,
            "pil_img": pil_img,
            "path": str(file_path),
            "filename": file_path.name,
            "width": width,
            "height": height,
            "mtime": mtime,
            "indexed_at": datetime.now(timezone.utc),
            "faces": faces_payload,
        }

    async def event_stream(self) -> AsyncIterator[str]:
        queue = self.subscribe()
        try:
            yield f"data: {json.dumps(self.progress.to_dict())}\n\n"
            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield f"data: {json.dumps(event)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            self.unsubscribe(queue)
