import { CACHE_LIMITS, CACHE_TTLS } from "@/data/cache";
import { BoundedMap } from "@/lib/cacheRegistry";
import type { CachedEntry, CacheInvalidationScope } from "@/types/cache";
import type {
  AllPhotosResponse,
  FolderTreePreview,
  GoogleAccountsResponse,
  LibraryStats,
  Person,
  PersonTimelineResponse,
  PhotoFaceItem,
  PickerSyncStatus,
  ScanProgress,
  SearchResponse,
  TakeoutImportStatus,
} from "@/types/face-search";

const memoryCache = new BoundedMap<string, CachedEntry<unknown>>(
  CACHE_LIMITS.defaultMaxSize
);
let inflightStats: Promise<LibraryStats> | null = null;

function readCache<T>(key: string, ttlMs = CACHE_TTLS.photosMs): T | null {
  const mem = memoryCache.get(key);
  if (mem) {
    if (Date.now() - mem.timestamp < ttlMs) {
      return mem.data as T;
    }
    memoryCache.delete(key);
  }
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`kwikpic_cache:${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedEntry<T>;
    if (Date.now() - parsed.timestamp < ttlMs) {
      memoryCache.set(key, parsed);
      return parsed.data;
    }
    window.sessionStorage.removeItem(`kwikpic_cache:${key}`);
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCache<T>(key: string, data: T): void {
  const entry: CachedEntry<T> = { timestamp: Date.now(), data };
  memoryCache.set(key, entry);
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      `kwikpic_cache:${key}`,
      JSON.stringify(entry)
    );
  } catch {
    // ignore storage quota errors
  }
}

function invalidateCache(
  prefix?: string,
  serverScope?: CacheInvalidationScope
): void {
  for (const key of Array.from(memoryCache.keys())) {
    if (!prefix || key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
  if (typeof window !== "undefined") {
    try {
      const fullPrefix = prefix ? `kwikpic_cache:${prefix}` : "kwikpic_cache:";
      for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(fullPrefix)) {
          window.sessionStorage.removeItem(k);
        }
      }
    } catch {
      // ignore storage errors
    }
    if (serverScope) {
      void fetch("/api/cache/invalidate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: serverScope }),
      }).catch(() => {});
    }
  }
}

export function getCachedStats(): LibraryStats | null {
  return readCache<LibraryStats>("stats");
}

export async function fetchStats(): Promise<LibraryStats> {
  if (inflightStats) return inflightStats;
  inflightStats = (async () => {
    const res = await fetch("/api/stats", { cache: "no-store" });
    if (!res.ok) {
      throw new Error("Failed to load library stats");
    }
    const data = (await res.json()) as LibraryStats;
    writeCache("stats", data);
    return data;
  })().finally(() => {
    inflightStats = null;
  });
  return inflightStats;
}

export async function startFolderScan(
  folderPath: string,
  force = false,
  concurrency = 5
): Promise<ScanProgress> {
  const res = await fetch("/api/index", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folder_path: folderPath, force, concurrency }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    if (err?.detail) {
      throw new Error(err.detail);
    }
    throw new Error(
      `Backend API error (${res.status}). Ensure the Python backend is running on http://127.0.0.1:8000.`
    );
  }
  invalidateCache(undefined, "all");
  return res.json();
}

export async function cancelFolderScan(): Promise<ScanProgress> {
  const res = await fetch("/api/index/cancel", {
    method: "POST",
  });
  if (!res.ok) {
    throw new Error("Failed to stop folder scan");
  }
  return res.json();
}

const MAX_REFERENCE_BYTES = 4 * 1024 * 1024;
const MAX_REFERENCE_DIMENSION = 2400;

async function decodeImageSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}> {
  try {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Image decode failed"));
        el.src = url;
      });
      return {
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        close: () => URL.revokeObjectURL(url),
      };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }
}

async function prepareReferenceImageFile(file: File): Promise<File> {
  if (typeof window === "undefined" || file.size <= MAX_REFERENCE_BYTES) {
    return file;
  }

  try {
    const decoded = await decodeImageSource(file);
    try {
      const longestSide = Math.max(decoded.width, decoded.height);
      const scale =
        longestSide > MAX_REFERENCE_DIMENSION
          ? MAX_REFERENCE_DIMENSION / longestSide
          : 1;
      const targetW = Math.max(1, Math.round(decoded.width * scale));
      const targetH = Math.max(1, Math.round(decoded.height * scale));

      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;

      ctx.drawImage(decoded.source, 0, 0, targetW, targetH);

      const toJpegBlob = (quality: number) =>
        new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", quality)
        );

      let blob = await toJpegBlob(0.9);
      if (blob && blob.size > MAX_REFERENCE_BYTES) {
        blob = await toJpegBlob(0.8);
      }
      if (!blob || blob.size >= file.size) {
        return file;
      }

      const baseName = file.name.replace(/\.[^/.]+$/, "") || "reference";
      return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
    } finally {
      decoded.close();
    }
  } catch {
    // Fallback to original file if browser cannot decode format (e.g. DNG/HEIC in Chrome)
    return file;
  }
}

