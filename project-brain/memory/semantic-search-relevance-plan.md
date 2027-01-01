# Implementation Plan: Semantic Image Search Relevance Upgrades (No Model Change)

> [!NOTE] Implemented Status (2026-12-29)
> Shipped in `backend/app/services/semantic_ranker.py`, `backend/app/services/query_parser.py`, `backend/app/db.py`, and `backend/app/main.py` (commit `ca37aa6`). Final live parameters differ slightly from the original draft below for CoreML latency & precision:
> - **Prompt ensemble:** 2 templates (`0.45` raw + `0.55` `"a photo of ..."`) for `<= 5` words, bounded LRU cache (`128`).
> - **Mean-centering:** `alpha=0.25` with precentered matrix cache.
> - **Adaptive cutoff:** `z=2.2` (`mean + 2.2 * std`) + top-gap floor (`0.045`), always honoring explicit `Strict`/`Broad` presets.
> - **Hybrid RRF (`k=60`):** semantic weight `1.0 + 0.015 * score`; text weight `1.35` with bonuses `fts/ocr +0.004`, `filename +0.003`, `folder +0.0015`.
> - **Re-ranking adjustments:** clutter penalty `-0.0045` (`screenshot|document|whatsapp`), blur penalty `-0.0030` (`< 50.0`), favorite boost `+0.0018`.

> Saved locally from planning review. All upgrades keep `Xenova/clip-vit-base-patch32` with **zero DB migrations**, **zero new model downloads**, and **zero photo re-indexing**.

---

## 1. Goal & Current Bottlenecks

Improve KwikPic's `/api/search/semantic` (`/photos?q=...`) accuracy and precision by combining codebase discoveries with patterns from `ARahim3/DigUp`:

| Bottleneck in Live Code | Location | Impact |
| :--- | :--- | :--- |
| `idx_photo_ocr_fts` GIN index is **never queried** by `/api/search/semantic` | `backend/app/db.py:465`, `backend/app/main.py:2090` | Misses receipts, invoices, signs, screenshots, filenames, folder names |
| Raw `matrix @ query_vec` suffers from **CLIP hubness** | `backend/app/main.py:2170` | Generic bright/busy photos rank high for unrelated queries |
| Only 2 templates (`text` + `"a photo of {text}"`) for `<= 3` words | `backend/app/main.py:2155-2166` | Phrasing sensitivity (`"dog"` vs `"dog playing"`) |
| Fixed `max(clip_default_threshold, top_score - 0.045)` | `backend/app/main.py:2272` | Absent concepts return junk; common scenes get truncated early |
| `query_parser.py` ignores **folder names**, **standalone months**, **favorites**, **time-of-day** | `backend/app/services/query_parser.py:166-275` | `"Dishu in Goa"` asks CLIP what "Goa" looks like instead of filtering `folder_id` |
| Screenshots/documents/blurry photos rank equally with sharp photos | `backend/app/main.py:2287` | Clutter leaks into everyday scene searches |

---

## 2. Proposed Changes (By Component)

### Component 1: `backend/app/db.py`
1. Add `list_folder_names_and_ids()` (mirrors `list_people_names_and_ids()`).
2. Extend `_build_hybrid_where`, `get_hybrid_candidate_photo_ids`, and `get_photos_by_hybrid_filters` with:
   - `folder_ids: list[int] | None`
   - `favorites_only: bool`
   - `months: list[int] | None`
   - `hour_range: tuple[int, int] | None` (supports wrap-around for `"night"` = `(20, 5)`)
3. Add `get_ocr_and_filename_matches(query, allowed_ids, limit=200)` querying `idx_photo_ocr_fts` (`websearch_to_tsquery` + `ts_rank_cd`) + `photo_ocr.extracted_text ILIKE` + `photos.filename ILIKE`, always filtering `p.is_locked = FALSE`.
4. Add `get_rerank_metadata(photo_ids)` returning `is_favorite`, `utility_category`, and `overall_blur_score`.
5. Cache library mean vector (`_clip_mean_vec_cache`) inside `load_all_photo_embeddings()` (keeping existing raw scores untouched for `/explore` and `/best-shots`). Clear in `invalidate_clip_cache()`.

### Component 2: `backend/app/services/query_parser.py`
Extend `ParsedSearchQuery` & `parse_search_query(raw_query, known_people, known_folders=None, now=None)`:
- `folder_ids`, `folder_names` (longest-first match on synced folder names, length `>= 3`)
- `favorites_only` (`"favorite"`, `"favourite"`, `"starred"`)
- `month_only` (standalone month without year)
- `hour_range` (`"morning"` 5–11, `"afternoon"` 12–16, `"evening"` 17–20, `"night"` 20–5)
- `wants_utility` (`"screenshot"`, `"document"`, `"receipt"`, `"invoice"`, `"bill"`, `"note"`, `"passport"`, `"ticket"`, `"text"`, `"blurry"`)

### Component 3: `backend/app/services/semantic_ranker.py` *(New)*
- `encode_prompt_ensemble(clip_engine, visual_text)` — 5-template ensemble for queries `<= 5` words (`0.30` raw + `0.70/4` per template, L2-normalized).
- `compute_centered_scores(matrix, query_vec, mean_vec, alpha=0.25)` — gentle CLIP hubness removal.
- `compute_adaptive_cutoff(scores, valid_mask, base_floor, explicit_min=None)` — z-score (`mean + 1.65 * std`) + gap floor, honoring explicit `Strict`/`Broad` presets.
- `fuse_hybrid_scores(semantic_ranked, text_matches, rerank_meta, wants_utility)` — Reciprocal Rank Fusion (`k=60`) with exact OCR/filename boost (`1.35`), soft clutter demotion when `not wants_utility`, and gentle favorite tie-breaker.

### Component 4: `backend/app/main.py`
Wire all 4 pieces inside `GET /api/search/semantic`:
- Fetch `known_folders` alongside `known_people`.
- Run `db.get_ocr_and_filename_matches(...)` in parallel via `asyncio.to_thread(...)`.
- Return OCR/filename matches even if `photo_embeddings` is empty or CLIP hits 0 results.
- Keep response format 100% backwards-compatible; optionally attach `match_source` (`"semantic" | "ocr" | "filename" | "hybrid"`).

### Component 5: `backend/tests/test_semantic_relevance.py` *(New)*
- `test_mean_centering_demotes_hub_vector`
- `test_adaptive_cutoff_rejects_flat_noise`
- `test_query_parser_folders_favorites_month_time`
- `test_hybrid_ocr_and_filename_fusion`
- `test_clutter_reranking`
- `test_locked_photos_excluded_from_ocr_search`

---

## 3. Verification Plan
```bash
cd backend && uv run --no-sync pytest -v
cd ../frontend && npx tsc --noEmit && npm run lint && bun x knip
```
Manual 10-query benchmark on `/photos?q=...` covering OCR receipts, filename fragments, folder+person combos, color+object, broad scenes, absent concepts, favorites, and explicit screenshot queries. Target latency: **< 60 ms** total.

---

## 4. Open Decisions Before Execution
1. Include optional `float16` in-memory matrix cache? (Recommended for 25k+ photo libraries.)
2. Softly demote (`-0.025`) vs completely hide screenshots/documents/blurry photos when `wants_utility=False`? (Plan defaults to soft demotion.)
