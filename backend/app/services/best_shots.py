from __future__ import annotations

import threading
from typing import Literal

import numpy as np

from app.services.clip_engine import ClipEngine

POSITIVE_AESTHETIC_PROMPTS: tuple[str, ...] = (
    "an award-winning sharp, well-composed, vibrant photograph with balanced lighting",
    "a candid, expressive portrait or scenic travel photo with clear subject focus",
)

NEGATIVE_AESTHETIC_PROMPTS: tuple[str, ...] = (
    "a blurry, dark, underexposed, out-of-focus accidental snapshot",
    "a cluttered screenshot, receipt, document, or plain blank image",
)

_aesthetic_lock = threading.Lock()
_aesthetic_vectors: dict[int, tuple[np.ndarray, np.ndarray]] = {}


def _l2_normalize_vec(vec: np.ndarray) -> np.ndarray:
    arr = np.asarray(vec, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(arr))
    if norm > 1e-12:
        arr = arr / norm
    return arr.astype(np.float32, copy=False)


def get_aesthetic_vectors(clip_engine: ClipEngine) -> tuple[np.ndarray, np.ndarray]:
    """Encode and cache averaged positive/negative aesthetic CLIP vectors."""
    key = id(clip_engine)
    with _aesthetic_lock:
        cached = _aesthetic_vectors.get(key)
        if cached is not None:
            return cached

    pos_stack = np.vstack(
        [clip_engine.encode_text(p) for p in POSITIVE_AESTHETIC_PROMPTS]
    ).astype(np.float32, copy=False)
    neg_stack = np.vstack(
        [clip_engine.encode_text(p) for p in NEGATIVE_AESTHETIC_PROMPTS]
    ).astype(np.float32, copy=False)

    pos_vec = _l2_normalize_vec(pos_stack.mean(axis=0))
    neg_vec = _l2_normalize_vec(neg_stack.mean(axis=0))

    with _aesthetic_lock:
        _aesthetic_vectors[key] = (pos_vec, neg_vec)
    return pos_vec, neg_vec


def compute_best_shots(
    candidates: list[dict],
    clip_photo_ids: np.ndarray,
    clip_matrix: np.ndarray,
    clip_engine: ClipEngine,
    focus: Literal["all", "people", "scenic"] = "all",
) -> list[dict]:
    """Score visible candidate photos (0.0-1.0) combining CLIP aesthetics, face quality, blur, and resolution."""
    if not candidates:
        return []

    filtered: list[dict] = []
    for row in candidates:
        fc = int(row.get("face_count") or 0)
        if focus == "people" and fc <= 0:
            continue
        if focus == "scenic" and fc > 0:
            continue
        filtered.append(row)

    if not filtered:
        return []

    clip_diff_by_id: dict[int, float] = {}
    if clip_photo_ids.size > 0 and clip_matrix.size > 0:
        pos_vec, neg_vec = get_aesthetic_vectors(clip_engine)
        cand_ids = np.fromiter(
            (int(r["id"]) for r in filtered), dtype=np.int64, count=len(filtered)
        )
        mask = np.isin(clip_photo_ids, cand_ids)
        if np.any(mask):
            matched_ids = clip_photo_ids[mask]
            matched_mat = clip_matrix[mask]
            raw_diff = (matched_mat @ pos_vec) - (matched_mat @ neg_vec)
            # Normalize relative to candidate distribution for 0..1 spread
            p5 = float(np.percentile(raw_diff, 5))
            p95 = float(np.percentile(raw_diff, 95))
            span = max(p95 - p5, 1e-4)
            norm_scores = np.clip((raw_diff - p5) / span, 0.0, 1.0)
            for pid, sc in zip(matched_ids.tolist(), norm_scores.tolist()):
                clip_diff_by_id[int(pid)] = float(sc)

    scored: list[dict] = []
    for row in filtered:
        pid = int(row["id"])
        clip_score = clip_diff_by_id.get(pid, 0.45)

        max_face = float(row.get("max_face_score") or 0.0)
        face_count = int(row.get("face_count") or 0)
        if face_count > 0:
            face_bonus = 0.14 if max_face >= 0.72 else 0.06
            if face_count > 12:
                face_bonus *= 0.6
        else:
            face_bonus = 0.04

        blur = row.get("overall_blur_score")
        if blur is not None:
            b = float(blur)
            if b < 25.0:
                blur_adj = -0.18
            elif b >= 85.0:
                blur_adj = 0.08
            else:
                blur_adj = 0.02
        else:
            blur_adj = 0.0

        mp = (int(row.get("width") or 0) * int(row.get("height") or 0)) / 1_000_000.0
        res_bonus = 0.06 if mp >= 8.0 else (0.02 if mp >= 2.0 else -0.05)
        fav_bonus = 0.05 if row.get("is_favorite") else 0.0

        final_score = float(
            np.clip(
                0.68 * clip_score + face_bonus + blur_adj + res_bonus + fav_bonus,
                0.0,
                0.9999,
            )
        )
        scored.append(
            {
                "photo_id": pid,
                "score": round(final_score, 4),
                "taken_at": row.get("taken_at"),
                "file_size": int(row.get("file_size") or 0),
            }
        )

    scored.sort(key=lambda x: (-x["score"], -x["photo_id"]))
    return scored
