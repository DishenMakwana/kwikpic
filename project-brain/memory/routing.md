# Routing (`frontend/src/app/`)

| Route | Purpose | SSR Data (`Promise.all`) |
| :--- | :--- | :--- |
| `/` | Face Search Studio (`?face_id=...&sort=...&order=...`) | `getLibraryStats()` |
| `/photos` | Gallery (`?order=&folder=&storage=`) | `getLibraryStats()`, `getPhotosPage()` |
| `/favorites` | Favorites Gallery (`favoritesOnly: true`) | `getLibraryStats()`, `getPhotosPage()` |
| `/people` | Saved People & Groups directory | `getLibraryStats()`, `getPeopleList()` |
| `/people/[id]` | Person timeline (`loading.tsx` skeleton, `?order=&folder=`) | `getLibraryStats()`, `getPersonTimelineData()` |
| `/google-photos` | Google Photos Multi-Account Sync (Picker + Takeout) | `getLibraryStats()`, `getGoogleAccountsData()` |
| `/library` | Photo Library & Sync (`FolderScanner`) | `getLibraryStats()` |
