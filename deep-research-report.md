# Face Search Web App on macOS (Local) — `kwikpic`

We propose building a local, privacy-preserving web application on macOS that lets a user select a reference face photo and search/filter all photos in a local folder for that person. The app scans the photo folder, detects faces in each image, computes face embeddings, and indexes them locally in SQLite. When the user uploads a reference image, the app computes its face embedding and finds similar faces above a chosen similarity threshold. All processing is done **100% locally**—no cloud APIs, no external uploads.

Below we detail the updated architecture (**Next.js 16.4.6** frontend + **Python 3.12 / FastAPI** backend), face detection/recognition libraries (with Apple Silicon CoreML acceleration), image format support (`.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`), matching strategy, API & SSE streaming design, implementation details, testing, security, and packaging.

---

## Architecture & Technology Stack

- **Frontend:** **[Next.js `16.4.6`](https://nextjs.org/)** (App Router, React 19, TypeScript, Tailwind CSS v4).
  - Configured with `next.config.ts` `rewrites()` to proxy `/api/*` requests directly to the local Python backend (`http://127.0.0.1:8000/api/:path*`), avoiding cross-origin friction while keeping the backend bound strictly to `127.0.0.1`.
  - Configured with `images: { unoptimized: true }` so local thumbnails and converted `.HEIC` images served by FastAPI render directly without Next.js image-optimizer overhead.
- **Backend:** **Python `3.12+` with [FastAPI](https://fastapi.tiangolo.com/) & Uvicorn** (managed via `uv`). FastAPI provides async request handling, `UploadFile` multipart parsing, `BackgroundTasks` for folder indexing, `StreamingResponse` for Server-Sent Events (SSE) scan progress, and automatic OpenAPI validation.
- **Face Processing Engine:** **[InsightFace](https://pypi.org/project/insightface/) (`buffalo_l` — RetinaFace + ArcFace 512-D)** running on **`onnxruntime`**.
  - On Apple Silicon (`arm64`), official `onnxruntime` macOS wheels include **`CoreMLExecutionProvider`** out of the box, accelerating inference on the Apple Neural Engine (ANE) and GPU with seamless fallback to `CPUExecutionProvider`.
  - Unlike `face_recognition` (`dlib`), InsightFace installs via prebuilt wheels without requiring `cmake` or compiling C++ extensions. (`face_recognition` remains a documented optional alternative if `brew install cmake` is available.)
- **Database & Cache:** **SQLite** (WAL mode) storing photo metadata (`path`, `mtime`, `width`, `height`, `face_count`) and normalized 512-D float32 face embeddings as `BLOB`s, paired with a local JPEG thumbnail cache (`data/thumbs/`).
  - For personal libraries (thousands to tens of thousands of photos), vectorized NumPy cosine similarity over pre-normalized embeddings runs in milliseconds. For massive libraries (100k+ faces), an approximate nearest-neighbor index like [Faiss](https://github.com/facebookresearch/faiss) can be added later.

---

## Face Detection and Recognition Options

We must detect faces in each photo and compute a numeric embedding vector for matching:

- **InsightFace (`buffalo_l` — Recommended Primary):**
  - Combines **RetinaFace** (high-precision face detection + 5-point landmarks, handles small and angled faces well) with **ArcFace** (512-D L2-normalized embeddings, ~99.83% on LFW).
  - Runs via `onnxruntime` using `["CoreMLExecutionProvider", "CPUExecutionProvider"]` on Apple Silicon.
  - Note on licensing: InsightFace library code is MIT; pre-trained `buffalo_l` models are restricted to non-commercial/research/personal use, which fits a personal local app.
- **`face_recognition` (`dlib`-based — Optional Alternative):**
  - Wraps `dlib` C++ HOG/CNN detection and ResNet 128-D embeddings (~99.8% on LFW, MIT/Boost license).
  - Runs on CPU on macOS and requires `brew install cmake` to compile `dlib` from source.

---

## Local-Only Privacy

Because this is a personal app, **all processing remains on your Mac**:
- No cloud APIs or external telemetry are used; image data and embeddings never leave the machine.
- The FastAPI backend binds strictly to `127.0.0.1:8000` (localhost only).
- Note: InsightFace downloads the `buffalo_l` ONNX model pack once on first initialization into `~/.insightface/models/buffalo_l/` and then runs 100% offline.

---

## Photo Indexing & Supported Image Formats

When the user triggers a folder scan, the backend recursively walks the chosen directory for supported formats: **`.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`, `.heif`**.

- **HEIC & EXIF Handling:** Uses **`pillow-heif`** (`register_heif_opener()`) + **Pillow** (`ImageOps.exif_transpose`) so Apple iPhone `.HEIC` photos and rotated JPEGs decode accurately.
- **Incremental Scanning:** Stores each file's `mtime` in SQLite (`photos` table). Subsequent scans skip unchanged files and prune deleted files automatically.
- **Thumbnail Caching:** Generates a 400px-max JPEG thumbnail in `data/thumbs/{photo_id}.jpg` during indexing (or on-demand) so the Next.js UI renders `.HEIC` and high-res photos instantaneously.

---

## Similarity Threshold & Matching Strategy

With ArcFace 512-D L2-normalized embeddings, matching uses **cosine similarity**:

$$\text{similarity}(q, e) = q \cdot e \in [-1, 1]$$

- **Default Threshold:** `0.40` cosine similarity is a balanced starting point for ArcFace (`0.35` recalls more distant/angled matches; `0.50+` is stricter with fewer false positives).
- **Multi-Face Reference Support:** If the uploaded reference photo contains multiple faces, the backend returns all detected reference bounding boxes and allows the user to click which face to search for (`face_index`).
- **Vectorized Search:** All indexed embeddings are loaded into a `(N, 512)` `float32` NumPy matrix and compared against the query vector via a single matrix-vector dot product (`embeddings @ query`), sorting matches by descending similarity.

---

## API & Frontend Design

### Backend Endpoints (FastAPI on `127.0.0.1:8000`)

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Health check & active ONNX execution providers |
| `GET` | `/api/stats` | Indexed photo count, face count, and last scanned folder |
| `POST` | `/api/index` | Start background recursive scan for `{ "folder_path": "..." }` |
| `GET` | `/api/index/events` | SSE (`text/event-stream`) live scan progress (`processed`, `total`, `current_file`, `faces_found`, `status`) |
| `POST` | `/api/search` | Multipart upload (`file`, `threshold`, `face_index`) returning matched photos, boxes, and similarity scores |
| `GET` | `/api/thumbnails/{photo_id}` | Serve cached JPEG thumbnail by `photo_id` |
| `GET` | `/api/images/{photo_id}` | Serve full-resolution image by `photo_id` (auto-converts `.HEIC` to JPEG for browser display) |

### Frontend (`Next.js 16.4.6` on `localhost:3000`)

- **Folder Scanner Bar:** Input for local macOS folder path, **Scan Folder** action, live SSE progress bar, and library stats badge.
- **Reference Uploader & Controls:** Drag-and-drop / file picker for the reference photo, interactive face selector when multiple faces are detected in the reference image, and a live similarity threshold slider (`0.20`–`0.80`).
- **Results Grid & Lightbox:** Responsive photo grid displaying thumbnails, similarity score badges, toggleable face bounding-box overlays, and a full-resolution lightbox modal with copyable local file path.

---

## Project Structure

```text
kwikpic/
├── deep-research-report.md
├── README.md
├── dev.sh                     # Starts FastAPI (127.0.0.1:8000) + Next.js (localhost:3000)
├── backend/
│   ├── pyproject.toml         # uv-managed Python 3.12 dependencies
│   ├── app/
│   │   ├── config.py
│   │   ├── db.py
│   │   ├── main.py
│   │   └── services/
│   │       ├── face_engine.py
│   │       ├── image_loader.py
│   │       └── indexer.py
│   └── tests/
│       └── test_api.py
└── frontend/
    ├── package.json           # next@16.4.6, react@19, tailwindcss@4
    ├── next.config.ts         # /api/* rewrite proxy + unoptimized images
    └── src/
        ├── app/
        │   ├── layout.tsx
        │   ├── page.tsx
        │   └── globals.css
        ├── components/
        ├── lib/api.ts
        └── types/face-search.ts
```

---

## Testing Strategy

- **Backend (`pytest`):** Unit and API tests using FastAPI `TestClient` with a deterministic mock `FaceEngine` to verify SQLite schema, incremental `mtime` skipping, deleted-file pruning, cosine similarity ranking, threshold filtering, invalid folder error handling, and ID-based image serving.
- **Frontend (`npm run build`):** Verifies Next.js `16.4.6` TypeScript compilation, App Router bundling, and `next.config.ts` configuration.
- **Manual E2E:** Scan a local folder containing `.jpg`, `.png`, `.webp`, and `.heic` photos, upload a reference face, tune the threshold slider, and verify bounding boxes and lightbox rendering.

---

## Security Considerations

- **Localhost-only Binding:** FastAPI binds to `127.0.0.1:8000` and Next.js proxies `/api/*` locally; CORS is restricted to `http://localhost:3000` and `http://127.0.0.1:3000`.
- **No Arbitrary Path Traversal:** Image and thumbnail endpoints accept integer `photo_id` values resolved strictly from SQLite rather than raw filesystem paths in URLs.
- **Input Validation:** Reference uploads are validated as readable images with bounded size; `pillow-heif` is kept up to date (addressing historical `libheif` CVEs such as CVE-2026-84383).
- **Sensitive Biometric Data:** Face embeddings in `data/faces.db` are kept locally in the workspace `data/` directory (gitignored).

---

## Limitations

- **Face Variations:** Extreme angles, heavy occlusion (masks/sunglasses), motion blur, or significant age differences can lower similarity scores; lowering the threshold to `0.30–0.35` helps recall at the cost of more false positives.
- **First-Run Model Download & CoreML Compile:** InsightFace fetches `buffalo_l` once (~300 MB) and CoreML compiles `.mlmodelc` caches on first run, causing a one-time startup delay; subsequent runs are fast.
- **No RAW Decoding in MVP:** Camera RAW formats (`.CR2`, `.NEF`, `.ARW`) are excluded from the MVP and can be added later via `rawpy`.
