from __future__ import annotations

import threading
from dataclasses import dataclass
from typing import Iterable

import numpy as np

from app.services.clip_engine import ClipEngine


@dataclass(frozen=True)
class ExploreCategorySpec:
    slug: str
    title: str
    description: str
    prompts: tuple[str, ...]
    default_threshold: float = 0.235


EXPLORE_CATEGORIES: tuple[ExploreCategorySpec, ...] = (
    ExploreCategorySpec(
        slug="weddings",
        title="Weddings & Ceremonies",
        description="Bridal portraits, mandap rituals, haldi, sangeet & festive celebrations",
        prompts=(
            "a photo of a wedding ceremony, bride and groom, traditional wedding attire",
            "a photo of wedding guests, mandap, haldi or sangeet celebration",
        ),
        default_threshold=0.235,
    ),
    ExploreCategorySpec(
        slug="portraits",
        title="Portraits & Group Shots",
        description="Solo portraits, couples, family & friends posing together",
        prompts=(
            "a portrait photo of a person smiling at the camera",
            "a group photo of friends or family posing together",
        ),
        default_threshold=0.23,
    ),
    ExploreCategorySpec(
        slug="nature",
        title="Landscapes & Nature",
        description="Mountains, forests, sunrises, lakes & scenic outdoor vistas",
        prompts=(
            "a scenic landscape photo of mountains, forests, lakes, or sunrise",
            "a photo of nature, greenery, sky, or ocean",
        ),
        default_threshold=0.23,
    ),
    ExploreCategorySpec(
        slug="architecture",
        title="Architecture & Places",
        description="Temples, palaces, monuments, city streets & interiors",
        prompts=(
            "a photo of historic architecture, temple, palace, or city buildings",
            "a travel photo of monuments, streets, or interior design",
        ),
        default_threshold=0.235,
    ),
    ExploreCategorySpec(
        slug="night",
        title="Night & Fireworks",
        description="Evening lights, illuminated venues, sparkles & fireworks",
        prompts=(
            "a night photo with city lights, glowing lamps, or fireworks",
            "an evening outdoor photo with warm decorative lights",
        ),
        default_threshold=0.235,
    ),
    ExploreCategorySpec(
        slug="food",
        title="Food & Dining",
        description="Dishes, desserts, festive feasts & dining tables",
        prompts=(
            "a close-up photo of delicious food, meal, dessert, or restaurant dish",
            "a photo of a dining table with food and drinks",
        ),
        default_threshold=0.235,
    ),
    ExploreCategorySpec(
        slug="flowers",
        title="Flowers & Gardens",
        description="Floral garlands, bouquets, blossoms & garden scenes",
        prompts=(
            "a photo of colorful flowers, blossoms, or flower garlands",
            "a close-up photo of blooming flowers in a garden",
        ),
        default_threshold=0.235,
    ),
    ExploreCategorySpec(
        slug="beach-water",
        title="Beach & Water",
        description="Beaches, ocean waves, pools, waterparks & lakeside moments",
        prompts=(
            "a photo of a beach, ocean waves, swimming pool, or waterpark",
            "people enjoying water, river, or seaside vacation",
        ),
        default_threshold=0.235,
    ),
    ExploreCategorySpec(
        slug="vehicles",
        title="Cars & Vehicles",
        description="Cars, motorcycles, road trips & transport",
        prompts=(
            "a photo of a car, motorcycle, or vehicle on the road",
            "a photo of an automobile, bike, or transport",
        ),
        default_threshold=0.24,
    ),
    ExploreCategorySpec(
        slug="pets",
        title="Pets & Animals",
        description="Dogs, cats, birds & wildlife moments",
        prompts=(
            "a photo of a cute dog, cat, bird, or animal",
            "a wildlife or pet portrait",
        ),
        default_threshold=0.24,
    ),
    ExploreCategorySpec(
        slug="festivals",
        title="Festivals & Celebrations",
        description="Diwali, Holi, Garba, birthdays & cultural celebrations",
        prompts=(
            "a photo of a cultural festival, diwali, holi, navratri garba, or celebration",
            "a photo of people dancing, festive decorations, or party celebration",
        ),
        default_threshold=0.235,
    ),
    ExploreCategorySpec(
        slug="travel",
        title="Travel & Trips",
        description="Vacations, sightseeing, road trips & memorable getaways",
        prompts=(
            "a travel vacation photo of sightseeing, airport, or scenic road trip",
            "a tourist photo at a viewpoint, resort, or travel destination",
        ),
        default_threshold=0.235,
    ),
)

CATEGORY_BY_SLUG: dict[str, ExploreCategorySpec] = {
    c.slug: c for c in EXPLORE_CATEGORIES
}

_prompt_cache_lock = threading.Lock()
_prompt_cache: dict[int, np.ndarray] = {}


