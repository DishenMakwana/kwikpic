# KwikPic AI Feature Roadmap

Researched comparable local/cloud photo management apps (Immich, PhotoPrism, Apple Photos, Google Photos, Facet, FilterPixel, ShotSieve) for high-impact local-first features tailored to KwikPic's CoreML/ONNX + PostgreSQL + `2048px` WebP preview architecture.

| # | Feature | User Value | Effort | Status | Shipped Commit / Date |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **Local CLIP Semantic Search (+ Hybrid OCR/FTS RRF)** | Natural-language search combining `Xenova/clip-vit-base-patch32` with `photo_ocr` FTS, filename, folder, people & date parsing | Medium | **Completed** | `4b2e19f` (2026-12-12), upgraded `ca37aa6` (2026-12-29) |
| 2 | **Smart Duplicate & Burst Shot Culling** | Cross-folder SHA-256 + cosine similarity + timestamp burst grouping with auto-recommended keepers & safe Trash deletion | Medium | **Completed** | `8d703b7` (2026-12-13), cached `9020680` (2026-12-25) |
| 3 | **Unknown Face Auto-Clustering** | Groups unnamed 512-D ArcFace faces into `Suggested People` with 1-click naming & persistent dismissals | Medium | **Completed** | `427488d` (2026-12-14) |
| 4 | **Interactive GPS Map Explorer** | Dark-mode MapLibre GL map (`maplibre-gl` `^6.21.0`) clustering EXIF GPS-tagged photos with folder/person filters | Low–Med | **Completed** | `7bac74c` (2026-12-15), cached `fd9e28e` (2026-12-27) |
| 5 | **Memories & Event Highlights** | Daily rotating thematic & anniversary reels backed by `memory_interactions` + story preview & modal | Low | **Completed** | `0bfd70f` (2026-12-16), cached `4dfa20d` (2026-12-28) |

## Additional Shipped Milestones (Beyond Initial 5)
- **Manual & Smart Rule-Based Albums** (`b3b7826`, 2026-12-17)
- **Utilities & Local OCR (`photo_ocr` + Apple Vision / RapidOCR)** (`0dfa326`, 2026-12-18)
- **Library Insights Analytics** (`355fb62`, 2026-12-19)
- **AI Things & Scenes Explorer (12 curated slugs)** (`0c9668b`, 2026-12-20)
- **Best Shots Aesthetic & Quality Ranking** (`280df55`, 2026-12-21)
- **Collage & Slideshow Video Studios** (`e6c5107`, 2026-12-22)
- **Cross-Platform macOS + Windows Support** (`c7cd079`, 2026-12-24)
