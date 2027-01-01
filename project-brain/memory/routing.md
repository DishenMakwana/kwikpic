# Routing (`frontend/src/app/`)

Complete route matrix for all **22** App Router pages (`export const dynamic = "force-dynamic"`), paired `loading.tsx` skeletons, `Promise.all` SSR fetches, and exact URL query parameters.

Also includes Next.js API route handler: `POST /api/cache/invalidate` (`frontend/src/app/api/cache/invalidate/route.ts`, scopes: `"all" | "stats" | "photos" | "people" | "albums" | "memories"`).

| # | Route | Purpose | Skeleton (`loading.tsx`) | SSR Data (`Promise.all`) | URL Params Read by `page.tsx` |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `/` | AI Face Search Studio | `FaceSearchSkeleton` | `getLibraryStats()` | Client: `face_id`, `sort`, `order` |
| 2 | `/photos` | Synced Gallery + Hybrid CLIP/OCR Search | `GallerySkeleton` | `getLibraryStats()`, `getPhotosPage()` | `order`, `sort`, `folder`, `storage` (client: `q`) |
| 3 | `/favorites` | Favorites Gallery (`favoritesOnly: true`) | `GallerySkeleton` | `getLibraryStats()`, `getPhotosPage()` | `order`, `sort`, `folder`, `storage` |
| 4 | `/explore` | Scenes & Things Categories (12 slugs) | `ExploreListSkeleton` | `getLibraryStats()`, `getExploreSummary()` | `folder` |
| 5 | `/explore/[slug]` | Category Photo Feed (Infinite Scroll) | `ExploreDetailSkeleton` | `getLibraryStats()`, `fetchExploreCategoryDetail()` | `folder`, `threshold`, `sort`, `order` |
| 6 | `/best-shots` | Aesthetic & Facial Quality Ranking | `BestShotsSkeleton` | `getLibraryStats()`, `fetchBestShots()` | `folder`, `tier`, `focus`, `sort`, `order` |
| 7 | `/people` | Saved People, Groups & Face Clusters | `PeopleDirectorySkeleton` | `getLibraryStats()`, `getPeopleList()` | — |
| 8 | `/people/[id]` | Person Timeline & Reference Manager | Inline loading layout | `getLibraryStats()`, `getPersonTimelineData()` | `order`, `folder`, `only` (`1\|true`) |
| 9 | `/places` | Interactive GPS Map (MapLibre GL) | `PlacesSkeleton` | `getLibraryStats()`, `getPeopleList()`, `getPlacesPoints()` | — |
| 10 | `/memories` | Daily Rotating Memories List | `MemoriesListSkeleton` | `getLibraryStats()`, `getMemoriesData()` | — |
| 11 | `/memories/[id]/preview` | Memory Cover Preview Card | `MemoryPreviewSkeleton` | `params`, `getLibraryStats()`, `getMemoriesData()` | Route param `id` |
| 12 | `/memories/[id]` | Memory Full Photo Grid | `MemoryDetailSkeleton` | `getLibraryStats()`, `getMemoriesData()` | Route param `id` |
| 13 | `/albums` | Manual & Smart Rule-Based Albums | `AlbumsListSkeleton` | `getLibraryStats()`, `getAlbumsList()` | — |
| 14 | `/albums/[id]` | Album Detail, Smart Rules & ZIP Export | `AlbumDetailSkeleton` | `getLibraryStats()`, `getAlbumDetail()` | Route param `id` |
| 15 | `/collage` | Interactive Collage Studio | `CollageSkeleton` | `getLibraryStats()`, `getAlbumsList()`, `fetchStudioPhotos()` | `album_id`, `ids` |
| 16 | `/slideshow` | Interactive Slideshow Video Studio | `SlideshowSkeleton` | `getLibraryStats()`, `getAlbumsList()`, `fetchStudioPhotos()` | `album_id`, `ids` |
| 17 | `/studio` | Legacy Studio Entry (defaults to Collage) | `StudioSkeleton` | `getLibraryStats()`, `getAlbumsList()`, `fetchStudioPhotos()` | `album_id`, `ids` |
| 18 | `/culling` | Duplicate & Burst Cleaner | `CullingSkeleton` | `getLibraryStats()`, `getCullingGroups()` | `mode`, `order`, `sort`, `folder`, `match` |
| 19 | `/utilities` | Local OCR & Clutter Cleanup | `UtilitiesSkeleton` | `getLibraryStats()`, `getUtilitiesSummary()`, `getUtilitiesPhotos()` | `category`, `q`, `sort`, `order`, `blur` |
| 20 | `/insights` | Library Analytics, Heatmap & Gear | `InsightsSkeleton` | `getLibraryStats()`, `fetchLibraryInsights()` | `folder_id`, `year` |
| 21 | `/google-photos` | Multi-Account Google Picker & Takeout | `GooglePhotosSkeleton` | `getLibraryStats()`, `getGoogleAccountsData()` | Client OAuth: `code`, `state` |
| 22 | `/library` | Local Folder Sync & Smart Previews | `LibrarySkeleton` | `getLibraryStats()` | — |

## Notes
- `/best-shots` URL params are strictly `folder`, `tier` (`top10|top25|score75|all`), `focus` (`all|people|scenic`), `sort` (`score|date|size`), `order` (`desc|asc`).
- `/people/[id]` supports `only=1` / `only=true` exclusive solo/group filtering.
- `/insights` uses `folder_id` (not `folder`).
- `PhotoLightbox` syncs `?photo=<id>` via `frontend/src/lib/lightboxUrl.ts`.
