# KwikPic AI Feature Roadmap

Researched comparable local/cloud photo management apps (Immich, PhotoPrism, Apple Photos, Google Photos, Facet, FilterPixel, ShotSieve) for high-impact local-first features tailored to KwikPic's CoreML + PostgreSQL + 2048px WebP preview architecture.

| # | Feature | User Value | Effort | Fit with KwikPic |
|---|---|---|---|---|
| 1 | **Local CLIP/SigLIP Semantic Search** | Search by text: `"haldi ceremony"`, `"bride dancing"`, `"sunset beach"`, `"cake cutting"` — 100% local via ONNX CoreML | Medium | High — leverages existing `CoreMLExecutionProvider`, `480px`/`2048px` previews, and RAM matrix pattern |
| 2 | **Smart Duplicate & Burst Shot Culling** | Group burst wedding shots taken within 2–3s, score sharpness/eyes-open/blur, auto-pick best frame | Medium | High — already has `compute_face_blur_score`, `det_score`, and `taken_at` |
| 3 | **Unknown Face Auto-Clustering** | Group unnamed faces (HDBSCAN/cosine) into `"Suggested People"` to name new guests in 1 click | Medium | High — already has `512-D` ArcFace embeddings in `kwikpic.faces` |
| 4 | **Interactive GPS Map Explorer** | World/city map clustering photos by `gps_latitude` / `gps_longitude` | Low–Med | Medium — GPS columns already stored in `kwikpic.photos` |
| 5 | **Memories & Event Highlights** | Auto-curated `"On This Day"` / event highlight reels | Low | Medium — uses `taken_at`, `is_favorite`, `face_count` |

## Selected Priority
- **Option 1 (Local CLIP Semantic Search)** — see [semantic-search-plan.md](semantic-search-plan.md).
