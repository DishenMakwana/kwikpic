# Next-Level Feature Proposals for KwikPic (5 New Ideas)

> **Excluded (Already Implemented):** Face Search (`/`), Gallery + CLIP Semantic Search + Color Mood Search (`/photos`), Favorites (`/favorites`), Explore Scenes & Things (`/explore`), Custom Albums (`/albums`), Daily Rotating Memories (`/memories`), People & Suggested People (`/people`), Places Map (`/places`), Duplicate Cleaner (`/culling`), Smart Utilities & Local OCR (`/utilities`), Library Insights (`/insights`), Hidden Photos (`/locked`), Google Photos Sync (`/google-photos`), Photo Library (`/library`).  
> **Excluded (Per Request):** Trash / 30-day cooling bin, Side-by-Side Photo Compare.

---

## Top 5 Next-Level Features (Researched from Google Photos, Apple Photos, Narrative Select, Peakto & Lightroom)

| # | Feature | Inspiration | Why It’s Next-Level for KwikPic | Effort |
|---|---|---|---|---|
| **1 (Recommended)** | **AI Aesthetic Score & "Best Shots" Curation** (`/best-shots`) | Narrative Select, Lightroom *Smart Previews* | Combines local CLIP aesthetic prompts + face sharpness/expression + exposure balance to score every photo `0–100`, automatically surfacing your **top 10% hero shots** from huge folders (e.g., 12,986 wedding photos → top 250 masterpieces) | Med |
| **2** | **Smart Rule-Based Albums** (inside `/albums`) | Apple Photos *Smart Albums*, Peakto, Lightroom *Smart Collections* | Create live auto-updating albums from rules (*Person + Color Swatch + Camera/Lens + Date Range + Favorite + Min Size*) evaluated dynamically via SQL as new photos sync | Med |
| **3** | **Trip & Route Itinerary Timeline** (`/trips` + `/places`) | Polarsteps, Apple Photos *Trips* | Groups geotagged + timestamped photos into multi-day **Trips**, draws chronological **route lines** on MapLibre GL, and renders day-by-day travel chapters | Med |
| **4** | **Collage & Slideshow Video Studio** (`/studio` + SelectionDock) | Google Photos *Creations*, Apple *Memory Movies* | Turns any Album, Memory, or selected photos into a **custom Collage** (Bento, Polaroid, Editorial) or **MP4/WebM Slideshow Video** (Ken Burns zoom + captions) 100% locally | Med–High |
| **5** | **Non-Destructive Photo Editor & Film Presets** (in `PhotoLightbox`) | Apple Photos *Edit*, Mylio *Quick Edits* | Crop/straighten, exposure/contrast/warmth/saturation sliders & presets stored as non-destructive JSON recipes in PostgreSQL with **Revert** & **Export Copy** | Med–High |

---

## Detailed Breakdown of Each Option

### 1. AI Aesthetic Score & "Best Shots" Curation (`/best-shots`)
- **How it works locally:** Uses KwikPic's already-loaded `ClipEngine` (`photo_embeddings` already in DB!) against positive/negative aesthetic prompt ensembles (*"well-composed sharp vibrant professional photograph"* vs *"blurry dark cluttered accidental snapshot"*), combined with `overall_blur_score`, face `det_score`, and resolution/aspect ratio.
- **User value:** Instantly finds the single best 100–300 frames out of a 10,000+ photo event without manual scrolling.

### 2. Smart Rule-Based Albums (inside `/albums`)
- **How it works:** Extends `albums` with `rules_json` (`is_smart = TRUE`). Rules compile into parameterized SQL (`people`, `colors`, `folder_id`, `camera_model`, `date_from`/`date_to`, `is_favorite`, `min_file_size`).
- **User value:** Zero-maintenance albums like *"Nenu · Gold/Haldi · Sony A7M4"* or *"Favorites > 5 MB"* that stay up to date automatically.

### 3. Trip & Route Itinerary Timeline (`/trips` + `/places`)
- **How it works:** Clusters `gps_latitude`/`gps_longitude` + `taken_at` into distinct trips (time gap > 48h or distance jump), renders connected GeoJSON route lines on the existing `PlacesMapCanvas` (`maplibre-gl`), and generates day-by-day stop cards.
- **User value:** Turns raw GPS pins in `/places` into an interactive travel journal.

### 4. Collage & Slideshow Video Studio (`/studio`)
- **How it works:** Browser Canvas / MediaRecorder (or backend FFmpeg/PIL) renders selected photos into downloadable **high-res PNG Collages** or **Ken Burns Slideshow Videos** with date/title overlays.
- **User value:** Share-ready output directly from KwikPic without opening external editing apps.

### 5. Non-Destructive Photo Editor & Presets (`PhotoLightbox`)
- **How it works:** Adds a `photo_edits` table storing `{ crop, rotation, brightness, contrast, saturation, warmth, preset }`. Applies live CSS/Canvas rendering in Lightbox/Gallery and exports full-res JPEG/PNG on demand while keeping originals untouched.
- **User value:** Quick color/crop polish right inside KwikPic.
