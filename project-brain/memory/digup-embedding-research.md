# Research: `ARahim3/DigUp` vs KwikPic — Embedding Models & Search Architecture

> Saved from research on `https://github.com/ARahim3/DigUp`, **EmbeddingGemma 2**, **SigLIP 2**, and KwikPic's current `Xenova/clip-vit-base-patch32` + PostgreSQL stack.

---

## 1. How `ARahim3/DigUp` Works

### Extraction & Chunking Pipeline
DigUp runs 100% on-device across macOS (Swift/SwiftUI) and Windows/Linux (Tauri + Rust). It segments diverse local media into logical, searchable chunks:

- **macOS Readers:** `ImageIO` (images), `PDFKit` (PDF pages), `AVFoundation` (video frames & audio), `Vision` (on-device OCR for screenshots/images).
- **Windows / Linux Readers:** `ffmpeg` (video/audio), `PDFium` (PDF pages), `stb` / `miniz`.
- **Chunking Strategy:**
  - **Photos** → 1 vector per image (+ Vision OCR text).
  - **Videos** → sampled video frames (anchored to exact timestamps).
  - **Audio** → ~30-second segments (anchored to exact timestamps).
  - **PDFs / Docs** → pages and text passages.
  - **Code** → dedicated code index skipping `.gitignore` / binaries / secrets (`.ssh`, keys, etc.).
- **Inference Runtime:** Runs **EmbeddingGemma 2** locally via **`llama.cpp`** inside a helper process that spins up during indexing and exits when idle.

### Database Storage
- Stores everything in a **single local SQLite file**:
  - **Vectors** for every picture, page, passage, video frame, and audio chunk.
  - **Keyword / FTS index** alongside the vectors.
  - Separate specialized index path for code files.
- **Incremental Indexing:** Tracks file modification metadata so only new or changed files are re-indexed.

