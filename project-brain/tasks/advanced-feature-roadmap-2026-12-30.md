# KwikPic Advanced Feature Roadmap — 2026-12-30

> **Status:** Deferred / proposed for future implementation.  
> **Source review:** Current working tree at HEAD `7b071b3` (41 added, 46 modified, 1 deleted staged paths at initial check).  
> **Scope:** Feature discovery, competitor research and task planning only. No application code, database, photos, albums, embeddings, configuration, task history or existing staged files changed.  
> **Format:** [Task Record Template](../templates/task-template.md) + [Task Plan Template](../templates/plan-template.md). Every proposed task is independently selectable. Proposed paths and API contracts must be checked against the repository before implementation.

## 1. Existing feature inventory

Reviewed the live route tree, `backend/app/main.py`, `backend/app/db.py`, relevant services and frontend components, current feature/page docs, and existing task roadmaps. The feature index documents 15 domains, 22 App Router pages, 75 FastAPI endpoints, 16 services, and 13 PostgreSQL tables. Source inspection confirms the listed feature families. Runtime behavior and tests were not exercised.

| Existing domain | Current capabilities (do not duplicate) | Source and documentation |
| --- | --- | --- |
| Face Search | Reference-face and saved-person search, solo/group filters, face crops | `POST /api/search`, `face_engine.py`, [face search](../features/face-search/README.md) |
| Gallery and semantic search | CLIP + OCR, filename/folder, people/date/camera filters, RRF, adaptive relevance, favorites, ZIP, OS Trash | `semantic_ranker.py`, `query_parser.py`, `SyncedPhotosView.tsx`, [gallery](../features/gallery-and-semantic-search/README.md) |
| Explore | Twelve curated visual categories | `explore.py`, [Explore](../features/explore-scenes/README.md) |
| Best Shots | Aesthetic and quality ranking | `best_shots.py`, [Best Shots](../features/best-shots/README.md) |
| People | Named people, references, clustering, groups, timelines | `face_clustering.py`, [people](../features/people-and-clustering/README.md) |
| Places | GPS points, clusters and location-based gallery | `GET /api/places/points`, [Places](../features/places-map/README.md) |
| Memories | Rotating memory groups, story/preview, saved/dismissed state | `memories.py`, [memories](../features/memories/README.md) |
| Albums | Manual albums, smart rules, cover and ZIP export | `albums`, `album_photos`, [albums](../features/albums-and-smart-albums/README.md) |
| Studios | Interactive collage renderer and slideshow video export | `collageRenderer.ts`, `slideshowRenderer.ts`, [collage](../features/collage-studio/README.md), [slideshow](../features/slideshow-studio/README.md) |
| Culling | Duplicate detection, burst groups, suggested keepers, safe OS Trash | `culling.py`, [culling](../features/duplicate-culling/README.md) |
| Utilities | Local Vision/RapidOCR, image classification, blur checks and OCR index | `utilities.py`, `utilities_backfill.py`, [utilities](../features/utilities-and-ocr/README.md) |
| Insights | Library metrics, distribution and storage statistics | `get_library_insights`, [insights](../features/library-insights/README.md) |
| Google Photos | Multi-account Picker, Takeout import and progress | `google_picker.py`, `takeout_importer.py`, [Google sync](../features/google-photos-sync/README.md) |
| Photo Library | Manual incremental/force scan, external disk status, 480px thumbnail, 2048px WebP preview, SSE, CLIP backfill | `indexer.py`, `FolderScanner.tsx`, [library](../features/photo-library-and-lightbox/README.md) |
| Photo Lightbox | Global viewing, EXIF display, face strip, URL synchronization, reveal/download | `PhotoLightbox.tsx`, `lightboxUrl.ts`, [lightbox](../features/photo-library-and-lightbox/README.md) |

### 1.1 Existing roadmap exclusions and carry-forward

- Do not propose side-by-side Compare or an in-app Trash / Recycle Bin. [next-feature-candidates.md](next-feature-candidates.md) explicitly records both as user-declined. Keep current OS Trash behavior.
- Do not revive the removed dominant-color columns or an old color dashboard. Current semantic color reranking is not a reason to restore the old schema.
- Do not describe albums, Best Shots, Explore, memories, OCR, collage, slideshow, or standard CLIP text search as new.
- Locked-photo filtering remains mandatory. The old roadmap described a vault UI, but current documentation states no exposed toggle. Do not assume a complete vault exists or reinstate its old proposal.
- Two previously proposed features remain candidates: **Non-destructive photo editor and film presets** and **Trip & route itinerary timeline**. See [next-level-features-proposal.md](next-level-features-proposal.md). No matching editor or Trips route was found. Do not create duplicate task specifications for them here. If selected later, reconcile their existing plans and use the current architecture.
- No current video-library indexing is documented or found in the extension allowlist. The existing slideshow studio generates video; it is not a local video catalog.
- Preserve current working-tree changes. This file is a separate future backlog, not a replacement for previous roadmaps, active tasks, or completion history.

## 2. Competitor research

Official documentation reviewed on 2026-12-30. The following features are publicly described; paid products were not installed or tested. Design inspiration only. Do not copy vendor assets, proprietary algorithms, UI, or customer metadata.