export async function convertToBrowserImage(file: File): Promise<File> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/preview", {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to convert image format");
  }
  const blob = await res.blob();
  const baseName = file.name.replace(/\.[^/.]+$/, "") || "reference";
  return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
}

export async function searchByFace(
  file: File | null,
  threshold: number,
  faceIndices: number[],
  faceId?: number | null
): Promise<SearchResponse> {
  const normalized = faceIndices.length > 0 ? faceIndices : [0];
  const form = new FormData();
  if (faceId != null) {
    form.append("face_id", String(faceId));
  } else if (file) {
    const uploadFile = await prepareReferenceImageFile(file);
    form.append("file", uploadFile);
  } else {
    throw new Error("Reference image or face_id is required");
  }
  form.append("threshold", String(threshold));
  form.append("face_index", String(normalized[0]));
  form.append("face_indices", normalized.join(","));

  const res = await fetch("/api/search", {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Face search failed");
  }
  return res.json();
}

export function thumbnailUrl(photoId: number): string {
  return `/api/thumbnails/${photoId}`;
}

export function fullImageUrl(photoId: number): string {
  return `/api/images/${photoId}`;
}

export function previewImageUrl(photoId: number): string {
  return `/api/images/${photoId}?prefer_preview=true`;
}

export function faceCropUrl(faceId: number): string {
  return `/api/faces/${faceId}/crop`;
}

export async function fetchPhotoFaces(
  photoId: number
): Promise<PhotoFaceItem[]> {
  const res = await fetch(`/api/photos/${photoId}/faces`, {
    cache: "no-store",
  });
  if (!res.ok) {
    return [];
  }
  const data = (await res.json()) as { faces?: PhotoFaceItem[] };
  return data.faces ?? [];
}

export async function revealInFinder(photoId: number): Promise<void> {
  const res = await fetch(`/api/photos/${photoId}/reveal`, {
    method: "POST",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to open in Finder");
  }
}

export async function revealFolderInFinder(folderId: number): Promise<void> {
  const res = await fetch(`/api/folders/${folderId}/reveal`, {
    method: "POST",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to open folder in Finder");
  }
}

export async function renameSyncedFolder(
  folderId: number,
  displayName: string
): Promise<void> {
  const res = await fetch(`/api/folders/${folderId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ display_name: displayName }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to rename folder");
  }
  invalidateCache("stats", "stats");
}

export async function deleteSyncedFolder(folderId: number): Promise<void> {
  const res = await fetch(`/api/folders/${folderId}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to delete folder record");
  }
  invalidateCache(undefined, "all");
}

export function getCachedPeople(threshold?: number): Person[] | null {
  const key =
    typeof threshold === "number" ? `people:${threshold}` : "people:default";
  return readCache<Person[]>(key);
}

export async function fetchPeople(threshold?: number): Promise<Person[]> {
  const qs = typeof threshold === "number" ? `?threshold=${threshold}` : "";
  const res = await fetch(`/api/people${qs}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load people");
  }
  const data = await res.json();
  const list = (data.people ?? []) as Person[];
  const key =
    typeof threshold === "number" ? `people:${threshold}` : "people:default";
  writeCache(key, list);
  return list;
}

export async function createPerson(
  file: File | null,
  name: string,
  faceIndex = 0,
  threshold = 0.55,
  faceId?: number | null
): Promise<Person> {
  const form = new FormData();
  if (faceId != null) {
    form.append("face_id", String(faceId));
  } else if (file) {
    const uploadFile = await prepareReferenceImageFile(file);
    form.append("file", uploadFile);
  } else {
    throw new Error("Reference image or face_id is required");
  }
  form.append("name", name.trim());
  form.append("face_index", String(faceIndex));
  form.append("threshold", String(threshold));
  const res = await fetch("/api/people", {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to save person");
  }
  invalidateCache("people:", "people");
  return res.json();
}

export async function createGroupPerson(
  name: string,
  memberIds: number[]
): Promise<Person> {
  const res = await fetch("/api/people/group", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: name.trim(), member_ids: memberIds }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to create group");
  }
  invalidateCache("people:", "people");
  return res.json();
}

export async function fetchPersonTimeline(
  personId: number,
  threshold?: number,
  order: "asc" | "desc" = "desc",
  limit = 100,
  offset = 0,
  folderId?: number | null
): Promise<PersonTimelineResponse> {
  const params = new URLSearchParams({
    order,
    limit: String(limit),
    offset: String(offset),
  });
  if (typeof threshold === "number") {
    params.set("threshold", String(threshold));
  }
  if (typeof folderId === "number") {
    params.set("folder_id", String(folderId));
  }
  const res = await fetch(`/api/people/${personId}?${params.toString()}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to load person timeline");
  }
  return res.json();
}

export async function recomputePersonMatches(
  personId: number,
  threshold?: number,
  order: "asc" | "desc" = "desc"
): Promise<PersonTimelineResponse> {
  const params = new URLSearchParams({ order });
  if (typeof threshold === "number") {
    params.set("threshold", String(threshold));
  }
  const res = await fetch(
    `/api/people/${personId}/recompute?${params.toString()}`,
    {
      method: "POST",
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to re-run matching");
  }
  invalidateCache("people:", "people");
  return res.json();
}

export async function addPersonReference(
  personId: number,
  file: File,
  faceIndex = 0
): Promise<Person> {
  const uploadFile = await prepareReferenceImageFile(file);
  const form = new FormData();
  form.append("file", uploadFile);
  form.append("face_index", String(faceIndex));
  const res = await fetch(`/api/people/${personId}/references`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to add reference photo");
  }
  invalidateCache("people:", "people");
  return res.json();
}

export async function renamePerson(
  personId: number,
  name: string
): Promise<Person> {
  const res = await fetch(`/api/people/${personId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: name.trim() }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to rename person");
  }
  invalidateCache("people:", "people");
  return res.json();
}

export async function togglePersonPin(
  personId: number,
  isPinned: boolean
): Promise<Person> {
  const res = await fetch(`/api/people/${personId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ is_pinned: isPinned }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to update pin status");
  }
  invalidateCache("people:", "people");
  return res.json();
}

export async function deletePerson(personId: number): Promise<void> {
  const res = await fetch(`/api/people/${personId}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to delete person");
  }
  invalidateCache("people:", "people");
}

export function personAvatarUrl(
  personId: number,
  version?: string | null
): string {
  return version
    ? `/api/people/${personId}/avatar?v=${encodeURIComponent(version)}`
    : `/api/people/${personId}/avatar`;
}

function photosCacheKey({
  limit = 100,
  offset = 0,
  order = "desc",
  folderId = null,
  favoritesOnly = false,
  storageType = null,
}: {
  limit?: number;
  offset?: number;
  order?: "asc" | "desc";
  folderId?: number | null;
  favoritesOnly?: boolean;
  storageType?: "internal" | "external" | null;
} = {}): string {
  return `photos:${limit}:${offset}:${order}:${folderId ?? "all"}:${favoritesOnly ? "fav" : "all"}:${storageType ?? "all"}`;
}

export function getCachedPhotos(
  opts: {
    limit?: number;
    offset?: number;
    order?: "asc" | "desc";
    folderId?: number | null;
    favoritesOnly?: boolean;
    storageType?: "internal" | "external" | null;
  } = {}
): AllPhotosResponse | null {
  return readCache<AllPhotosResponse>(photosCacheKey(opts));
}

export async function fetchAllPhotos({
  limit = 100,
  offset = 0,
  order = "desc",
  folderId = null,
  favoritesOnly = false,
  storageType = null,
}: {
  limit?: number;
  offset?: number;
  order?: "asc" | "desc";
  folderId?: number | null;
  favoritesOnly?: boolean;
  storageType?: "internal" | "external" | null;
} = {}): Promise<AllPhotosResponse> {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
    order,
  });
  if (folderId !== null) {
    params.set("folder_id", String(folderId));
  }
  if (favoritesOnly) {
    params.set("favorites_only", "true");
  }
  if (storageType) {
    params.set("storage_type", storageType);
  }
  const res = await fetch(`/api/photos?${params.toString()}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to load synced photos");
  }
  const data = (await res.json()) as AllPhotosResponse;
  if (offset === 0) {
    writeCache(
      photosCacheKey({
        limit,
        offset,
        order,
        folderId,
        favoritesOnly,
        storageType,
      }),
      data
    );
  }
  return data;
}

export async function togglePhotoFavorite(
  photoId: number,
  isFavorite: boolean
): Promise<{ photo_id: number; is_favorite: boolean }> {
  const res = await fetch(`/api/photos/${photoId}/favorite`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ is_favorite: isFavorite }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to update favorite");
  }
  invalidateCache("photos:", "photos");
  return res.json();
}

export async function bulkSetFavorite(
  photoIds: number[],
  isFavorite: boolean
): Promise<{ updated: number; is_favorite: boolean }> {
  const res = await fetch("/api/photos/favorite", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ photo_ids: photoIds, is_favorite: isFavorite }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to update favorites");
  }
  invalidateCache("photos:", "photos");
  return res.json();
}

export async function downloadPhotosZip(
  photoIds: number[]
): Promise<{ offlinePreviewCount: number }> {
  const res = await fetch("/api/photos/download-zip", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ photo_ids: photoIds }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to create ZIP archive");
  }
  const offlinePreviewHeader = res.headers.get("X-KwikPic-Offline-Previews");
  const offlinePreviewCount = offlinePreviewHeader
    ? Number.parseInt(offlinePreviewHeader, 10) || 0
    : 0;
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "kwikpic-photos.zip";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { offlinePreviewCount };
}

export async function generateMissingPreviews({
  folderId = null,
  concurrency = 4,
}: {
  folderId?: number | null;
  concurrency?: number;
} = {}): Promise<ScanProgress> {
  const res = await fetch("/api/previews/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folder_id: folderId, concurrency }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to start smart preview generation");
  }
  invalidateCache("stats", "stats");
  return res.json();
}

