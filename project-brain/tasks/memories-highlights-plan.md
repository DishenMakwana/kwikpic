# Implementation Plan: Option 4 — Memories & Event Highlights (`/memories`)

## Goal Description
Add **Memories (`/memories`)** to KwikPic: an automated local-first **storytelling & event highlight curator** inspired by **Apple Photos "For You"**, **Google Photos Memories**, and **Immich Memories**. It turns 10 years of indexed photos (`2016–2026`) into curated hero-shot reels with an interactive **Story / Slideshow Player**, using KwikPic's existing `taken_at`, `faces` quality metrics (`blur_score`, `yaw_ratio`, `det_score`), `people` (`is_pinned`), `synced_folders`, and `score_photo_quality` (`culling.py`).

---

## Live Codebase & Data Research Findings
Audited against `kwikpic` PostgreSQL:
- **Date Span:** `2016-04-04` to `2026-12-04` (`10` distinct years, `18,554` photos).
- **Important Empty-Day Insight:** On `Dec 7–13` (`This week across years`), there are **`0` photos**. Relying solely on `"On This Day"` would leave `/memories` empty on many calendar dates.
- **High-Density Event Clusters Detected:**
  - `2026-02-01` to `2026-02-03`: **`13,354` photos** (Wedding)
  - `2025-05-04` to `2025-05-05`: **`1,992` photos**
  - `2025-10-02`: **`500` photos**
  - `2019-05-07`: **`216` photos**
  - `2019-10-29`: **`184` photos**
- **Conclusion:** Memories must combine **4 complementary memory generators** (On This Day, Major Event Highlights, People Spotlights, and Year-in-Review), always deduplicating bursts (time-spacing / `score_photo_quality`) so every reel surfaces crisp, diverse hero shots.

---

## Architecture Overview

```mermaid
flowchart TD
    DB["PostgreSQL (photos, faces, people, synced_folders)"] --> ENG["Memories Engine (memories.py)"]
    ENG --> M1["1. On This Day / This Week (month/day ± 3 across past years)"]
    ENG --> M2["2. Major Event Highlights (high-density days >= 40 photos, top hero shots)"]
    ENG --> M3["3. People Spotlights (pinned/top people best portraits)"]
    ENG --> M4["4. Year in Review (best-of highlights per year)"]
    M1 & M2 & M3 & M4 --> DEDUP["Time-Spaced Hero Picker (score_photo_quality + min 30s gap)"]
    DEDUP --> API["GET /api/memories"]
    API --> UI["/memories Page: Cover Cards Carousel + Story Slideshow Player + Timeline"]
```

---

## Proposed Changes

### 1. Backend Memories Engine (`backend/app/services/memories.py`) [NEW]

#### [NEW] [memories.py](file:///Users/dishen/Downloads/kwikpic/backend/app/services/memories.py)
- Reuse `score_photo_quality` from `app.services.culling`.
- **`_pick_diverse_hero_shots(items, limit=18, min_gap_seconds=30)`:**
  - Sorts candidates by `score_photo_quality(item)` descending.
  - Greedily selects up to `limit` photos while enforcing `abs(ts - picked_ts) >= min_gap_seconds` within the same folder so burst shots don't repeat in a highlight reel.
- **4 Curated Memory Types:**
  1. **`on_this_day`:** Photos matching `(month, day ± 3)` from previous years (`year < current_year`), grouped by year (`"1 Year Ago"`, `"7 Years Ago"`).
  2. **`event`:** Top event windows detected by clustering consecutive days with `>= 40` photos (e.g., `Feb 1–3, 2026 · Wedding`, `May 4–5, 2025`), picking top `20` diverse hero shots per event.
  3. **`person`:** Up to `6` top/pinned saved people (`is_pinned DESC, photo_count DESC`), picking top `15` sharpest frontal portraits per person (`"Spotlight: Dishen"`, `"Spotlight: Dishu & Nenu"`).
  4. **`year`:** Top `15` hero shots per distinct year (`"Best of 2026"`, `"Best of 2025"`, etc.).

---

### 2. Database & FastAPI Endpoint (`backend/app/db.py`, `backend/app/main.py`)

#### [MODIFY] [db.py](file:///Users/dishen/Downloads/kwikpic/backend/app/db.py)
- Add `get_memory_source_data(target_month: int, target_day: int)` returning:
  - `on_this_day` candidates (`month/day ± 3` in prior years)
  - `event_days` (`DATE(taken_at)` clusters with `>= 40` photos + folder label)
  - `top_people_highlights` (top/pinned people + their highest-`similarity` & highest-`blur_score` photos)
  - `year_highlights` (top quality-scored candidates per year)

#### [MODIFY] [main.py](file:///Users/dishen/Downloads/kwikpic/backend/app/main.py)
- Add `GET /api/memories?month=...&day=...` returning `{ generated_at, memories: [{ id, kind, title, subtitle, cover_photo_id, photo_count, photos: [...] }] }`.
- Cache result in memory (invalidated on `index` / `delete` / `favorite` / `people` mutations).

---

### 3. Frontend Types, API & UI (`frontend/src/`)

#### [MODIFY] [face-search.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/types/face-search.ts), [components.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/types/components.ts), [api.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/lib/api.ts)
- Add `MemoryCollection`, `MemoriesResponse`, `MemoriesClientProps`, `MemoryStoryModalProps`, and `fetchMemories()`.

#### [MODIFY] [Sidebar.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/components/Sidebar.tsx)
- Add **`Memories`** (`/memories`, `Sparkles` or `Film` / `Clock` icon) to `navItems`.

#### [NEW] [page.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/app/memories/page.tsx), [loading.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/app/memories/loading.tsx), [MemoriesClient.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/components/MemoriesClient.tsx), [MemoryStoryModal.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/components/MemoryStoryModal.tsx)
- **Memories Grid:** Rich cover cards with `2048px` smart-preview / thumbnail hero image, gradient overlay, title (`"Feb 2026 · Wedding"`, `"Spotlight: Dishu & Nenu"`), photo count, and **Play Story** button.
- **Interactive Story / Slideshow Player (`MemoryStoryModal.tsx`):**
  - Top segmented progress bars (like Apple Photos / Google Photos Stories).
  - Auto-advances every `4s` with Play/Pause toggle, `←` / `→` / `Esc` keyboard support, tap left/right edges, **Favorite** star toggle, and **View All in Grid** toggle to browse the memory's photos in `<PhotoTimelineView>` + `<PhotoLightbox>`.

---

## Verification Plan
1. **Backend (`backend/tests/test_memories.py`):**
   - Test `_pick_diverse_hero_shots` enforces time-spacing (`>= 30s`) and prefers `is_favorite` + high `blur_score`.
   - Test `GET /api/memories` returns event, person, and year reels cleanly.
   - Run `/Users/dishen/Downloads/kwikpic/backend/.venv/bin/pytest -v`.
2. **Frontend:** `npx tsc --noEmit`, `npm run lint`, and `bun x knip`.