| Provider | Public feature evidence | KwikPic opportunity |
| --- | --- | --- |
| Adobe Lightroom Classic | [Export workflow](https://helpx.adobe.com/lightroom-classic/desktop/export-photos/exporting-photos-basic-workflow.html?linkId=100000280644090), [file naming, size, metadata options](https://helpx.adobe.com/lightroom-classic/desktop/export-photos/export-files-disk-or-cd.html) | Local batch export with original names, quality, dimensions, and explicit metadata policy |
| Adobe Lightroom Classic | [Locate missing photos/folders](https://helpx.adobe.com/lightroom-classic/desktop/manage-catalogs-and-files/locate-missing-photos.html), [metadata actions](https://helpx.adobe.com/lightroom-classic/desktop/organize-photos-in-lightroom-classic/metadata-basics-actions.html), [keywords](https://helpx.adobe.com/lightroom-classic/desktop/organize-photos-in-lightroom-classic/keywords.html) | Preserve catalog identities on drive/folder changes; add user tags and portable metadata |
| digiKam | [Find Similar Image](https://docs.digikam.org/en/left_sidebar/similarity_view.html), [Batch Queue Manager](https://docs.digikam.org/en/batch_queue/base_tools.html) | Whole-image reference search distinct from face matching; local export queue |
| Immich | [External libraries](https://docs.immich.app/features/libraries/), [tags](https://docs.immich.app/features/tags/), [backup and restore](https://docs.immich.app/administration/backup-and-restore/) | Opt-in incremental folder watch, searchable labels, catalog backup separate from original files |
| PhotoPrism | [Stacks](https://docs.photoprism.app/user-guide/organize/stacks/), [metadata / sidecars](https://docs.photoprism.app/user-guide/library/metadata/), [collection download](https://docs.photoprism.app/user-guide/settings/collections/) | RAW/JPEG and related variants without deleting them; sidecar interoperability; explicit original/preview downloads |
| Mylio Photos | [Missing folder recovery](https://support.mylio.com/troubleshooting-missing-folders-alert), [storage panel](https://support.mylio.com/understanding-the-storage-panel), [vault protection](https://support.mylio.com/what-is-a-vault-drive-in-mylio-photos-plus) | Offline drive relink, preview-versus-original clarity, separate backup verification |
| Apple Photos | [Keywords](https://support.apple.com/en-asia/guide/photos/pht8d0ad5198/mac), [titles/captions/date/location](https://support.apple.com/en-bw/guide/photos/phta4e5a733f/mac), [Trips collections](https://support.apple.com/en-mide/guide/photos/phtacde28864/mac) | Manual metadata curation, reversible date/location corrections, old Trips candidate |

### Research conclusion

KwikPic already covers most consumer-gallery and AI-discovery capabilities. Do not add another dashboard for the same results. The strongest differentiators are local-first professional workflows, whole-image similarity, portable catalog metadata, and preservation of original files.

## 3. Priority overview

Complexity: S = small; M = medium; L = large. Relative estimates include testing and documentation. IDs are proposed identifiers; confirm availability when a task is activated.

| Task ID | Feature | Priority | Complexity | Primary surface | Dependency |
| --- | --- | --- | --- | --- | --- |
| TASK-20261230-01 | Batch photo export, compression and metadata controls | P1 | M | Existing Gallery / Album / Lightbox | Existing image loader and SelectionDock |
| TASK-20261230-02 | Relink moved folders and missing originals | P1 | L | `/library` | Source identity and safe indexer reconciliation (Won't implement) |
| TASK-20261230-03 | Whole-image similarity search | P1 | M | `/photos` and Lightbox | Existing CLIP embeddings (Won't implement) |
| TASK-20261230-04 | Tags, star ratings and captions | P1 | M | Existing Gallery / Lightbox / Smart Albums | Catalog annotations (Won't implement) |
| TASK-20261230-05 | Catalog backup and restore verification | P1 | L | `/library` | Consistent local snapshots; no cloud (Won't implement) |
| TASK-20261230-06 | RAW/JPEG and edited-version stacks | P2 | M | Existing Gallery / Lightbox | Stable photo IDs; no deletion (Won't implement) |
| TASK-20261230-07 | Reversible capture-date and location correction | P2 | M | Lightbox / Places | Catalog metadata from TASK-04 (Won't implement) |
| TASK-20261230-08 | Optional safe auto-sync for selected folders | P2 | L | `/library` | TASK-02 reconciliation safeguards (Won't implement) |
| TASK-20261230-09 | Local video catalog MVP | P3 | L | Existing gallery with explicit media filter or approved route | New media contract and codec feasibility (Won't implement) |

**Recommended first batch:** TASK-01, TASK-03 and TASK-04. These improve everyday selection/search/export without a new cloud service. TASK-02 and TASK-05 protect the catalog and matter before automatic indexing. TASK-09 is a separate, optional product expansion.

## 4. Proposed task records

### TASK-20261230-01 — Batch photo export, compression and metadata controls

#### Task Metadata
- **ID:** `TASK-20261230-01`
- **Date:** `2026-12-30`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Implemented` (new feature alongside existing download; see Validation below)
- **Commit(s):** N/A — proposed only.

#### Goal
Export selected photos as smaller or share-ready copies without changing originals. Preserve original basename and chosen metadata when supported.

#### Scope & Changes
- **Files Changed (planned):** `backend/app/main.py`, `backend/app/services/image_loader.py`, new `backend/app/services/photo_export.py`, `frontend/src/lib/api.ts`, `frontend/src/components/SelectionDock.tsx`, `PhotoLightbox.tsx`, `AlbumDetailClient.tsx`, new export modal and `frontend/src/types/photo-export.ts`; `backend/tests/test_photo_export.py`.
- **Modules Changed:** Gallery selection, album export, photo rendering and typed client API. Reuse `get_photos_by_ids` visibility filter.
- **Key Decisions & Behavior:**
  - Current bulk ZIP streams originals or a JPEG converted from offline WebP previews. It has no user-selectable output quality, format, dimensions or metadata controls.
  - Add Export Copies alongside existing Download ZIP. Presets: Original (unchanged bytes), High Quality, Balanced, Small and Custom (JPEG/WebP/PNG supported only; format feasibility checked).
  - Let user choose quality, max long edge, keep original basename, optional suffix, and collision policy. Reserve every output name uniquely (including names already suffixed); never overwrite.
  - Preserve original capture timestamp, camera metadata and ICC profile as supported. Add explicit `Preserve metadata` / `Remove location` / `Remove all optional metadata` modes. Warn before location-preserving share.
  - Re-encode oriented pixels once; normalize output Orientation to 1. Do not copy stale thumbnail offsets, incompatible MakerNotes or GPS accidentally. Never claim full EXIF retention for incompatible formats.
  - Original-only is the default for high-resolution export. Offline preview fallback requires an explicit choice and is labeled 2048px preview, not original.
  - Proposed `POST /api/photos/export/preview` and `POST /api/photos/export`: validate bounded photo IDs, format, quality, dimensions and metadata mode; report source coverage, completed files, skipped files, sizes and failures. Return an archive or explicit single file; preserve old endpoint unchanged.
  - Stream one file at a time to a restricted temporary archive, clean up cancellation/error, and set job/size bounds. No external upload or original-file write.

#### Execution Order
- [ ] Confirm EXIF/ICC behavior using synthetic JPEG, rotated JPEG, HEIC and offline preview fixtures.
- [ ] Implement pure export options and filename allocator with tests.
- [ ] Implement server export pipeline with source visibility checks and bounded processing.
- [ ] Add modal to current SelectionDock and Lightbox. Reuse album selections.
- [ ] Verify capture dates, names, orientation, metadata stripping and archive contents.

#### Validation & Review
- **Checks Run:** Not run — planning only. Run section 5 at implementation.
- **Acceptance tests:** Original mode SHA-256 unchanged; 4000×3000 max-edge 1600 becomes 1600×1200; EXIF rotate-6 input exports upright once; duplicate names never collide with pre-existing suffixes; GPS stripped while capture date retained in selected policy; locked/unsupported/offline sources cannot silently export; partial failures listed.
- **Review Notes / Risks:** Some RAW/HEIC metadata cannot be safely transplanted. Distinguish output extension, filesystem mtime and embedded capture date. Test on macOS and Windows. Compression does not guarantee exact target bytes; report actual output.
- **Rollback Strategy:** Remove new modal and endpoint. Existing original ZIP and files remain intact.

#### Knowledge Synchronization
- **Feature Docs Updated (planned):** gallery-and-semantic-search; photo-library-and-lightbox; albums-and-smart-albums.
- **Page Docs Updated (planned):** photos-gallery, album-detail, library/lightbox.
- **Memory Updated (planned):** API, frontend, backend.
- **Tasks / Cache Updated:** After acceptance only; no completed task or cache update now.

---

### TASK-20261230-02 — Relink moved folders and missing originals

#### Task Metadata
- **ID:** `TASK-20261230-02`
- **Date:** `2026-12-30`
- **Classification:** `feature`
- **Complexity:** `L`
- **Status:** `Won't implement` (user-declined on 2026-12-30)
- **Commit(s):** N/A.

#### Goal
Reconnect a moved folder or renamed external drive without losing photo IDs, people, favorites, albums, previews or embeddings.

#### Scope & Changes
- **Files Changed (planned):** `backend/app/db.py`, `backend/app/main.py`, `backend/app/services/indexer.py`, new `backend/app/services/folder_relink.py`, `frontend/src/components/LibraryClient.tsx`, `FolderScanner.tsx`, `frontend/src/lib/api.ts`, `frontend/src/types/components.ts` or new relink type module; new `backend/tests/test_folder_relink.py`.
- **Modules Changed:** Folder management, source identity, indexer and library UI.
- **Key Decisions & Behavior:**
  - Current folder rename updates the display label; `photos.path` is unique and current indexing uses path/mtime. Successful scan can prune missing IDs. Moving files outside KwikPic can therefore break catalog relationships. Do not use delete-and-rescan as relink.
  - Add read-only missing-source inventory distinguishing offline root, unreadable root, missing file and connected source.
  - Add Relink Folder: choose a replacement root, preview path mapping by relative path plus size/mtime/digest evidence. Existing content hashes may be used only where reliable; legacy unverified rows cannot be auto-matched by name alone.
  - Show matched, conflicting, missing and changed rows. Hold ambiguous basename duplicates, unsupported files, symlinks escaping root and destination collisions.
  - Revalidate preflight inputs at commit. Update only verified path and folder rows in one transaction with old/new manifest. Preserve photo IDs and linked rows. Do not move or rename actual files.
  - Explicitly distinguish a path remap from a changed image. Changed bytes need reindex and derived-data review; never reuse old embeddings blindly.
  - Proposed `POST /api/folders/{folder_id}/relink/preview` and `POST /api/folders/{folder_id}/relink` with server-held expiring preview token.
  - Before automatic sync, make pruning non-destructive when root is offline, scan is partial, permission errors occur, or cancellation happens. Present missing review separately; no new Trash UI.

#### Execution Order
- [ ] Inspect path identity, cascades and existing scan lifecycle. Create synthetic moved/renamed folder fixtures.
- [ ] Implement matching and preview without DB changes.
- [ ] Add transactional path remap and conflict checks.
- [ ] Add UI and invalidate stats/gallery/people/album/search caches after successful relink.
- [ ] Verify offline/permission/cancel behavior and cross-platform path normalization.

#### Validation & Review
- **Checks Run:** Not run — section 5.
- **Acceptance tests:** A moved root retains IDs, favorites, album links, OCR, face references and preview paths; duplicate candidate not auto-accepted; conflict fails atomically; disconnected drive does not prune data; cancel leaves all state unchanged; Windows drive letters/casing and macOS volume paths tested.
- **Review Notes / Risks:** High catalog integrity impact. Match only chosen existing roots; no whole-disk scans. Keep a local path remap audit and verify source evidence before changes.
- **Rollback Strategy:** Reverse a verified mapping transaction using saved manifest if no collision. Disable new entrypoint; never delete source files or derived data during rollback.

#### Knowledge Synchronization
- **Feature Docs Updated (planned):** photo-library-and-lightbox.
- **Page Docs Updated (planned):** library.
- **Memory Updated (planned):** database, backend, API, patterns.
- **Tasks / Cache Updated:** After acceptance only.

---

### TASK-20261230-03 — Whole-image similarity search

#### Task Metadata
- **ID:** `TASK-20261230-03`
- **Date:** `2026-12-30`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Won't implement` (user-declined on 2026-12-30)
- **Commit(s):** N/A.

#### Goal
Find visually related scenes, compositions, clothing, objects or venues using a whole-photo reference. This is distinct from identity-based Face Search and duplicate cleanup.

#### Scope & Changes
- **Files Changed (planned):** `backend/app/services/clip_engine.py`, `backend/app/services/semantic_ranker.py` (reuse only), `backend/app/db.py`, `backend/app/main.py`, new `backend/app/services/visual_similarity.py`, `frontend/src/components/PhotoLightbox.tsx`, `SyncedPhotosView.tsx`, `frontend/src/lib/api.ts`, new `frontend/src/types/visual-similarity.ts`; `backend/tests/test_visual_similarity.py`.
- **Modules Changed:** CLIP image embedding, visible candidate selection, gallery result mode.
- **Key Decisions & Behavior:**
  - Current face upload performs face recognition. Existing semantic endpoint expects text; culling groups duplicates globally. Neither exposes whole-image reference search from an existing photo.
  - MVP: Find Similar in Lightbox or gallery. Use stored CLIP vector for selected photo. Later support local drag/drop image input with file size, pixel and decode bounds.
  - Reuse `ClipEngine.encode_image` and cached normalized image embedding matrices. L2-normalize reference, rank by cosine similarity. Check same model/version/dimension. Do not reuse text-search thresholds without calibration.
  - Filter to visible photos before ranking and response; exclude the reference itself. Optional folder/date/storage filters and top-K (default 50, bounded).
  - Label score as visual similarity, not identity or certainty. Show index coverage; missing vectors offer existing backfill CTA. Do not create new face profiles or identify people from this search.
  - Proposed `POST /api/search/visual` with exactly one reference ID or bounded upload and validated scope. No persistence of external query image or query embedding by default.
  - No new ML dependency for MVP; compare raw and centered scores on a small approved synthetic/consented validation set. Preserve current text and face search behavior.

#### Execution Order
- [ ] Verify same-model cached vector shape and visible ID contract.
- [ ] Implement vector ranker; test stable ties, zero vectors, filter and reference exclusion.
- [ ] Add scoped API, then Lightbox action and shared gallery results.
- [ ] Measure warmed/cold response time and memory. Add optional temporary reference upload only after validation.

#### Validation & Review
- **Checks Run:** Not run — section 5.
- **Acceptance tests:** Identical normalized vector ranks over orthogonal vector; locked and out-of-scope IDs excluded; zero/invalid vector rejected; missing reference returns controlled error; results stable; offline cached reference works; no file or face profile added.
- **Review Notes / Risks:** CLIP is approximate. It can return similar-looking scenes without semantic equivalence. Do not label as match to an individual. Bound uploaded bytes and avoid query persistence.
- **Rollback Strategy:** Remove action and endpoint; reuse and preserve existing CLIP cache and embeddings.

#### Knowledge Synchronization
- **Feature Docs Updated (planned):** gallery-and-semantic-search, photo-library-and-lightbox.
- **Page Docs Updated (planned):** photos-gallery, lightbox sections.
- **Memory Updated (planned):** features, API and backend.
- **Tasks / Cache Updated:** After acceptance only.

---

### TASK-20261230-04 — Tags, star ratings and captions

#### Task Metadata
- **ID:** `TASK-20261230-04`
- **Date:** `2026-12-30`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Won't implement` (user-declined on 2026-12-30)
- **Commit(s):** N/A.

#### Goal
Let users organize their own photography with searchable tags, manual ratings and captions, alongside automated semantic search and Best Shots.

#### Scope & Changes
- **Files Changed (planned):** `backend/app/db.py`, `backend/app/services/query_parser.py`, `backend/app/main.py`, new metadata service, `frontend/src/components/PhotoLightbox.tsx`, `SyncedPhotosView.tsx`, `SelectionDock.tsx`, `SmartAlbumModal.tsx`, `frontend/src/lib/api.ts`, new `frontend/src/types/photo-metadata.ts`; `backend/tests/test_photo_metadata.py`.
- **Modules Changed:** Catalog metadata, filters, smart albums, lightbox and bulk selection.
- **Key Decisions & Behavior:**
  - Current photo schema records EXIF fields, original description, favorite boolean. Smart rules filter folder, person, camera, favorite, date, size and megapixels. Manual tags/ratings/captions are not implemented.
  - Proposed additive `photo_annotations` (unique photo_id, nullable rating 0–5, user caption, revision), `tags` (case-normalized uniqueness), `photo_tags` (unique photo/tag association). Reuse existing FK/cascade rules after review.
  - Single and bulk metadata editor: add/remove tags, set rating, edit/reset caption. Support multi-tag AND/OR filter and minimum rating in existing gallery and smart albums.
  - Use exact tag filtering and a separate indexed local metadata text search. Keep OCR/CLIP relevance unchanged for queries without tags.
  - Manual rating is separate from 0–100 AI Best Shots score. No inferred rating, image alteration or automatic rejection/deletion.
  - XMP/IPTC interoperability is phase 2: import supported user-approved sidecars read-only; show conflicts; export sidecar to chosen destination. No write-back into original files or third-party sidecars without explicit approval.
  - Proposed `PATCH /api/photos/metadata` and tag list/search endpoint, bounded IDs. Validate caption lengths, tags and rating values. Preserve original EXIF description.

#### Execution Order
- [ ] Define additive migrations and normalized tag semantics; test locked filters and unchanged existing records.
- [ ] Implement single and transactional bulk updates.
- [ ] Add lightbox editor and gallery filter chips; extend smart album evaluation.
- [ ] Add optional sidecar compatibility after format and conflict proof.
- [ ] Verify immediate cache invalidation and tags/ratings survive reindex.

#### Validation & Review
- **Checks Run:** Not run — section 5.
- **Acceptance tests:** Tag “Wedding” and “wedding” map to one normalized tag; rating clearing works; tag multi-select AND/OR correct; same bulk update idempotent; locked IDs do not expose metadata; regular gallery search remains same; rescan preserves catalog annotation.
- **Review Notes / Risks:** XMP data may contain personal locations or names. Keep local by default; use strict parser and no entity expansion on untrusted XML; do not upload. Schema changes are additive and tested in isolated DB.
- **Rollback Strategy:** Disable metadata UI and query filters. Preserve annotation records; no original-file edits.

#### Knowledge Synchronization
- **Feature Docs Updated (planned):** new photo-metadata feature; gallery-and-semantic-search; albums-and-smart-albums.
- **Page Docs Updated (planned):** photos-gallery, album-detail, lightbox.
- **Memory Updated (planned):** database, API, frontend, backend.
- **Tasks / Cache Updated:** After acceptance only.

---

### TASK-20261230-05 — Catalog backup and restore verification

#### Task Metadata
- **ID:** `TASK-20261230-05`
- **Date:** `2026-12-30`
- **Classification:** `feature`
- **Complexity:** `L`
- **Status:** `Won't implement` (user-declined on 2026-12-30)
- **Commit(s):** N/A.

#### Goal
Protect catalog work such as people, favorites, albums, metadata, memory interactions and local index state. Provide a verified recovery path without pretending previews are original backups.

#### Scope & Changes
- **Files Changed (planned):** `backend/app/db.py`, `backend/app/config.py`, `backend/app/main.py`, new `backend/app/services/catalog_backup.py`, `frontend/src/components/LibraryClient.tsx`, `frontend/src/lib/api.ts`, new `frontend/src/types/catalog-backup.ts`; `backend/tests/test_catalog_backup.py`.
- **Modules Changed:** Database snapshot and local backup/restore UI.
- **Key Decisions & Behavior:**
  - No dedicated catalog backup or restore service found. Current ZIP export saves selected photos only.
  - Provide explicit backup to user-chosen local directory. MVP: versioned app-schema snapshot (not whole PostgreSQL instance), manifest, schema version, photo counts, checksums and optional regenerated-cache/previews inclusion.
  - Clearly distinguish catalog backup, smart-previews backup, and original media backup; original files are not included by default. Include missing-source counts. Never say a catalog backup protects all originals.
  - Consistent snapshot against indexing writes; pause or coordinate existing jobs. Check free disk capacity; write to temporary path, validate, then atomically finalize. Never overwrite prior backup without confirmation.
  - Exclude Google OAuth tokens, database credentials, secrets and unrelated schemas. Embeddings, faces, OCR, location and paths are sensitive; keep backup local, restrict access and use vetted optional encryption only if implemented.
  - Prefer PostgreSQL-supported dump/restore tools with compatible version/scope; use argument arrays, no shell interpolation. Verify actual connection without exposing credentials.
  - Restore preview validates manifest, checksums, archive paths, schema compatibility and original-path coverage. Start with a disposable/fresh schema, no destructive replacement or merge into production. Provide relink mapping from TASK-02.
  - Proposed backup status and restore-preview endpoints; restoration itself requires explicit confirmation at implementation. No automatic cloud upload, emailing, remote access or permanent deletion.

#### Execution Order
- [ ] Define app-table backup manifest and sensitive data exclusions.
- [ ] Implement backup under consistent snapshot; test archive verification and missing files.
- [ ] Add local backup UI and status. Label backup coverage.
- [ ] Implement restore validation to disposable schema and compare counts/relationships.
- [ ] Document separate original-file backup recommendation and version compatibility.

#### Validation & Review
- **Checks Run:** Not run — section 5.
- **Acceptance tests:** Synthetic backup restored into clean isolated schema preserves albums, photo IDs, people and relationships; corrupt checksum/version blocked; archive traversal rejected; credentials and OAuth tokens absent; existing backup preserved on failure; restoring never modifies real files in test.
- **Review Notes / Risks:** Backups are sensitive; use local restricted destination. Do not expose DB dumps through unauthenticated routes. Test actual restore, not simply creation.
- **Rollback Strategy:** Disable new UI/job. Preserve validated backups, original photos and live catalog. No automatic purge.

#### Knowledge Synchronization
- **Feature Docs Updated (planned):** new catalog-backup feature, library.
- **Page Docs Updated (planned):** library.
- **Memory Updated (planned):** architecture, database, API, backend, security notes.
- **Tasks / Cache Updated:** After acceptance only.

---

### TASK-20261230-06 — RAW/JPEG and edited-version stacks

#### Task Metadata
- **ID:** `TASK-20261230-06`
- **Date:** `2026-12-30`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Won't implement` (user-declined on 2026-12-30)
- **Commit(s):** N/A.

#### Goal
Group alternate versions of one photo in the gallery without treating them as duplicates to delete.

#### Scope & Changes
- **Files Changed (planned):** `backend/app/db.py`, `backend/app/main.py`, new `backend/app/services/photo_stacks.py`, `frontend/src/components/SyncedPhotosView.tsx`, `PhotoTimelineView.tsx`, `PhotoLightbox.tsx`, `frontend/src/lib/api.ts`, new `frontend/src/types/photo-stacks.ts`; `backend/tests/test_photo_stacks.py`.
- **Modules Changed:** Gallery organization, stack management, optional culling indicator.
- **Key Decisions & Behavior:**
  - Existing culling groups duplicates/bursts for cleanup. New stacks organize intentionally retained alternatives without modifying or deleting files.
  - Manual stack/ungroup first. Optional suggestions for same-folder same-stem DNG + JPEG or original + edited counterpart only when timestamp/format evidence supports it. Require review for ambiguity.
  - Store stack ID and member order with chosen primary photo; prevent multiple stack membership unless explicitly designed. All members remain individual photo IDs.
  - Collapsed gallery tile, member count, expand action and configurable cover. Visibility guards apply to every member and cover, including locked originals.
  - Search and albums retain per-photo identity; initial MVP avoids changing existing pagination/count semantics. Collapsing rows must not silently drop results from selected exports.
  - Proposed `GET/POST/PATCH/DELETE /api/stacks` with bounded IDs, explicit group/ungroup. Deleting stack removes association only. No side-by-side compare and no file deletion.

#### Execution Order
- [ ] Define association and primary-photo invariants.
- [ ] Implement manual group/ungroup with visibility validation.
- [ ] Add stack display to gallery and Lightbox, and explicit selection of members.
- [ ] Add opt-in suggestions after synthetic pairing validation. Keep culling logic separate.

#### Validation & Review
- **Checks Run:** Not run — section 5.
- **Acceptance tests:** Same basename but different folder not auto-grouped; DNG/JPEG retain separate IDs and export formats; stack removal leaves photos intact; locked member cannot leak as cover/count; changing primary updates visible card; album/favorite references unchanged.
- **Review Notes / Risks:** Gallery pagination and selection can become confusing. Use explicit “select primary / all versions” options. No heuristic automatic deletion.
- **Rollback Strategy:** Disable stack display. Data and original files remain unchanged.

#### Knowledge Synchronization
- **Feature Docs Updated (planned):** new photo-stacks feature, gallery, duplicate-culling.
- **Page Docs Updated (planned):** photos-gallery.
- **Memory Updated (planned):** database, API, frontend.
- **Tasks / Cache Updated:** After acceptance only.

---

### TASK-20261230-07 — Reversible capture-date and location correction

#### Task Metadata
- **ID:** `TASK-20261230-07`
- **Date:** `2026-12-30`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Won't implement` (user-declined on 2026-12-30)
- **Commit(s):** N/A.

#### Goal
Correct misdated scans, wrong camera timezones and missing GPS in the local catalog without editing source EXIF.

#### Scope & Changes
- **Files Changed (planned):** `backend/app/db.py`, `backend/app/services/image_loader.py` (read behavior only), `backend/app/main.py`, `frontend/src/components/PhotoLightbox.tsx`, `PlacesClient.tsx`, `SyncedPhotosView.tsx`, `frontend/src/lib/api.ts`, metadata types from TASK-04; `backend/tests/test_metadata_overrides.py`.
- **Modules Changed:** Catalog overrides, timeline sorting, metadata search, places, memories and smart album date filters.
- **Key Decisions & Behavior:**
  - Original `taken_at`, `offset_time`, GPS columns are populated from extraction. No manual override editor found.
  - Reuse annotation model or create additive override fields only after schema review. Keep raw/original and effective values separate. Distinguish unset override from intentional removal/location unknown.
  - Single photo date/location correction first. Bulk date shift preview (e.g. +05:30), time zone conversion or absolute date with explicit mode. Show original and resulting timestamps before applying.
  - GPS manual latitude/longitude entry or map pin, validated bounds and reset. No external reverse geocoder by default; do not infer location for unrelated photos.
  - Use effective capture date/location consistently across gallery, date queries, memories, places and smart albums. Preserve current sort and fallback semantics when no override exists.
  - Proposed metadata override endpoint with revision checks, bulk preview and reset. Original bytes/mtime untouched. Exports include override metadata only by explicit policy from TASK-01.

#### Execution Order
- [ ] Define effective date/location read contract and inspect every current consumer.
- [ ] Implement validated overrides and reset with single-photo tests.
- [ ] Wire Gallery/Places/Memories/Smart Album effective fields; invalidate relevant caches.
- [ ] Add bounded bulk preview and timezone testing; verify source bytes unchanged.

#### Validation & Review
- **Checks Run:** Not run — section 5.
- **Acceptance tests:** Corrected photo moves to correct timeline month and map point; original EXIF unchanged; reset restores original or absent value; invalid coordinates rejected; DST and midnight date shifts deterministic; rescan preserves overrides; locked photos not exposed.
- **Review Notes / Risks:** Timezone ambiguity, privacy and change across multiple consumers. Require explicit user input and clear original/effective labels.
- **Rollback Strategy:** Disable override use while preserving stored overrides; originals remain unchanged.

#### Knowledge Synchronization
- **Feature Docs Updated (planned):** photo-metadata, places-map, gallery, memories, albums.
- **Page Docs Updated (planned):** photos-gallery, places, memories, album detail.
- **Memory Updated (planned):** API, database, patterns.
- **Tasks / Cache Updated:** After acceptance only.

---

### TASK-20261230-08 — Optional safe auto-sync for selected folders

#### Task Metadata
- **ID:** `TASK-20261230-08`
- **Date:** `2026-12-30`
- **Classification:** `feature`
- **Complexity:** `L`
- **Status:** `Won't implement` (user-declined on 2026-12-30)
- **Commit(s):** N/A.

#### Goal
Keep explicitly selected local folders indexed as new photos arrive without manual Sync clicks or unsafe pruning.

#### Scope & Changes
- **Files Changed (planned):** `backend/app/services/indexer.py`, `backend/app/main.py`, `backend/app/db.py`, new `backend/app/services/folder_watch.py`, `frontend/src/components/FolderScanner.tsx`, `LibraryClient.tsx`, `frontend/src/lib/api.ts`, types; `backend/tests/test_folder_watch.py`.
- **Modules Changed:** Local scanning lifecycle, selected-folder settings, SSE progress.
- **Key Decisions & Behavior:**
  - Existing manual Sync/Force/Re-sync plus SSE. No watcher or automatic background sync found.
  - Complete TASK-02 safe missing-source reconciliation first. Never invoke destructive stale-row pruning automatically after an incomplete scan or disconnected drive.
  - Opt-in per known synced root only. MVP bounded periodic reconciliation while KwikPic is running; use filesystem events later only if supported and evaluated on both operating systems.
  - Debounce bursts, wait for file size/mtime stability, ignore hidden/temp files and unsupported extensions, coalesce overlapping requests, one index job per relevant root.
  - Automatic indexing may add known new files or reindex actual content changes. Missing/renamed cases become review items, no automatic deletion, merge or file moves.
  - Provide pause, scan now, last checked, next check, pending/failed count, and clear error. Disconnect external drives without dropping metadata. No always-running OS daemon.
  - Proposed per-folder settings and status API; use existing index events and bounded caches. No Google Photos background OAuth change.

#### Execution Order
- [ ] Implement safe incremental reconciliation foundation after TASK-02.
- [ ] Test deterministic scanner scheduling and coalescing using fake clock and temp directories.
- [ ] Add opt-in state and UI; reuse existing job progress.
- [ ] Measure scan overhead. Evaluate event watcher only if polling is insufficient.

#### Validation & Review
- **Checks Run:** Not run — section 5.
- **Acceptance tests:** Multiple rapid events create one bounded scan; incomplete file waits; unchanged photo keeps ID; offline root and permission error do not delete rows; cancel and shutdown stop work; manual scan not run concurrently for same root; opt-out stops future scans.
- **Review Notes / Risks:** OS differences, storage load, external unmount and event storms. No broad disk tracking. User decides which folders are watched.
- **Rollback Strategy:** Disable watcher and stop pending jobs. Manual indexer remains functional; no deleted photos.

#### Knowledge Synchronization
- **Feature Docs Updated (planned):** photo-library-and-lightbox.
- **Page Docs Updated (planned):** library.
- **Memory Updated (planned):** backend, architecture, API.
- **Tasks / Cache Updated:** After acceptance only.

---

### TASK-20261230-09 — Local video catalog MVP

#### Task Metadata
- **ID:** `TASK-20261230-09`
- **Date:** `2026-12-30`
- **Classification:** `feature`
- **Complexity:** `L`
- **Status:** `Won't implement` (user-declined on 2026-12-30)
- **Commit(s):** N/A.

#### Goal
Browse locally stored video clips beside photos while preserving the existing image-only AI pipeline.

#### Scope & Changes
- **Files Changed (planned):** `backend/app/config.py`, `backend/app/services/indexer.py`, `backend/app/db.py`, `backend/app/main.py`, new `backend/app/services/video_catalog.py`, `frontend/src/components/SyncedPhotosView.tsx`, `PhotoLightbox.tsx` or separate video viewer, `frontend/src/lib/api.ts`, new media DTO types, `backend/tests/test_video_catalog.py`.
- **Modules Changed:** Media discovery, video metadata, poster generation, playback and scope-safe gallery.
- **Key Decisions & Behavior:**
  - Current extension list supports JPG/JPEG/PNG/WebP/HEIC/HEIF/DNG. Slideshow studio exports WebM/MP4 but does not index video originals.
  - MVP explicitly opts in to local MP4 and MOV discovery; validate media type/codec, file size and duration. Poster at confirmed frame, duration, capture date and original status. Do not assume MOV universally plays in browsers.
  - Use approved local probe/decoder (e.g. FFmpeg/ffprobe only after installed tooling, licensing and Windows/macOS feasibility review). Use argument arrays, timeouts and bounded subprocesses. No automatic binaries download.
  - Keep video records separate or add media discriminator only after evaluating current photo assumptions. Never send videos through face/OCR/photo similarity/culling pipelines by accident.
  - Play compatible original from known catalog row via bounded range requests; unsupported format shows explicit state. Poster-only offline view if generated; do not pretend offline playback works.
  - Phase 2 optional: pair verified Live Photo still/motion resources and local proxy transcoding. No AI video search, video identification, cloud sharing, or original change in MVP.
  - Add media filter and explicit download type, preserve existing photo-only APIs/counts and no unintended impact on albums/studios.

#### Execution Order
- [ ] Spike two synthetic videos on macOS and Windows; verify metadata, poster, playback/range and actual requirements.
- [ ] Design additive media contract based on verified decoder; keep image processing boundaries.
- [ ] Implement bounded catalog/probe and explicit viewer/filter.
- [ ] Test offline, unsupported codec, malformed input, cancellation and non-video regression.

#### Validation & Review
- **Checks Run:** Not run — section 5.
- **Acceptance tests:** Short test MP4 has correct duration and poster; unsupported MOV clearly labeled; malformed video cannot hang job; offline video poster does not imply stream; photo-only index and search unchanged; locked video never leaks through poster or download; original file hash unchanged.
- **Review Notes / Risks:** Codec support, dependency/licensing, disk space, large-file streaming and decoder safety. Require independent approval before expanding product scope or installing dependencies.
- **Rollback Strategy:** Disable video discovery and playback. Preserve original files and photo database; no deletion of real media.

#### Knowledge Synchronization
- **Feature Docs Updated (planned):** new video-catalog feature, photo-library-and-lightbox.
- **Page Docs Updated (planned):** library, gallery, approved video view.
- **Memory Updated (planned):** dependencies, database, API, architecture, backend and routing.
- **Tasks / Cache Updated:** After acceptance only.

## 5. Common engineering, safety and verification gate

Follow [AGENTS.md](../../AGENTS.md), [standards](../standards/), [system workflow](../system/workflow.md), and existing task template.

- **Local-first:** Keep all media, embeddings, OCR, metadata and tokens on the user's machine. Loopback service stays loopback. No new cloud/API integration unless explicitly requested. Do not share private images during research or tests.
- **Visibility:** Existing lock flag is not the same as a validated vault UI. Every new query, direct ID route, thumbnail/poster, export, result count and mutation must enforce `is_locked = FALSE` for ordinary gallery flow. Validate both IDs and source paths. Do not infer security from UI filtering alone.
- **File integrity:** Never overwrite/delete/move originals in these tasks. Use explicit destinations, no path traversal, no symlink escapes, unique names, bounded file sizes and cleanup. Do not scan unrelated directories. Handle removable drives safely.
- **Architecture:** Next.js App Router and typed API wrappers; PostgreSQL via current parameterized psycopg service; FastAPI validation; top-level imports (existing platform guards allowed); types in `frontend/src/types/`. Do not add dependency when existing tool suffices.
- **Performance:** Paginate and batch queries. Reuse CLIP matrices, shared photo views, existing image loader and bounded queues. Use `Promise.all` for independent SSR reads, `React.cache` / `getGlobalCache`, and correct cache invalidation. Maintain existing loading skeletons, lazy image decode and selection behaviors. Measure actual latency/memory on synthetic fixtures before/after.
- **Cross-platform:** Test both macOS and Windows paths, permissions, drive mount behavior and codecs. Existing macOS DNG uses `sips`; do not promise unsupported Windows RAW decoding. All dependency and platform decisions require verification.
- **Database migrations:** Current schema initialization lives in `backend/app/db.py`. Plan additive, idempotent changes. Never execute destructive migration against current catalog. Test only isolated test schemas; verify new and upgraded schema paths.
- **Tests:** Use synthetic images, generated files, fake embeddings and temp dirs, not private family photos. Cover invalid inputs, empty states, cross-platform paths, cancellation, offline, locked sources, conflicts and rollback.
- **Verification commands before accepting implementation:**
  - `cd frontend && npx tsc --noEmit`
  - `cd frontend && npm run lint`
  - `cd frontend && bun x knip`
  - `cd frontend && npm run build`
  - `cd backend && uv run pytest -v` (after confirming local isolated test schema setup)
  - Run targeted backend tests first; exercise read-only UI on relevant routes with synthetic media. Record exact results and unverified platform checks.
- **Knowledge sync:** Update affected feature README, page docs, memory and task history only after acceptance. Keep previous task IDs and completed history intact. Record actual files, commands/results, review and rollback. Never mark a proposed task completed.

## 6. Handoff

Select a task ID when implementation time is available. Re-read current project files because staged work can change before implementation. Check proposed paths/contracts and task IDs against current source. Reuse existing components and avoid new routes unless necessary.

For the first cycle, recommend **Batch Export (TASK-01)** and **Whole-Image Similarity (TASK-03)**. Both deliver practical improvements using existing local assets and ML models. Treat **Folder Relink (TASK-02)** and **Catalog Backup (TASK-05)** as integrity foundations before automating more operations.

**Research result:** Nine new task records, two previously proposed features referenced but not duplicated, no application changes. All task statuses remain Deferred.