### Text-Based Search Flow (Query Time)
1. A lightweight text-only portion of EmbeddingGemma 2 (~250 MB) loads into memory and embeds the user's natural-language query in milliseconds.
2. Runs **hybrid retrieval** combining:
   - **Vector similarity** against stored chunk embeddings in SQLite.
   - **Exact-word / keyword FTS matching** with an exact-match scoring boost (so invoice numbers, names, error codes, and screenshot text aren't missed by pure vector similarity).
3. Merges and ranks results, anchoring hits back to the exact file, page, or video/audio timestamp.

---

## 2. Embedding Model Comparison

| Dimension | KwikPic Current (`clip-vit-base-patch32`) | DigUp (`EmbeddingGemma 2`) | Alternative (`SigLIP 2`) |
| :--- | :--- | :--- | :--- |
| **Released / Era** | OpenAI, 2021 (legacy baseline) | Google DeepMind, late 2026 (Gemma 4 architecture) | Google, 2024–2025 |
| **Architecture** | Dual-tower ViT-B/32 + Text Transformer | Modular Multimodal Transformer (unified space) | Dual-tower ViT + Text Transformer (sigmoid loss) |
| **Active Size (Text + Image)** | ~150M params | **~440M params** (270M text + 170M vision; audio +300M optional) | ~86M–400M+ (variant-dependent) |
| **Vector Dimension** | 512-D (fixed) | **768-D** (native MRL truncation: `768 / 512 / 256 / 128`) | 768-D / 1152-D |
| **Context Window** | 77 tokens | **8,192 tokens** | 64–77 tokens |
| **Modalities** | Text + Image only | Text, Code, Image, Video, Audio (same vector space) | Text + Image only |
| **Multilingual Queries** | Weak (English-centric) | **Strong (100+ languages)** | Moderate–Strong |
| **Fine-grained Visual / Color / Objects** | Weak (coarse `patch32`) | **Strong** on complex descriptions & OCR/docs | **Very Strong** (best-in-class pure image-text alignment) |
| **Storage Efficiency** | 512 × float32 = 2 KB/photo | MRL 256d/512d → **up to 6× smaller** (1 KB at 256d) | 768 × float32 = 3 KB/photo |
| **KwikPic Runtime Fit** | Native **ONNX Runtime** (CoreML/CPU) | **`llama.cpp` / GGUF** (use BF16/FP32 or Q8_0, avoid FP16) | Native **ONNX Runtime** (drop-in for `clip_engine.py`) |

---

## 3. Will EmbeddingGemma 2 Work Locally on Mac?

**Yes — very well on Apple Silicon (M1/M2/M3/M4/M5)** using `llama.cpp` with **Metal GPU acceleration** (`-ngl 99`).

### Disk & Unified Memory (RAM) Footprint
- **Text-only (270M):**
  - BF16 / FP32: **~558 MB**
  - Q8_0 (8-bit, ~98.7% alignment accuracy vs BF16): **~310 MB**
  - Q4 / smaller quants: **~175–200 MB**
- **Full multimodal (740M — Text + Vision + Audio):**
  - BF16: **~1.4–1.5 GB**
- Runs comfortably on base **8 GB or 16 GB** Apple Silicon Macs.

### Important macOS / `llama.cpp` Caveats
1. **Avoid FP16:** Native FP16 can produce silent `NaN`s or degraded embeddings. Use **BF16**, **FP32**, or **Q8_0 GGUF**.
2. **Multimodal endpoint maturity:** `llama-server --embedding -ngl 99` works smoothly for **text/code** GGUF on Metal, whereas image/vision embedding via `/embedding` endpoints has had early community wrapper constraints depending on `llama.cpp` build version — verify vision embedding support before migrating KwikPic's backend.
3. **Matryoshka Truncation (MRL):** Truncating 768-D outputs to **256-D or 512-D** cuts Postgres `photo_embeddings` storage dramatically with minimal retrieval loss.
4. **Re-indexing required:** Switching from CLIP to either `EmbeddingGemma 2` or `SigLIP 2` requires re-embedding all existing photos (filter `load_all_photo_embeddings` by `model_name` so vectors never mix).

---

## 4. Key KwikPic Discovery & Recommended Path

In `backend/app/db.py`, KwikPic **already maintains** a PostgreSQL GIN full-text search index (`idx_photo_ocr_fts`) on `photo_ocr.extracted_text` — **but `/api/search/semantic` never queries it** (it is currently only used inside `/api/utilities/photos`).

### Recommended Phased Upgrade
1. **Option A — Quick Win (Zero Re-index):** Adopt DigUp's **hybrid search pattern** by merging `idx_photo_ocr_fts` + `filename ILIKE` into `/api/search/semantic` with an exact-match boost.
2. **Option B — `SigLIP 2` (ONNX Drop-in):** Best if KwikPic stays **photo-only** — keeps native ONNX Runtime (CoreML/CPU) with zero new `llama.cpp` sidecar.
3. **Option C — `EmbeddingGemma 2` (`llama.cpp` Sidecar):** Best if KwikPic adds **multilingual queries, long descriptions, or video/audio indexing**.

---

## 5. Inspected Live DigUp Storage on This Mac

Inspected read-only from `~/Library/Application Support/DigUp/`:

### Model Files (`Models/`, ~825 MB)
- `embeddinggemma-2-Q8_0.gguf` (**296 MB**) — text backbone
- `mmproj-embeddinggemma-2-Q8_0.gguf` (**529 MB**) — multimodal vision/audio projector
- `meta.fingerprint`: `google/embeddinggemma-2@bfcd298 llama.cpp-vectors1 text-q8_0+mmproj-q8_0 | photo140 shot280 page280 frame70/3.0s audio30.0/25.0s`
  - **140 tokens** per photo, **280 tokens** per screenshot/PDF page (2× detail for text!), **70 tokens** per video frame (every 3.0s), **30s** audio windows (25s stride).

### Measured Local Indexing Speed (`costs.json`)
- **184 images in 27.77 s (~6.6 images/sec)** on this Mac using `Q8_0` on Metal.

### `index.sqlite` Schema Highlights (8.3 MB for 6,305 files / 2,731 embedded images)
- **`files`**: tracks `id`, `path`, `kind` (`image`, `screenshot`, `video`, `audio`, `pdf`, `doc`), `size`, `mtime`, **`inode` + `device`** (detects moved files), `state`, `info` JSON (`width`, `height`, `taken`).
- **`segments`** (1-to-many per file):
  - `image` (`modality='image'`): **768 × `float16` L2-normalized = 1,536 bytes/image** (25% smaller than KwikPic's 512 × `float32` = 2,048 bytes, while carrying 50% more dimensions).
  - `name` (`modality='none'`): filename text for FTS5.
  - `ocr` (`modality='none'`): run selectively on `screenshot` / scan files (19 screenshots → 19 OCR segments).
- **`fts` (FTS5)**: `fts5(name, body, original UNINDEXED, tokenize="porter unicode61 remove_diacritics 2 ...")` for stemmed, diacritic-insensitive keyword search alongside vectors.
- **`meta`**: stores `vector_source` / `fingerprint` to safely detect model or parameter changes before mixing vectors.

