import asyncio
import hashlib
import io
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from collections import OrderedDict
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Literal

from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response, StreamingResponse
from PIL import ImageOps
from pydantic import BaseModel, Field

from app.config import settings
from app.db import Database
from app.services.face_engine import FaceEngine, compute_face_blur_score
from app.services.image_loader import (
    encode_jpeg_bytes,
    load_pil_image,
    pil_to_bgr,
    save_face_avatar,
    save_group_avatar,
    save_thumbnail,
)
from app.services.google_picker import GooglePickerService
from app.services.indexer import FolderIndexer
from app.services.takeout_importer import TakeoutImporter


class IndexRequest(BaseModel):
    folder_path: str
    force: bool = False
    concurrency: int = Field(default=settings.sync_concurrency, ge=1, le=16)


class TakeoutImportRequest(BaseModel):
    source_path: str
    dest_dir: str | None = None
    account_label: str = "google_photos"


class GoogleAuthStartRequest(BaseModel):
    redirect_uri: str


class GoogleAuthCallbackRequest(BaseModel):
    code: str
    state: str
    redirect_uri: str


class GooglePickerSessionRequest(BaseModel):
    email: str


class GooglePickerSyncRequest(BaseModel):
    email: str
    session_id: str
    dest_dir: str | None = None


class FolderRenameRequest(BaseModel):
    display_name: str


class PersonUpdateRequest(BaseModel):
    name: str | None = None
    is_pinned: bool | None = None
    default_threshold: float | None = Field(default=None, ge=0.2, le=0.8)


class PersonGroupCreateRequest(BaseModel):
    name: str
    member_ids: list[int]


class PhotoFavoriteRequest(BaseModel):
    is_favorite: bool


class BulkPhotoFavoriteRequest(BaseModel):
    photo_ids: list[int]
    is_favorite: bool


class BulkPhotoIdsRequest(BaseModel):
    photo_ids: list[int]


class PreviewBackfillRequest(BaseModel):
    folder_id: int | None = None
    concurrency: int = Field(default=4, ge=1, le=16)


