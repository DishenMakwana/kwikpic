# Routing (`frontend/src/app/`)

Complete route matrix for all **22** App Router pages, paired skeletons, `Promise.all` SSR fetches, and URL query parameters.

| Route | Purpose | Skeleton (`loading.tsx`) | SSR Data (`Promise.all`) | Key URL Params |
| :--- | :--- | :--- | :--- | :--- |
| `/` | AI Face Search Studio | `FaceSearchSkeleton` | `getLibraryStats()` | `face_id`, `sort`, `order` |
| `/photos` | Synced Gallery + CLIP Search | `GallerySkeleton` | `getLibraryStats()`, `getPhotosPage()` | `order`, `sort`, `folder`, `storage`, `q` |
| `/favorites` | Favorites Gallery (`favoritesOnly: true`) | `GallerySkeleton` | `getLibraryStats()`, `getPhotosPage()` | `order`, `sort`, `folder`, `storage` |
| `/explore` | Scenes & Things Categories (12) | `ExploreSkeleton` | `getLibraryStats()`, `getExploreSummary()` | `folder` |
| `/explore/[slug]` | Category Photo Feed (Infinite Scroll) | `ExploreDetailSkeleton` | `getLibraryStats()`, `getExploreDetail()` | `sort`, `order`, `folder` |
| `/best-shots` | Aesthetic & Facial Quality Ranking | `BestShotsSkeleton` | `getLibraryStats()`, `getBestShots()` | `sort`, `order`, `folder`, `include_utilities` |
| `/people` | Saved People, Groups & Face Clusters | `PeopleDirectorySkeleton` | `getLibraryStats()`, `getPeopleList()` | — |
| `/people/[id]` | Person Timeline & Reference Manager | `PersonTimelineSkeleton` | `getLibraryStats()`, `getPersonTimelineData()` | `order`, `folder` |
| `/places` | Interactive GPS Map (`PlacesMapCanvas`) | `PlacesSkeleton` | `getLibraryStats()`, `getPeopleList()` | — |
| `/memories` | Daily Rotating Memories List | `MemoriesSkeleton` | `getLibraryStats()`, `getMemoriesFeed()` | — |
| `/memories/[id]/preview` | Memory Cover Preview Card | `MemoryPreviewSkeleton` | Client-hydrated fast preview | — |
| `/memories/[id]` | Memory Full Photo Grid | `MemoryGridSkeleton` | `getLibraryStats()`, `getMemoriesFeed()` | — |
| `/albums` | Manual & Smart Rule-Based Albums | `AlbumsSkeleton` | `getLibraryStats()`, `getAlbumsList()` | — |
| `/albums/[id]` | Album Detail, Smart Rules & ZIP Export | `AlbumDetailSkeleton` | `getLibraryStats()`, `getAlbumDetailData()` | — |
| `/collage` | Interactive Collage Studio | `CollageSkeleton` | `getLibraryStats()`, `getAlbumsList()`, `fetchStudioPhotos()` | `ids`, `album_id` |
| `/slideshow` | Interactive Slideshow Video Studio | `SlideshowSkeleton` | `getLibraryStats()`, `getAlbumsList()`, `fetchStudioPhotos()` | `ids`, `album_id` |
| `/studio` | Legacy Studio Entry (defaults to Collage) | `StudioSkeleton` | `getLibraryStats()`, `getAlbumsList()`, `fetchStudioPhotos()` | `ids`, `album_id` |
| `/culling` | Duplicate & Burst Cleaner | `GallerySkeleton` | `getLibraryStats()`, `getCullingGroups()` | `mode`, `order`, `sort`, `folder`, `match` |
| `/utilities` | Local OCR & Clutter Cleanup | `UtilitiesSkeleton` | `getLibraryStats()`, `getUtilitiesSummary()`, `getUtilitiesPhotos()` | `category`, `order`, `folder` |
| `/insights` | Library Analytics, Heatmap & Gear | `InsightsSkeleton` | `getLibraryStats()`, `getLibraryInsights()` | `folder`, `year` |
| `/google-photos` | Multi-Account Google Picker & Takeout | `GooglePhotosSkeleton` | `getLibraryStats()`, `getGoogleAccountsData()` | `code`, `state` (OAuth) |
| `/library` | Local Folder Sync & Smart Previews | `LibrarySkeleton` | `getLibraryStats()` | — |
