from __future__ import annotations

import threading
from collections import OrderedDict

import numpy as np

from app.services.clip_engine import ClipEngine

_RRF_K = 60.0
_SEMANTIC_RRF_WEIGHT = 1.0
_TEXT_RRF_WEIGHT = 1.35
_CLUTTER_CATEGORIES = {"screenshot", "document", "whatsapp"}
_BLURRY_SCORE_CUTOFF = 50.0
_CLUTTER_PENALTY = 0.0045
_BLUR_PENALTY = 0.0030
_FAVORITE_BOOST = 0.0018

_PROMPT_CACHE_MAX = 128
_prompt_cache_lock = threading.Lock()
_prompt_cache: OrderedDict[tuple[int, str], np.ndarray] = OrderedDict()


def _l2_normalize(vec: np.ndarray) -> np.ndarray:
    arr = np.asarray(vec, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(arr))
    if norm > 1e-12:
        arr = arr / norm
    return arr.astype(np.float32, copy=False)


def encode_prompt_ensemble(clip_engine: ClipEngine, visual_text: str) -> np.ndarray:
    """Encode query with 2 fast CLIP templates + bounded LRU cache (CoreML-friendly)."""
    cleaned = visual_text.strip()
    if not cleaned:
        raise ValueError("Visual query cannot be empty")

    cache_key = (id(clip_engine), cleaned.lower())
    with _prompt_cache_lock:
        cached = _prompt_cache.get(cache_key)
        if cached is not None:
            _prompt_cache.move_to_end(cache_key)
            return cached

    raw_vec = clip_engine.encode_text(cleaned)
    words = cleaned.split()
    lower = cleaned.lower()

    if len(words) <= 5 and not lower.startswith("a photo"):
        prompt_vec = clip_engine.encode_text(f"a photo of {cleaned}")
        blended = (0.45 * raw_vec) + (0.55 * prompt_vec)
        result = _l2_normalize(blended)
    else:
        result = _l2_normalize(raw_vec)

    with _prompt_cache_lock:
        _prompt_cache[cache_key] = result
        _prompt_cache.move_to_end(cache_key)
        while len(_prompt_cache) > _PROMPT_CACHE_MAX:
            _prompt_cache.popitem(last=False)
    return result


def compute_centered_scores(
    matrix: np.ndarray,
    query_vec: np.ndarray,
    mean_vec: np.ndarray | None,
    alpha: float = 0.25,
) -> np.ndarray:
    """Compute cosine similarity with gentle mean-centering to suppress CLIP hubness."""
    mat_f32 = np.asarray(matrix, dtype=np.float32)
    q_f32 = _l2_normalize(query_vec)
    if mean_vec is None or alpha <= 0.0 or mat_f32.shape[0] == 0:
        return (mat_f32 @ q_f32).astype(np.float32, copy=False)

    mean_norm = float(np.linalg.norm(mean_vec))
    if mean_norm <= 1e-12:
        return (mat_f32 @ q_f32).astype(np.float32, copy=False)

    centered = mat_f32 - (np.float32(alpha) * np.asarray(mean_vec, dtype=np.float32))
    norms = np.linalg.norm(centered, axis=1, keepdims=True)
    norms = np.where(norms > 1e-12, norms, 1.0)
    centered /= norms
    return (centered @ q_f32).astype(np.float32, copy=False)


def compute_adaptive_cutoff(
    scores: np.ndarray,
    valid_mask: np.ndarray,
    base_floor: float,
    explicit_min: float | None = None,
) -> float:
    """Compute adaptive threshold using z-score + top-gap floor.

    Explicit Strict/Broad thresholds chosen by the user are always honored.
    """
    if explicit_min is not None:
        return float(explicit_min)

    valid = scores[valid_mask]
    if valid.size == 0:
        return float(base_floor)

    top = float(valid.max())
    if valid.size < 10:
        return max(float(base_floor), top - 0.045)

    mean = float(valid.mean())
    std = float(valid.std())
    z_cutoff = mean + (2.2 * std)
    gap_cutoff = max(float(base_floor), top - 0.045)
    return max(float(base_floor), min(top, max(z_cutoff, gap_cutoff)))


def fuse_hybrid_scores(
    semantic_ranked: list[tuple[int, float]],
    text_matches: list[dict],
    rerank_meta: dict[int, dict],
    wants_utility: bool = False,
) -> list[tuple[int, float, str]]:
    """Fuse CLIP semantic hits with OCR/filename/folder FTS hits via RRF.

    Returns list of (photo_id, fused_score, match_source) sorted descending.
    """
    sem_score_map: dict[int, float] = {}
    fused_map: dict[int, float] = {}
    source_map: dict[int, str] = {}

    for rank, (pid, score) in enumerate(semantic_ranked):
        sem_score_map[pid] = score
        fused_map[pid] = fused_map.get(pid, 0.0) + (
            _SEMANTIC_RRF_WEIGHT / (_RRF_K + rank + 1.0)
        ) + (0.015 * max(0.0, score))
        source_map[pid] = "semantic"

    for rank, row in enumerate(text_matches):
        pid = int(row["photo_id"])
        txt_boost = _TEXT_RRF_WEIGHT / (_RRF_K + rank + 1.0)
        if row.get("fts_hit") or row.get("ocr_ilike"):
            txt_boost += 0.004
        if row.get("filename_hit"):
            txt_boost += 0.003
        if row.get("folder_hit"):
            txt_boost += 0.0015
        fused_map[pid] = fused_map.get(pid, 0.0) + txt_boost
        if pid in source_map:
            source_map[pid] = "hybrid"
        elif row.get("fts_hit") or row.get("ocr_ilike"):
            source_map[pid] = "ocr"
        elif row.get("filename_hit"):
            source_map[pid] = "filename"
        else:
            source_map[pid] = "folder"

    adjusted: list[tuple[int, float, str]] = []
    for pid, base_score in fused_map.items():
        score = base_score
        meta = rerank_meta.get(pid)
        if meta is not None:
            if not wants_utility:
                cat = meta.get("utility_category")
                if cat in _CLUTTER_CATEGORIES:
                    score -= _CLUTTER_PENALTY
                blur = meta.get("overall_blur_score")
                if blur is not None and blur < _BLURRY_SCORE_CUTOFF:
                    score -= _BLUR_PENALTY
            if meta.get("is_favorite"):
                score += _FAVORITE_BOOST
        adjusted.append((pid, round(float(score), 6), source_map.get(pid, "semantic")))

    adjusted.sort(key=lambda item: item[1], reverse=True)
    return adjusted