def create_app(
    database_url: str | None = None,
    db_schema: str | None = None,
    thumb_dir: Path | None = None,
    engine: FaceEngine | None = None,
) -> FastAPI:
    """Build the FastAPI application with injectable dependencies for testing."""
    db = Database(
        database_url=database_url or settings.database_url,
        schema=db_schema or settings.db_schema,
    )
    resolved_thumb_dir = thumb_dir or settings.thumb_dir
    resolved_thumb_dir.mkdir(parents=True, exist_ok=True)
    resolved_preview_dir = resolved_thumb_dir.parent / "previews"
    resolved_preview_dir.mkdir(parents=True, exist_ok=True)
    resolved_people_dir = resolved_thumb_dir.parent / "people"
    resolved_people_dir.mkdir(parents=True, exist_ok=True)
    resolved_face_crops_dir = resolved_thumb_dir.parent / "face_crops"
    resolved_face_crops_dir.mkdir(parents=True, exist_ok=True)
    face_engine = engine or FaceEngine(
        model_name=settings.model_name,
        det_size=settings.det_size,
        det_thresh=settings.det_thresh,
        tiled_detection=settings.tiled_detection,
    )
    indexer = FolderIndexer(
        db=db,
        engine=face_engine,
        thumb_dir=resolved_thumb_dir,
        preview_dir=resolved_preview_dir,
    )
    takeout_importer = TakeoutImporter(indexer=indexer)
    google_picker = GooglePickerService(
        data_dir=resolved_thumb_dir.parent,
        indexer=indexer,
    )

    ref_cache: OrderedDict[str, tuple[int, int, list]] = OrderedDict()
    ref_cache_lock = threading.Lock()
    ref_cache_max = 16
    stats_cache_lock = threading.Lock()
    stats_cache: tuple[float, str | None, dict] | None = None
    stats_cache_ttl = 3.0

    def _invalidate_stats_cache() -> None:
        nonlocal stats_cache
        with stats_cache_lock:
            stats_cache = None

    def _filter_reference_faces(faces: list, min_score: float = 0.55) -> list:
        if not faces:
            return []
        confident = [f for f in faces if f.det_score >= min_score]
        return confident if confident else [faces[0]]

    def _warm_up() -> None:
        try:
            face_engine.load()
            db.load_all_face_records()
        except Exception:
            pass

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        warm_task = asyncio.create_task(asyncio.to_thread(_warm_up))
        try:
            yield
        finally:
            if not warm_task.done():
                warm_task.cancel()
            db.close()

    app = FastAPI(title="kwikpic Local Face Search API", version="0.1.0", lifespan=lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:3002",
            "http://127.0.0.1:3002",
            "http://localhost:3000",
            "http://127.0.0.1:3000",
        ],
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    def health() -> dict:
        return {
            "status": "ok",
            "model": face_engine.model_name,
            "providers": face_engine.providers,
        }

    @app.get("/api/stats")
    async def stats(fresh: bool = False) -> dict:
        nonlocal stats_cache
        scan_snapshot = indexer.progress.to_dict()
        scan_status = scan_snapshot.get("status")
        if not fresh and scan_status != "running":
            with stats_cache_lock:
                if (
                    stats_cache is not None
                    and stats_cache[1] == scan_status
                    and (time.monotonic() - stats_cache[0]) < stats_cache_ttl
                ):
                    return {**stats_cache[2], "scan": scan_snapshot}

        def _scan_existing_previews() -> set[str]:
            try:
                return {
                    e.name[:-5]
                    for e in os.scandir(resolved_preview_dir)
                    if e.is_file(follow_symlinks=False) and e.name.endswith(".webp")
                }
            except OSError:
                return set()

        summary, synced_folders, all_photo_ids, existing_previews = await asyncio.gather(
            asyncio.to_thread(db.get_summary_counts),
            asyncio.to_thread(db.get_synced_folders),
            asyncio.to_thread(db.get_all_photo_ids),
            asyncio.to_thread(_scan_existing_previews),
        )
        missing_previews = sum(1 for pid in all_photo_ids if str(pid) not in existing_previews)
        payload = {
            **summary,
            "missing_previews": missing_previews,
            "synced_folders": synced_folders,
        }
        if scan_status != "running":
            with stats_cache_lock:
                stats_cache = (time.monotonic(), scan_status, payload)
        return {
            **payload,
            "scan": scan_snapshot,
        }

    @app.post("/api/previews/generate")
    async def generate_missing_previews(
        payload: PreviewBackfillRequest | None = None,
    ) -> dict:
        _invalidate_stats_cache()
        req = payload or PreviewBackfillRequest()
        progress = await indexer.start_preview_backfill(
            folder_id=req.folder_id,
            concurrency=req.concurrency,
        )
        return progress.to_dict()

    @app.post("/api/index")
    async def start_index(payload: IndexRequest) -> dict:
        _invalidate_stats_cache()
        try:
            progress = await indexer.start_scan(
                payload.folder_path,
                force=payload.force,
                concurrency=payload.concurrency,
            )
            return progress.to_dict()
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/index/cancel")
    def cancel_index() -> dict:
        return indexer.cancel_scan().to_dict()

    @app.get("/api/folders/preview-tree")
    async def preview_folder_tree(folder_path: str = Query(..., min_length=1)) -> dict:
        raw_path = folder_path.strip()
        if not raw_path:
            raise HTTPException(status_code=400, detail="folder_path is required.")
        target = Path(raw_path).expanduser().resolve()
        if not target.exists() or not target.is_dir():
            raise HTTPException(
                status_code=404,
                detail=f"Folder does not exist or is not a directory: {raw_path}",
            )

        exts = set(settings.supported_extensions)
        synced_paths = await asyncio.to_thread(db.get_synced_paths_under, str(target))

        def _build_tree() -> dict:
            max_nodes = 500
            max_depth = 10
            node_count = 0
            truncated = False

            def _scan_dir(current: Path, depth: int) -> dict:
                nonlocal node_count, truncated
                node_count += 1
                direct_images = 0
                synced_direct = 0
                direct_size_bytes = 0
                sub_dirs: list[Path] = []

                try:
                    with os.scandir(current) as it:
                        entries = sorted(
                            (e for e in it if not e.name.startswith(".")),
                            key=lambda e: e.name.lower(),
                        )
                except OSError:
                    entries = []

                for entry in entries:
                    try:
                        if entry.is_dir(follow_symlinks=False):
                            sub_dirs.append(Path(entry.path))
                        elif entry.is_file(follow_symlinks=False):
                            if Path(entry.name).suffix.lower() in exts:
                                direct_images += 1
                                try:
                                    direct_size_bytes += entry.stat(follow_symlinks=False).st_size
                                except OSError:
                                    pass
                                if entry.path in synced_paths:
                                    synced_direct += 1
                    except OSError:
                        continue

                children: list[dict] = []
                if depth < max_depth:
                    for sub in sub_dirs:
                        if node_count >= max_nodes:
                            truncated = True
                            break
                        children.append(_scan_dir(sub, depth + 1))
                elif sub_dirs:
                    truncated = True

                total_images = direct_images + sum(c["total_images"] for c in children)
                synced_total = synced_direct + sum(c["synced_total"] for c in children)
                total_size_bytes = direct_size_bytes + sum(
                    c["total_size_bytes"] for c in children
                )
                rel = "" if current == target else str(current.relative_to(target))

                return {
                    "name": current.name or str(current),
                    "path": str(current),
                    "relative_path": rel,
                    "direct_images": direct_images,
                    "total_images": total_images,
                    "direct_size_bytes": direct_size_bytes,
                    "total_size_bytes": total_size_bytes,
                    "total_size_mb": round(total_size_bytes / (1024 * 1024), 2),
                    "synced_direct": synced_direct,
                    "synced_total": synced_total,
                    "children": children,
                }

            tree = _scan_dir(target, 0)
            total_images = tree["total_images"]
            synced_images = tree["synced_total"]
            return {
                "folder_path": str(target),
                "storage_type": "external" if str(target).startswith("/Volumes/") else "internal",
                "total_images": total_images,
                "total_size_bytes": tree["total_size_bytes"],
                "total_size_mb": tree["total_size_mb"],
                "synced_images": synced_images,
                "pending_images": max(0, total_images - synced_images),
                "total_subfolders": max(0, node_count - 1),
                "truncated": truncated,
                "tree": tree,
            }

        return await asyncio.to_thread(_build_tree)

    @app.patch("/api/folders/{folder_id}")
    def rename_folder(folder_id: int, payload: FolderRenameRequest) -> dict:
        try:
            updated = db.rename_synced_folder(folder_id, payload.display_name)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if not updated:
            raise HTTPException(status_code=404, detail="Synced folder not found.")
        _invalidate_stats_cache()
        return updated

    def _cleanup_thumbnails(photo_ids: list[int]) -> None:
        for pid in photo_ids:
            thumb = resolved_thumb_dir / f"{pid}.jpg"
            if thumb.exists():
                thumb.unlink(missing_ok=True)

    @app.delete("/api/folders/{folder_id}")
    def delete_folder(folder_id: int, background_tasks: BackgroundTasks) -> dict:
        deleted_photo_ids = db.delete_synced_folder(folder_id)
        if deleted_photo_ids is None:
            raise HTTPException(status_code=404, detail="Synced folder not found.")
        if deleted_photo_ids:
            background_tasks.add_task(_cleanup_thumbnails, deleted_photo_ids)
        _invalidate_stats_cache()
        return {"status": "ok", "deleted_photos": len(deleted_photo_ids)}

    @app.get("/api/index/events")
    async def index_events() -> StreamingResponse:
        return StreamingResponse(
            indexer.event_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    @app.post("/api/search")
    async def search_faces(
        file: UploadFile | None = File(None),
        threshold: float = Form(settings.default_threshold),
        face_index: int = Form(0),
        face_indices: str | None = Form(None),
        face_id: int | None = Form(None),
    ) -> dict:
        t_start = time.perf_counter()

        if face_id is not None:
            records, matrix = await asyncio.to_thread(db.load_all_face_records)
            found_idx = next(
                (i for i, rec in enumerate(records) if rec["face_id"] == face_id),
                None,
            )
            if found_idx is None:
                raise HTTPException(status_code=404, detail="Face not found.")
            matched_rec = records[found_idx]
            ref_width, ref_height = 320, 320
            ref_faces = [
                SimpleNamespace(
                    embedding=matrix[found_idx],
                    bbox=[0.0, 0.0, 320.0, 320.0],
                    det_score=float(matched_rec.get("det_score") or 1.0),
                )
            ]
        else:
            if file is None:
                raise HTTPException(status_code=400, detail="Reference image is required.")
            raw = await file.read()
            if not raw:
                raise HTTPException(status_code=400, detail="Empty image upload.")

            raw_hash = hashlib.sha256(raw).hexdigest()

            def _extract_reference():
                with ref_cache_lock:
                    cached = ref_cache.get(raw_hash)
                    if cached is not None:
                        ref_cache.move_to_end(raw_hash)
                        return cached

                pil_img = load_pil_image(raw)
                w, h = pil_img.size
                bgr = pil_to_bgr(pil_img)
                faces = _filter_reference_faces(face_engine.extract_faces(bgr))
                result = (w, h, faces)
                with ref_cache_lock:
                    ref_cache[raw_hash] = result
                    ref_cache.move_to_end(raw_hash)
                    while len(ref_cache) > ref_cache_max:
                        ref_cache.popitem(last=False)
                return result

            try:
                (ref_width, ref_height, ref_faces), (records, matrix) = await asyncio.gather(
                    asyncio.to_thread(_extract_reference),
                    asyncio.to_thread(db.load_all_face_records),
                )
            except Exception as exc:
                detail_msg = str(exc) or type(exc).__name__
                raise HTTPException(status_code=400, detail=f"Unsupported or corrupt image: {detail_msg}") from exc

        if not ref_faces:
            raise HTTPException(status_code=400, detail="No face detected in the reference image.")

        # Parse single or multiple target face indices
        selected_indices: list[int] = []
        if face_indices:
            for part in face_indices.split(","):
                part = part.strip()
                if part.isdigit():
                    idx = max(0, min(int(part), len(ref_faces) - 1))
                    if idx not in selected_indices:
                        selected_indices.append(idx)
        if not selected_indices:
            selected_indices = [max(0, min(face_index, len(ref_faces) - 1))]

        matched_people_by_ref: dict[int, dict] = {}
        if threshold >= settings.precompute_min_threshold:
            for r_idx in selected_indices:
                saved = await asyncio.to_thread(
                    db.find_matching_saved_person,
                    ref_faces[r_idx].embedding,
                    0.70,
                )
                if saved is not None:
                    matched_people_by_ref[r_idx] = saved

        used_precomputed = False
        matches: list[dict] = []

        if len(selected_indices) == 1 and selected_indices[0] in matched_people_by_ref:
            person_id = matched_people_by_ref[selected_indices[0]]["id"]
            matches = await asyncio.to_thread(
                db.get_person_timeline, person_id, threshold
            )
            used_precomputed = True
        else:
            matches_by_photo: dict[int, dict] = {}

            # Map photo_id -> { ref_idx -> [(face_id, sim, bbox, rec), ...] }
            candidates: dict[int, dict[int, list[tuple[int, float, list[float], dict]]]] = {}
            for r_idx in selected_indices:
                if r_idx in matched_people_by_ref:
                    person_id = matched_people_by_ref[r_idx]["id"]
                    hits = await asyncio.to_thread(
                        db.get_person_face_hits, person_id, threshold
                    )
                    used_precomputed = True
                    for hit in hits:
                        candidates.setdefault(hit["photo_id"], {}).setdefault(r_idx, []).append(
                            (hit["face_id"], float(hit["similarity"]), hit["bbox"], hit)
                        )
                elif records:
                    query_face = ref_faces[r_idx]
                    sims = face_engine.cosine_similarities(query_face.embedding, matrix)
                    for rec, sim in zip(records, sims.tolist()):
                        if sim >= threshold:
                            pid = rec["photo_id"]
                            candidates.setdefault(pid, {}).setdefault(r_idx, []).append(
                                (rec["face_id"], float(sim), rec["bbox"], rec)
                            )

            for pid, per_ref in candidates.items():
                if len(per_ref) < len(selected_indices):
                    continue

                # Assign distinct target faces to each selected reference face (greedy by highest sim)
                all_pairs: list[tuple[float, int, int, list[float], dict]] = []
                for r_idx, face_hits in per_ref.items():
                    for fid, sim, bbox, rec in face_hits:
                        all_pairs.append((sim, r_idx, fid, bbox, rec))
                all_pairs.sort(key=lambda x: x[0], reverse=True)

                used_refs: set[int] = set()
                used_faces: set[int] = set()
                assigned: list[tuple[int, float, list[float], dict]] = []
                for sim, r_idx, fid, bbox, rec in all_pairs:
                    if r_idx in used_refs or fid in used_faces:
                        continue
                    used_refs.add(r_idx)
                    used_faces.add(fid)
                    assigned.append((r_idx, sim, bbox, rec))
                    if len(assigned) == len(selected_indices):
                        break

                if len(assigned) < len(selected_indices):
                    continue

                # Collect ALL matching face occurrences in this photo (e.g. collages where
                # the same person appears multiple times), assigning each face to its best ref_index
                best_by_face: dict[int, tuple[int, float, list[float]]] = {}
                for sim, r_idx, fid, bbox, _ in all_pairs:
                    prev = best_by_face.get(fid)
                    if prev is None or sim > prev[1]:
                        best_by_face[fid] = (r_idx, sim, bbox)

                all_matched_faces = sorted(
                    [
                        {
                            "ref_index": r_idx,
                            "bbox": bbox,
                            "similarity": round(float(sim), 4),
                        }
                        for r_idx, sim, bbox in best_by_face.values()
                    ],
                    key=lambda item: item["similarity"],
                    reverse=True,
                )

                avg_sim = sum(item[1] for item in assigned) / len(assigned)
                sample_rec = assigned[0][3]
                matches_by_photo[pid] = {
                    "photo_id": pid,
                    "path": sample_rec["path"],
                    "filename": sample_rec["filename"],
                    "width": sample_rec["width"],
                    "height": sample_rec["height"],
                    "taken_at": sample_rec["taken_at"],
                    "file_size": sample_rec["file_size"],
                    "camera_make": sample_rec["camera_make"],
                    "camera_model": sample_rec["camera_model"],
                    "format": sample_rec["format"],
                    "lens_make": sample_rec["lens_make"],
                    "lens_model": sample_rec["lens_model"],
                    "focal_length": sample_rec["focal_length"],
                    "focal_length_35mm": sample_rec["focal_length_35mm"],
                    "f_number": sample_rec["f_number"],
                    "exposure_time": sample_rec["exposure_time"],
                    "iso": sample_rec["iso"],
                    "flash": sample_rec["flash"],
                    "white_balance": sample_rec["white_balance"],
                    "gps_latitude": sample_rec["gps_latitude"],
                    "gps_longitude": sample_rec["gps_longitude"],
                    "gps_altitude": sample_rec["gps_altitude"],
                    "offset_time": sample_rec["offset_time"],
                    "software": sample_rec["software"],
                    "artist": sample_rec["artist"],
                    "copyright": sample_rec["copyright"],
                    "description": sample_rec["description"],
                    "color_space": sample_rec["color_space"],
                    "dpi_x": sample_rec["dpi_x"],
                    "dpi_y": sample_rec["dpi_y"],
                    "orientation": sample_rec["orientation"],
                    "is_favorite": bool(sample_rec.get("is_favorite", False)),
                    "bbox": assigned[0][2],
                    "bboxes": [item["bbox"] for item in all_matched_faces],
                    "matched_faces": all_matched_faces,
                    "similarity": round(float(avg_sim), 4),
                }

            def _taken_ts(item: dict) -> float:
                raw_ts = item.get("taken_at")
                if isinstance(raw_ts, str):
                    try:
                        return datetime.fromisoformat(raw_ts).timestamp()
                    except ValueError:
                        return 0.0
                return 0.0

            matches = sorted(
                matches_by_photo.values(),
                key=lambda item: (_taken_ts(item), item["similarity"]),
                reverse=True,
            )

        search_ms = round((time.perf_counter() - t_start) * 1000, 2)

        return {
            "threshold": threshold,
            "selected_face_index": selected_indices[0],
            "selected_face_indices": selected_indices,
            "search_ms": search_ms,
            "used_precomputed": used_precomputed,
            "matched_people": [
                {"ref_index": r_idx, "person_id": p["id"], "name": p["name"]}
                for r_idx, p in sorted(matched_people_by_ref.items())
            ],
            "reference": {
                "width": ref_width,
                "height": ref_height,
                "faces": [
                    {"index": idx, "bbox": f.bbox, "det_score": f.det_score}
                    for idx, f in enumerate(ref_faces)
                ],
            },
            "total_indexed_faces": len(records),
            "matches": matches,
        }

    @app.get("/api/photos")
    def list_all_photos(
        limit: int = Query(default=100, ge=1, le=1000),
        offset: int = Query(default=0, ge=0),
        order: Literal["asc", "desc"] = Query(default="desc"),
        folder_id: int | None = Query(default=None),
        favorites_only: bool = Query(default=False),
        storage_type: Literal["internal", "external"] | None = Query(default=None),
    ) -> dict:
        return db.list_photos(
            limit=limit,
            offset=offset,
            order=order,
            folder_id=folder_id,
            favorites_only=favorites_only,
            storage_type=storage_type,
        )

    @app.patch("/api/photos/{photo_id}/favorite")
    def set_photo_favorite(photo_id: int, req: PhotoFavoriteRequest) -> dict:
        updated = db.set_photo_favorite(photo_id, req.is_favorite)
        if not updated:
            raise HTTPException(status_code=404, detail="Photo not found.")
        return updated

    @app.post("/api/photos/favorite")
    def bulk_set_photo_favorite(req: BulkPhotoFavoriteRequest) -> dict:
        ids = list(dict.fromkeys(int(pid) for pid in req.photo_ids))
        if not ids:
            raise HTTPException(status_code=400, detail="No photo IDs provided.")
        updated_count = db.set_photos_favorite(ids, req.is_favorite)
        return {"updated": updated_count, "is_favorite": req.is_favorite}

    @app.post("/api/photos/download-zip")
    async def download_photos_zip(
        req: BulkPhotoIdsRequest, background_tasks: BackgroundTasks
    ) -> FileResponse:
        ids = list(dict.fromkeys(int(pid) for pid in req.photo_ids))
        if not ids:
            raise HTTPException(status_code=400, detail="No photo IDs provided.")
        photos = await asyncio.to_thread(db.get_photos_by_ids, ids)
        if not photos:
            raise HTTPException(status_code=404, detail="No matching photos found.")

        def _build_zip_file() -> tuple[str, int]:
            fd, tmp_zip = tempfile.mkstemp(prefix="kwikpic-", suffix=".zip")
            os.close(fd)
            used_names: dict[str, int] = {}
            offline_previews = 0

            def _unique_arc_name(raw_name: str) -> str:
                if raw_name in used_names:
                    used_names[raw_name] += 1
                    stem = Path(raw_name).stem
                    suffix = Path(raw_name).suffix
                    return f"{stem}_{used_names[raw_name]}{suffix}"
                used_names[raw_name] = 1
                return raw_name

            with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_STORED) as zf:
                for p in photos:
                    pid = int(p["id"])
                    src = Path(p["path"])
                    raw_name = str(p["filename"] or src.name)
                    if src.exists() and src.is_file():
                        zf.write(src, arcname=_unique_arc_name(raw_name))
                        continue

                    preview_file = resolved_preview_dir / f"{pid}.webp"
                    if preview_file.exists() and preview_file.is_file():
                        pil_preview = load_pil_image(preview_file)
                        jpg_bytes = encode_jpeg_bytes(pil_preview, quality=92)
                        jpg_name = f"{Path(raw_name).stem}.jpg"
                        zf.writestr(_unique_arc_name(jpg_name), jpg_bytes)
                        offline_previews += 1

            return tmp_zip, offline_previews

        tmp_zip_path, offline_preview_count = await asyncio.to_thread(_build_zip_file)
        background_tasks.add_task(lambda path: Path(path).unlink(missing_ok=True), tmp_zip_path)
        return FileResponse(
            tmp_zip_path,
            media_type="application/zip",
            filename="kwikpic-photos.zip",
            headers={"X-KwikPic-Offline-Previews": str(offline_preview_count)},
        )

    @app.post("/api/photos/bulk-delete")
    async def bulk_delete_photos(req: BulkPhotoIdsRequest) -> dict:
        ids = list(dict.fromkeys(int(pid) for pid in req.photo_ids))
        if not ids:
            raise HTTPException(status_code=400, detail="No photo IDs provided.")
        photos = await asyncio.to_thread(db.get_photos_by_ids, ids)
        if not photos:
            raise HTTPException(status_code=404, detail="No matching photos found.")

        deletable: list[dict] = []
        skipped_offline = 0
        for p in photos:
            src = Path(p["path"])
            if p.get("storage_type") == "external" and not src.exists():
                skipped_offline += 1
                continue
            deletable.append(p)

        def _unlink_files() -> None:
            for p in deletable:
                pid = int(p["id"])
                src = Path(p["path"])
                try:
                    src.unlink(missing_ok=True)
                except OSError:
                    pass
                thumb = resolved_thumb_dir / f"{pid}.jpg"
                try:
                    thumb.unlink(missing_ok=True)
                except OSError:
                    pass
                preview = resolved_preview_dir / f"{pid}.webp"
                try:
                    preview.unlink(missing_ok=True)
                except OSError:
                    pass

        await asyncio.to_thread(_unlink_files)
        deleted_ids = await asyncio.to_thread(
            db.delete_photos_by_ids, [int(p["id"]) for p in deletable]
        )
        _invalidate_stats_cache()
        return {
            "deleted_ids": deleted_ids,
            "deleted_count": len(deleted_ids),
            "skipped_offline_count": skipped_offline,
        }

    @app.get("/api/photos/{photo_id}/faces")
    async def get_photo_faces(photo_id: int) -> dict:
        photo = await asyncio.to_thread(db.get_photo, photo_id)
        if not photo:
            raise HTTPException(status_code=404, detail="Photo not found.")
        faces = await asyncio.to_thread(
            db.get_photo_faces_with_people,
            photo_id,
            settings.face_strip_min_det_score,
            settings.face_strip_min_size_px,
            settings.face_strip_min_blur_score,
            settings.face_strip_max_yaw_ratio,
            settings.face_strip_min_eye_span_ratio,
        )

        if any(f.get("needs_quality_check") for f in faces):
            def _evaluate_missing_quality() -> list[dict]:
                src = Path(photo["path"])
                bgr = None
                sx = 1.0
                sy = 1.0
                if src.exists():
                    bgr = pil_to_bgr(load_pil_image(src))
                else:
                    preview_file = resolved_preview_dir / f"{photo_id}.webp"
                    if preview_file.exists():
                        pil_preview = load_pil_image(preview_file)
                        orig_w = max(1, int(photo.get("width") or 1))
                        orig_h = max(1, int(photo.get("height") or 1))
                        pw, ph = pil_preview.size
                        sx = pw / orig_w
                        sy = ph / orig_h
                        bgr = pil_to_bgr(pil_preview)

                pending_items: list[dict] = []
                scaled_bboxes: list[list[float]] = []
                for item in faces:
                    if not item.pop("needs_quality_check", False):
                        continue
                    if bgr is None:
                        continue
                    bbox = item["bbox"]
                    pending_items.append(item)
                    scaled_bboxes.append(
                        [
                            float(bbox[0]) * sx,
                            float(bbox[1]) * sy,
                            float(bbox[2]) * sx,
                            float(bbox[3]) * sy,
                        ]
                    )

                poses = (
                    face_engine.detect_pose_map(bgr, scaled_bboxes)
                    if bgr is not None and scaled_bboxes
                    else []
                )
                pose_by_face_id: dict[int, tuple[float, list[float], tuple[float, float] | None]] = {}
                for item, sbox, pose in zip(pending_items, scaled_bboxes, poses):
                    assert bgr is not None
                    blur_score = compute_face_blur_score(bgr, sbox)
                    pose_by_face_id[item["face_id"]] = (blur_score, sbox, pose)
                    if pose is not None:
                        db.update_face_quality(
                            item["face_id"], blur_score, pose[0], pose[1]
                        )

                filtered: list[dict] = []
                for item in faces:
                    fid = item["face_id"]
                    if fid not in pose_by_face_id:
                        filtered.append(item)
                        continue
                    blur_score, _, pose = pose_by_face_id[fid]
                    if blur_score < settings.face_strip_min_blur_score:
                        continue
                    if pose is not None and (
                        pose[0] > settings.face_strip_max_yaw_ratio
                        or pose[1] < settings.face_strip_min_eye_span_ratio
                    ):
                        continue
                    filtered.append(item)
                return filtered

            faces = await asyncio.to_thread(_evaluate_missing_quality)
        else:
            for item in faces:
                item.pop("needs_quality_check", None)

        return {"photo_id": photo_id, "faces": faces}

    @app.get("/api/faces/{face_id}/crop")
    def get_face_crop(face_id: int):
        crop_file = resolved_face_crops_dir / f"{face_id}.jpg"
        if not crop_file.exists():
            face_rec = db.get_face_with_photo(face_id)
            if not face_rec:
                raise HTTPException(status_code=404, detail="Face not found.")

            src = Path(face_rec["path"])
            bbox = list(face_rec["bbox"])
            if src.exists():
                pil_img = load_pil_image(src)
                save_face_avatar(pil_img, bbox, crop_file, size=320)
            else:
                preview_file = resolved_preview_dir / f"{face_rec['photo_id']}.webp"
                if not preview_file.exists():
                    raise HTTPException(
                        status_code=404, detail="Original photo missing on disk."
                    )
                pil_preview = load_pil_image(preview_file)
                orig_w = max(1, int(face_rec["width"]))
                orig_h = max(1, int(face_rec["height"]))
                pw, ph = pil_preview.size
                sx = pw / orig_w
                sy = ph / orig_h
                scaled_bbox = [
                    bbox[0] * sx,
                    bbox[1] * sy,
                    bbox[2] * sx,
                    bbox[3] * sy,
                ]
                save_face_avatar(pil_preview, scaled_bbox, crop_file, size=320)

        return FileResponse(
            crop_file,
            media_type="image/jpeg",
            headers={"Cache-Control": "public, max-age=3600"},
        )

    @app.get("/api/thumbnails/{photo_id}")
    def get_thumbnail(photo_id: int):
        photo = db.get_photo(photo_id)
        if not photo:
            raise HTTPException(status_code=404, detail="Photo not found.")

        thumb_file = resolved_thumb_dir / f"{photo_id}.jpg"
        if not thumb_file.exists():
            src = Path(photo["path"])
            if not src.exists():
                raise HTTPException(status_code=404, detail="Original photo missing on disk.")
            pil_img = load_pil_image(src)
            save_thumbnail(pil_img, thumb_file, max_size=settings.thumbnail_max_size)

        return FileResponse(
            thumb_file,
            media_type="image/jpeg",
            headers={"Cache-Control": "public, max-age=86400"},
        )

    @app.get("/api/images/{photo_id}")
    def get_image(
        photo_id: int,
        download: bool = Query(default=False),
        prefer_preview: bool = Query(default=False),
    ):
        photo = db.get_photo(photo_id)
        if not photo:
            raise HTTPException(status_code=404, detail="Photo not found.")

        preview_file = resolved_preview_dir / f"{photo_id}.webp"
        if prefer_preview and not download and preview_file.exists():
            return FileResponse(
                preview_file,
                media_type="image/webp",
                headers={
                    "X-KwikPic-Source": "preview",
                    "Cache-Control": "public, max-age=86400",
                },
            )

        src = Path(photo["path"])
        if src.exists():
            ext = src.suffix.lower()
            if ext in (".heic", ".heif", ".dng"):
                pil_img = load_pil_image(src)
                return Response(
                    content=encode_jpeg_bytes(pil_img),
                    media_type="image/jpeg",
                    headers={
                        "X-KwikPic-Source": "original",
                        "Cache-Control": "public, max-age=3600",
                    },
                )

            media_types = {
                ".jpg": "image/jpeg",
                ".jpeg": "image/jpeg",
                ".png": "image/png",
                ".webp": "image/webp",
            }
            return FileResponse(
                src,
                media_type=media_types.get(ext, "application/octet-stream"),
                headers={
                    "X-KwikPic-Source": "original",
                    "Cache-Control": "public, max-age=3600",
                },
            )

        preview_file = resolved_preview_dir / f"{photo_id}.webp"
        if preview_file.exists():
            if download:
                pil_preview = load_pil_image(preview_file)
                return Response(
                    content=encode_jpeg_bytes(pil_preview, quality=92),
                    media_type="image/jpeg",
                    headers={
                        "X-KwikPic-Source": "preview",
                        "Cache-Control": "public, max-age=3600",
                    },
                )
            return FileResponse(
                preview_file,
                media_type="image/webp",
                headers={
                    "X-KwikPic-Source": "preview",
                    "Cache-Control": "public, max-age=3600",
                },
            )

        raise HTTPException(status_code=404, detail="Original photo missing on disk.")

    @app.post("/api/preview")
    async def convert_preview_image(file: UploadFile = File(...)) -> Response:
        """Convert RAW/HEIC/DNG uploads into a browser-compatible JPEG."""
        raw = await file.read()
        if not raw:
            raise HTTPException(status_code=400, detail="Empty image upload.")
        try:
            pil_img = await asyncio.to_thread(load_pil_image, raw)
            if max(pil_img.size) > 2048:
                await asyncio.to_thread(pil_img.thumbnail, (2048, 2048))
            jpeg_bytes = await asyncio.to_thread(encode_jpeg_bytes, pil_img, 92)
        except Exception as exc:
            detail_msg = str(exc) or type(exc).__name__
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported or corrupt image: {detail_msg}",
            ) from exc
        return Response(content=jpeg_bytes, media_type="image/jpeg")

    @app.post("/api/photos/{photo_id}/reveal")
    def reveal_in_finder(photo_id: int) -> dict:
        photo = db.get_photo(photo_id)
        if not photo:
            raise HTTPException(status_code=404, detail="Photo not found.")

        src = Path(photo["path"])
        if not src.exists():
            raise HTTPException(status_code=404, detail="Original photo missing on disk.")

        if sys.platform != "darwin":
            raise HTTPException(status_code=501, detail="Reveal in Finder is only supported on macOS.")

        try:
            subprocess.run(["open", "-R", str(src)], check=True)
        except subprocess.CalledProcessError as exc:
            raise HTTPException(status_code=500, detail=f"Failed to open Finder: {exc}") from exc

        return {"status": "ok", "path": str(src)}

    @app.post("/api/folders/{folder_id}/reveal")
    def reveal_folder_in_finder(folder_id: int) -> dict:
        folder = db.get_synced_folder(folder_id)
        if not folder:
            raise HTTPException(status_code=404, detail="Synced folder not found.")

        target = Path(folder["folder_path"])
        if not target.exists():
            raise HTTPException(status_code=404, detail="Folder missing or drive offline.")

        if sys.platform != "darwin":
            raise HTTPException(status_code=501, detail="Reveal in Finder is only supported on macOS.")

        try:
            subprocess.run(["open", str(target)], check=True)
        except subprocess.CalledProcessError as exc:
            raise HTTPException(status_code=500, detail=f"Failed to open Finder: {exc}") from exc

        return {"status": "ok", "path": str(target)}

    @app.get("/api/people")
    def list_people(threshold: float | None = None) -> dict:
        return {"people": db.list_people(min_similarity=threshold)}

    @app.post("/api/people")
    async def create_person(
        file: UploadFile | None = File(None),
        name: str = Form(...),
        face_index: int = Form(0),
        threshold: float = Form(0.55),
        face_id: int | None = Form(None),
    ) -> dict:
        clean_name = name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Person name is required.")

        clamped_threshold = max(0.20, min(0.80, float(threshold)))
        records: list[dict] | None = None
        matrix = None
        pil_img = None
        target_bbox: list[float] | None = None

        if face_id is not None:
            records, matrix = await asyncio.to_thread(db.load_all_face_records)
            found_idx = next(
                (i for i, rec in enumerate(records) if rec["face_id"] == face_id),
                None,
            )
            if found_idx is None:
                raise HTTPException(status_code=404, detail="Face not found.")
            target_embedding = matrix[found_idx]
            target_rec = records[found_idx]
        else:
            if file is None:
                raise HTTPException(status_code=400, detail="Reference image is required.")
            raw = await file.read()
            if not raw:
                raise HTTPException(status_code=400, detail="Empty image upload.")

            try:
                pil_img = await asyncio.to_thread(load_pil_image, raw)
                bgr = await asyncio.to_thread(pil_to_bgr, pil_img)
                raw_faces = await asyncio.to_thread(face_engine.extract_faces, bgr)
                ref_faces = _filter_reference_faces(raw_faces)
            except Exception as exc:
                detail_msg = str(exc) or type(exc).__name__
                raise HTTPException(status_code=400, detail=f"Unsupported or corrupt image: {detail_msg}") from exc

            if not ref_faces:
                raise HTTPException(status_code=400, detail="No face detected in the image.")

            idx = max(0, min(face_index, len(ref_faces) - 1))
            target_face = ref_faces[idx]
            target_embedding = target_face.embedding
            target_bbox = target_face.bbox
            target_rec = None

        person = await asyncio.to_thread(
            db.create_person,
            clean_name,
            target_embedding,
            None,
            clamped_threshold,
        )
        person_id = person["id"]

        avatar_file = resolved_people_dir / f"{person_id}.jpg"
        if face_id is not None and target_rec is not None:
            crop_file = resolved_face_crops_dir / f"{face_id}.jpg"
            if crop_file.exists():
                await asyncio.to_thread(shutil.copyfile, crop_file, avatar_file)
            else:
                src = Path(target_rec["path"])
                if src.exists():
                    src_img = await asyncio.to_thread(load_pil_image, src)
                    await asyncio.to_thread(
                        save_face_avatar, src_img, list(target_rec["bbox"]), avatar_file
                    )
        elif pil_img is not None and target_bbox is not None:
            await asyncio.to_thread(save_face_avatar, pil_img, target_bbox, avatar_file)

        if avatar_file.exists():
            await asyncio.to_thread(db.update_person_avatar, person_id, str(avatar_file))

        # Precompute matches against all currently indexed faces using the person's threshold
        if records is None or matrix is None:
            records, matrix = await asyncio.to_thread(db.load_all_face_records)
        if records:
            sims = face_engine.cosine_similarities(target_embedding, matrix)
            match_rows = [
                (person_id, rec["photo_id"], rec["face_id"], float(sim), rec["bbox"])
                for rec, sim in zip(records, sims.tolist())
                if sim >= clamped_threshold
            ]
            if match_rows:
                await asyncio.to_thread(db.upsert_person_matches, match_rows)

        updated = await asyncio.to_thread(db.get_person, person_id, clamped_threshold)
        return updated or person

    @app.post("/api/people/group")
    async def create_group_person(req: PersonGroupCreateRequest) -> dict:
        clean_name = req.name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Group name is required.")
        member_ids = list(dict.fromkeys(int(mid) for mid in req.member_ids))
        if len(member_ids) < 2:
            raise HTTPException(
                status_code=400, detail="Select at least 2 saved people for a group."
            )
        member_rows = await asyncio.gather(
            *(
                asyncio.to_thread(db.get_person, mid, settings.default_threshold)
                for mid in member_ids
            )
        )
        for mid, member_row in zip(member_ids, member_rows):
            if not member_row:
                raise HTTPException(status_code=404, detail=f"Person {mid} not found.")

        person = await asyncio.to_thread(db.create_group_person, clean_name, member_ids)
        group_id = person["id"]
        avatar_file = resolved_people_dir / f"{group_id}.jpg"
        member_avatars = [resolved_people_dir / f"{mid}.jpg" for mid in member_ids]
        await asyncio.to_thread(save_group_avatar, member_avatars, avatar_file)
        if avatar_file.exists():
            await asyncio.to_thread(db.update_person_avatar, group_id, str(avatar_file))

        updated = await asyncio.to_thread(db.get_person, group_id, settings.default_threshold)
        return updated or person

    @app.get("/api/people/{person_id}")
    async def get_person_timeline(
        person_id: int,
        threshold: float | None = None,
        order: str = "desc",
        limit: int = Query(default=100, ge=1, le=1000),
        offset: int = Query(default=0, ge=0),
        folder_id: int | None = Query(default=None),
    ) -> dict:
        normalized_order = "asc" if order.lower() == "asc" else "desc"
        if threshold is not None:
            effective_threshold = float(threshold)
            person, page_result, folders = await asyncio.gather(
                asyncio.to_thread(db.get_person, person_id, effective_threshold),
                asyncio.to_thread(
                    db.get_person_timeline_page,
                    person_id,
                    effective_threshold,
                    normalized_order,
                    limit,
                    offset,
                    folder_id,
                ),
                asyncio.to_thread(
                    db.get_person_folder_counts,
                    person_id,
                    effective_threshold,
                ),
            )
            if not person:
                raise HTTPException(status_code=404, detail="Person not found.")
        else:
            person = await asyncio.to_thread(db.get_person, person_id, None)
            if not person:
                raise HTTPException(status_code=404, detail="Person not found.")
            effective_threshold = float(person.get("default_threshold", 0.55))
            page_result, folders = await asyncio.gather(
                asyncio.to_thread(
                    db.get_person_timeline_page,
                    person_id,
                    effective_threshold,
                    normalized_order,
                    limit,
                    offset,
                    folder_id,
                ),
                asyncio.to_thread(
                    db.get_person_folder_counts,
                    person_id,
                    effective_threshold,
                ),
            )
        matches, total, has_more = page_result
        return {
            "person": person,
            "threshold": effective_threshold,
            "order": normalized_order,
            "total": total,
            "limit": limit,
            "offset": offset,
            "has_more": has_more,
            "folders": folders,
            "matches": matches,
        }

    async def _recompute_single_person(
        pid: int, min_similarity: float | None = None
    ) -> None:
        person_row, emb_data = await asyncio.gather(
            asyncio.to_thread(db.get_person, pid),
            asyncio.to_thread(db.get_person_embedding_data, pid),
        )
        if not person_row or not emb_data:
            return
        avatar_path, target_emb = emb_data
        effective_thresh = (
            float(min_similarity)
            if min_similarity is not None
            else float(person_row.get("default_threshold", 0.55))
        )

        # Only re-extract from single avatar when there is <= 1 reference photo
        if int(person_row.get("reference_count") or 0) <= 1:
            avatar_file = resolved_people_dir / f"{pid}.jpg"
            src_avatar = Path(avatar_path) if avatar_path else avatar_file
            if src_avatar.exists():
                try:
                    pil_img = await asyncio.to_thread(load_pil_image, src_avatar)
                    # Pad tight 320x320 face avatars so SCRFD has enough context around the face
                    padded = ImageOps.expand(
                        pil_img,
                        border=max(pil_img.size) // 2,
                        fill=(128, 128, 128),
                    )
                    bgr = await asyncio.to_thread(pil_to_bgr, padded)
                    detected = await asyncio.to_thread(face_engine.extract_faces, bgr)
                    if detected:
                        target_emb = detected[0].embedding
                        await asyncio.to_thread(db.update_person_embedding, pid, target_emb)
                except Exception:
                    pass

        await asyncio.to_thread(db.clear_person_matches, pid)
        records, matrix = await asyncio.to_thread(db.load_all_face_records)
        if records:
            sims = face_engine.cosine_similarities(target_emb, matrix)
            match_rows = [
                (pid, rec["photo_id"], rec["face_id"], float(sim), rec["bbox"])
                for rec, sim in zip(records, sims.tolist())
                if sim >= effective_thresh
            ]
            if match_rows:
                await asyncio.to_thread(db.upsert_person_matches, match_rows)

    @app.post("/api/people/{person_id}/recompute")
    async def recompute_person_matches(
        person_id: int,
        threshold: float | None = None,
        order: str = "desc",
    ) -> dict:
        existing = await asyncio.to_thread(db.get_person, person_id)
        if not existing:
            raise HTTPException(status_code=404, detail="Person not found.")

        effective_threshold = (
            max(0.20, min(0.80, float(threshold)))
            if threshold is not None
            else float(existing.get("default_threshold", 0.55))
        )
        if threshold is not None:
            await asyncio.to_thread(
                db.update_person, person_id, default_threshold=effective_threshold
            )

        member_ids = await asyncio.to_thread(db.get_group_member_ids, person_id)
        if member_ids:
            for mid in member_ids:
                await _recompute_single_person(mid, effective_threshold)
        else:
            await _recompute_single_person(person_id, effective_threshold)

        normalized_order = "asc" if order.lower() == "asc" else "desc"
        person = await asyncio.to_thread(db.get_person, person_id, effective_threshold)
        matches = await asyncio.to_thread(
            db.get_person_timeline, person_id, effective_threshold, normalized_order
        )
        return {
            "person": person,
            "threshold": effective_threshold,
            "order": normalized_order,
            "matches": matches,
        }

    @app.post("/api/people/{person_id}/references")
    async def add_person_reference(
        person_id: int,
        file: UploadFile = File(...),
        face_index: int = Form(0),
    ) -> dict:
        existing = await asyncio.to_thread(db.get_person, person_id)
        if not existing:
            raise HTTPException(status_code=404, detail="Person not found.")
        if existing.get("member_ids"):
            raise HTTPException(
                status_code=400,
                detail="Cannot add reference photos directly to a group.",
            )

        raw = await file.read()
        if not raw:
            raise HTTPException(status_code=400, detail="Empty image upload.")

        try:
            pil_img = await asyncio.to_thread(load_pil_image, raw)
            bgr = await asyncio.to_thread(pil_to_bgr, pil_img)
            raw_faces = await asyncio.to_thread(face_engine.extract_faces, bgr)
            ref_faces = _filter_reference_faces(raw_faces)
        except Exception as exc:
            detail_msg = str(exc) or type(exc).__name__
            raise HTTPException(
                status_code=400, detail=f"Unsupported or corrupt image: {detail_msg}"
            ) from exc

        if not ref_faces:
            raise HTTPException(status_code=400, detail="No face detected in the image.")

        idx = max(0, min(face_index, len(ref_faces) - 1))
        target_face = ref_faces[idx]

        added = await asyncio.to_thread(
            db.add_person_reference, person_id, target_face.embedding, None
        )
        if not added:
            raise HTTPException(status_code=404, detail="Person not found.")
        mean_vec, _ref_count = added

        effective_threshold = float(existing.get("default_threshold", 0.55))
        _, (records, matrix) = await asyncio.gather(
            asyncio.to_thread(db.clear_person_matches, person_id),
            asyncio.to_thread(db.load_all_face_records),
        )
        if records:
            sims = face_engine.cosine_similarities(mean_vec, matrix)
            match_rows = [
                (person_id, rec["photo_id"], rec["face_id"], float(sim), rec["bbox"])
                for rec, sim in zip(records, sims.tolist())
                if sim >= effective_threshold
            ]
            if match_rows:
                await asyncio.to_thread(db.upsert_person_matches, match_rows)

        updated = await asyncio.to_thread(db.get_person, person_id, effective_threshold)
        return updated or existing

    @app.patch("/api/people/{person_id}")
    def update_person(person_id: int, req: PersonUpdateRequest) -> dict:
        clean_name: str | None = None
        if req.name is not None:
            clean_name = req.name.strip()
            if not clean_name:
                raise HTTPException(status_code=400, detail="Person name cannot be empty.")
        if clean_name is None and req.is_pinned is None and req.default_threshold is None:
            raise HTTPException(status_code=400, detail="No fields provided to update.")
        updated = db.update_person(
            person_id,
            name=clean_name,
            is_pinned=req.is_pinned,
            default_threshold=req.default_threshold,
        )
        if not updated:
            raise HTTPException(status_code=404, detail="Person not found.")
        return updated

    @app.delete("/api/people/{person_id}")
    def delete_person(person_id: int) -> dict:
        deleted = db.delete_person(person_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="Person not found.")
        avatar_file = resolved_people_dir / f"{person_id}.jpg"
        if avatar_file.exists():
            avatar_file.unlink(missing_ok=True)
        return {"status": "deleted", "id": person_id}

    @app.get("/api/people/{person_id}/avatar")
    def get_person_avatar(person_id: int):
        avatar_file = resolved_people_dir / f"{person_id}.jpg"
        if not avatar_file.exists():
            raise HTTPException(status_code=404, detail="Avatar not found.")
        return FileResponse(
            avatar_file,
            media_type="image/jpeg",
            headers={"Cache-Control": "public, max-age=0, must-revalidate"},
        )

    @app.post("/api/google-takeout/import")
    async def start_takeout_import(req: TakeoutImportRequest) -> dict:
        dest = req.dest_dir or str(settings.google_photos_dir)
        try:
            return takeout_importer.start_import(
                source_path=req.source_path,
                dest_dir=dest,
                account_label=req.account_label,
            )
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.get("/api/google-takeout/status")
    def get_takeout_import_status() -> dict:
        return takeout_importer.get_status()

    @app.get("/api/google/accounts")
    def list_google_accounts() -> dict:
        return {
            "configured": google_picker.is_configured(),
            "default_dest_dir": str(settings.google_photos_dir),
            "accounts": google_picker.list_accounts(),
        }

    @app.post("/api/google/auth/start")
    def start_google_auth(req: GoogleAuthStartRequest) -> dict:
        try:
            return google_picker.create_auth_url(req.redirect_uri)
        except RuntimeError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/google/auth/callback")
    def finish_google_auth(req: GoogleAuthCallbackRequest) -> dict:
        try:
            return google_picker.exchange_code(req.code, req.state, req.redirect_uri)
        except RuntimeError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.delete("/api/google/accounts/{email}")
    def disconnect_google_account(email: str) -> dict:
        removed = google_picker.remove_account(email)
        if not removed:
            raise HTTPException(status_code=404, detail="Google account not found.")
        return {"status": "removed", "email": email}

    @app.post("/api/google/picker/session")
    def create_google_picker_session(req: GooglePickerSessionRequest) -> dict:
        try:
            return google_picker.create_picker_session(req.email)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/google/picker/sync")
    async def sync_google_picker_session(req: GooglePickerSyncRequest) -> dict:
        dest = req.dest_dir or str(settings.google_photos_dir)
        try:
            return google_picker.start_picker_sync(req.email, req.session_id, dest)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/google/picker/status")
    def get_google_picker_status() -> dict:
        return google_picker.get_sync_status()

    return app


app = create_app()
