# New Feature Candidates for KwikPic (Post-Utilities & Insights)

> **Excluded (Already Implemented):** Face Search (`/`), Gallery & CLIP Semantic Search (`/photos`), Favorites (`/favorites`), Custom Albums (`/albums`), Daily Rotating Memories (`/memories`), People & Suggested People (`/people`), Places Map (`/places`), Duplicate Cleaner (`/culling`), Smart Utilities & Local OCR (`/utilities`), Library Insights (`/insights`), Hidden Photos (`/locked`), Google Photos Sync (`/google-photos`), Photo Library (`/library`).  
> **Excluded (User Declined):** Side-by-Side Photo Compare (`/compare`), Trash / Recycle Bin (`/trash`).

---

## Top 4 Fresh Feature Candidates

| Option | Feature | Inspiration | Why It Fits KwikPic | Effort |
|---|---|---|---|---|
| **A (Recommended)** | **AI "Things & Scenes" Explorer** (`/explore`) | Apple Photos *Categories* & PhotoPrism *Things* | Uses KwikPic's **already-computed CLIP embeddings** to auto-group the library into visual categories (*Weddings & Ceremonies, Food & Dining, Landscapes & Nature, Portraits, Night & Fireworks, Architecture, Pets, Vehicles*) with 0 extra ML models | Low–Med |
| **B** | **Dominant Color & Mood Search** (`/colors` + Gallery Swatches) | PhotoPrism *Colors* & Behance/Unsplash | Extracts top 3 dominant colors per photo from existing thumbnails so users can filter by color swatches (e.g., *Haldi Yellow, Red Bridal, Emerald, Night/Dark, Monochrome*) | Med |
| **C** | **Smart Rule-Based Albums** (inside `/albums`) | Apple Photos *Smart Albums* & Lightroom *Smart Collections* | Auto-updating albums driven by rules (*Person + Camera + Date Range + Favorite + Min Megapixels + Folder*) evaluated dynamically via SQL | Med |
| **D** | **Non-Destructive Photo Editor** (in `PhotoLightbox`) | Apple Photos *Edit* & Mylio *Quick Edits* | Crop, rotate/save, exposure/contrast/warmth/vibrance sliders & presets stored as non-destructive edit recipes in PostgreSQL + Export Edited Copy | Med–High |

---

## Brief Overview of Each Option

### Option A — AI "Things & Scenes" Explorer (`/explore`)
- **How it works:** Runs fast dot-product similarity in PostgreSQL/NumPy between existing `clip_embeddings` and curated scene prompt vectors, caching category counts and cover thumbnails.
- **UI:** Clean visual category cards (similar to `/memories` and `/people`) showing cover collage + photo count, clicking through to `/explore/[category]` with full `PhotoTimelineView`, `SelectionDock`, and sorting.

### Option B — Dominant Color & Mood Search
- **How it works:** Extracts dominant LAB/RGB palette from existing `480px` thumbnails into a `photo_colors` column/table, mapping to 10–12 perceptual color buckets + Monochrome/B&W detection.
- **UI:** Interactive color-swatch bar in Gallery & `/explore` to filter matching photos in milliseconds.

### Option C — Smart Rule-Based Albums
- **How it works:** Extends `albums` with optional `rules_json` (`is_smart = TRUE`). When opened, `/albums/[id]` evaluates the JSON rule tree against `photos` + `faces` (`is_locked = FALSE`).
- **UI:** "New Smart Album" builder modal inside `/albums` with live matching-photo count preview before saving.

### Option D — Non-Destructive Photo Editor
- **How it works:** Stores `{ crop, rotation, brightness, contrast, saturation, warmth, preset }` in a `photo_edits` table. Renders live CSS/Canvas/WebGL preview in `PhotoLightbox` and exports full-res edited JPEG/PNG on demand.
- **UI:** "Edit" button in `PhotoLightbox` toolbar with Reset/Revert to Original anytime.