export async function fetchFolderTreePreview(
  folderPath: string
): Promise<FolderTreePreview> {
  const params = new URLSearchParams({ folder_path: folderPath });
  const res = await fetch(`/api/folders/preview-tree?${params.toString()}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to inspect folder structure");
  }
  return res.json();
}

export async function bulkDeletePhotos(photoIds: number[]): Promise<{
  deleted_ids: number[];
  deleted_count: number;
  skipped_offline_count?: number;
}> {
  const res = await fetch("/api/photos/bulk-delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ photo_ids: photoIds }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to delete photos");
  }
  invalidateCache(undefined, "all");
  return res.json();
}

export async function startTakeoutImport(
  sourcePath: string,
  accountLabel: string,
  destDir?: string
): Promise<TakeoutImportStatus> {
  const res = await fetch("/api/google-takeout/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      source_path: sourcePath,
      account_label: accountLabel,
      dest_dir: destDir || null,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to start Takeout import");
  }
  return res.json();
}

export async function fetchTakeoutStatus(): Promise<TakeoutImportStatus> {
  const res = await fetch("/api/google-takeout/status", { cache: "no-store" });
  if (!res.ok) {
    throw new Error("Failed to fetch Takeout import status");
  }
  return res.json();
}

export async function fetchGoogleAccounts(): Promise<GoogleAccountsResponse> {
  const res = await fetch("/api/google/accounts", { cache: "no-store" });
  if (!res.ok) {
    throw new Error("Failed to load Google accounts");
  }
  return res.json();
}

export async function startGoogleAuth(
  redirectUri: string
): Promise<{ auth_url: string; state: string }> {
  const res = await fetch("/api/google/auth/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ redirect_uri: redirectUri }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to start Google OAuth");
  }
  return res.json();
}

export async function completeGoogleAuth(
  code: string,
  state: string,
  redirectUri: string
): Promise<{ email: string; connected_at: string }> {
  const res = await fetch("/api/google/auth/callback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, state, redirect_uri: redirectUri }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to complete Google OAuth");
  }
  return res.json();
}

export async function disconnectGoogleAccount(email: string): Promise<void> {
  const res = await fetch(`/api/google/accounts/${encodeURIComponent(email)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to disconnect Google account");
  }
}

export async function createGooglePickerSession(email: string): Promise<{
  session_id: string;
  picker_uri: string;
  expire_time?: string;
}> {
  const res = await fetch("/api/google/picker/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to create Picker session");
  }
  return res.json();
}

export async function syncGooglePickerSession(
  email: string,
  sessionId: string,
  destDir?: string
): Promise<PickerSyncStatus> {
  const res = await fetch("/api/google/picker/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      session_id: sessionId,
      dest_dir: destDir || null,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to sync Picker selection");
  }
  invalidateCache(undefined, "all");
  return res.json();
}

export async function fetchGooglePickerStatus(): Promise<PickerSyncStatus> {
  const res = await fetch("/api/google/picker/status", { cache: "no-store" });
  if (!res.ok) {
    throw new Error("Failed to fetch Google Picker sync status");
  }
  return res.json();
}