def _l2_normalize_rows(mat: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(mat, axis=1, keepdims=True)
    norms = np.where(norms > 1e-12, norms, 1.0)
    return (mat / norms).astype(np.float32, copy=False)


def get_category_prompt_matrix(clip_engine: ClipEngine) -> np.ndarray:
    """Encode and cache averaged L2-normalized CLIP prompt vectors for all categories."""
    engine_key = id(clip_engine)
    with _prompt_cache_lock:
        cached = _prompt_cache.get(engine_key)
        if cached is not None:
            return cached

    rows: list[np.ndarray] = []
    for cat in EXPLORE_CATEGORIES:
        vecs = [clip_engine.encode_text(prompt) for prompt in cat.prompts]
        stacked = np.vstack(vecs).astype(np.float32, copy=False)
        mean_vec = stacked.mean(axis=0, keepdims=True)
        rows.append(_l2_normalize_rows(mean_vec)[0])

    matrix = np.vstack(rows).astype(np.float32, copy=False)
    with _prompt_cache_lock:
        _prompt_cache[engine_key] = matrix
    return matrix


def _filter_visible_embeddings(
    clip_photo_ids: np.ndarray,
    clip_matrix: np.ndarray,
    visible_photo_ids: Iterable[int],
) -> tuple[np.ndarray, np.ndarray]:
    if clip_photo_ids.size == 0:
        return clip_photo_ids, clip_matrix
    visible_set = set(visible_photo_ids)
    if not visible_set:
        return np.zeros((0,), dtype=np.int64), np.zeros(
            (0, clip_matrix.shape[1] if clip_matrix.ndim == 2 else 512),
            dtype=np.float32,
        )
    visible_arr = np.fromiter(visible_set, dtype=np.int64, count=len(visible_set))
    mask = np.isin(clip_photo_ids, visible_arr)
    return clip_photo_ids[mask], clip_matrix[mask]


def compute_explore_summary(
    clip_photo_ids: np.ndarray,
    clip_matrix: np.ndarray,
    visible_photo_ids: set[int],
    clip_engine: ClipEngine,
) -> dict:
    """Score all visible CLIP-indexed photos across curated categories."""
    filtered_ids, filtered_mat = _filter_visible_embeddings(
        clip_photo_ids, clip_matrix, visible_photo_ids
    )
    indexed_photos = int(filtered_ids.shape[0])

    if indexed_photos == 0:
        return {
            "indexed_photos": 0,
            "categories": [
                {
                    "slug": cat.slug,
                    "title": cat.title,
                    "description": cat.description,
                    "photo_count": 0,
                    "cover_photo_ids": [],
                    "default_threshold": cat.default_threshold,
                }
                for cat in EXPLORE_CATEGORIES
            ],
        }

    prompt_matrix = get_category_prompt_matrix(clip_engine)
    scores = filtered_mat @ prompt_matrix.T  # (N, C)

    categories_out: list[dict] = []
    for col_idx, cat in enumerate(EXPLORE_CATEGORIES):
        col_scores = scores[:, col_idx]
        matched_indices = np.where(col_scores >= cat.default_threshold)[0]
        count = int(matched_indices.shape[0])
        cover_ids: list[int] = []
        if count > 0:
            order = matched_indices[np.argsort(-col_scores[matched_indices])[:4]]
            cover_ids = [int(filtered_ids[i]) for i in order]
        categories_out.append(
            {
                "slug": cat.slug,
                "title": cat.title,
                "description": cat.description,
                "photo_count": count,
                "cover_photo_ids": cover_ids,
                "default_threshold": cat.default_threshold,
            }
        )

    categories_out.sort(key=lambda c: (-c["photo_count"], c["title"]))
    return {
        "indexed_photos": indexed_photos,
        "categories": categories_out,
    }


def score_explore_category(
    slug: str,
    clip_photo_ids: np.ndarray,
    clip_matrix: np.ndarray,
    visible_photo_ids: set[int],
    clip_engine: ClipEngine,
    threshold: float | None = None,
) -> tuple[ExploreCategorySpec, list[tuple[int, float]]]:
    """Return sorted (photo_id, similarity) pairs for a single explore category."""
    cat = CATEGORY_BY_SLUG.get(slug)
    if cat is None:
        raise KeyError(slug)

    effective_threshold = (
        float(threshold) if threshold is not None else cat.default_threshold
    )
    filtered_ids, filtered_mat = _filter_visible_embeddings(
        clip_photo_ids, clip_matrix, visible_photo_ids
    )
    if filtered_ids.shape[0] == 0:
        return cat, []

    prompt_matrix = get_category_prompt_matrix(clip_engine)
    cat_idx = EXPLORE_CATEGORIES.index(cat)
    col_scores = filtered_mat @ prompt_matrix[cat_idx]
    matched_indices = np.where(col_scores >= effective_threshold)[0]
    if matched_indices.shape[0] == 0:
        return cat, []

    sorted_indices = matched_indices[np.argsort(-col_scores[matched_indices])]
    pairs = [
        (int(filtered_ids[i]), round(float(col_scores[i]), 4))
        for i in sorted_indices
    ]
    return cat, pairs
