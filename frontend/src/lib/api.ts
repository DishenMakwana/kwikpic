import type {
  AllPhotosResponse,
  LibraryStats,
  Person,
  PersonTimelineResponse,
  ScanProgress,
  SearchResponse,
} from "@/types/face-search";

export async function fetchStats(): Promise<LibraryStats> {
  const res = await fetch("/api/stats", { cache: "no-store" });
  if (!res.ok) {
    throw new Error("Failed to load library stats");
  }
  return res.json();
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

async function decodeImageSource(
  file: File
): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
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
  file: File,
  threshold: number,
  faceIndices: number[]
): Promise<SearchResponse> {
  const normalized = faceIndices.length > 0 ? faceIndices : [0];
  const uploadFile = await prepareReferenceImageFile(file);
  const form = new FormData();
  form.append("file", uploadFile);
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

export async function revealInFinder(photoId: number): Promise<void> {
  const res = await fetch(`/api/photos/${photoId}/reveal`, {
    method: "POST",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to open in Finder");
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
}

export async function deleteSyncedFolder(folderId: number): Promise<void> {
  const res = await fetch(`/api/folders/${folderId}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to delete folder record");
  }
}

export async function fetchPeople(threshold?: number): Promise<Person[]> {
  const qs =
    typeof threshold === "number" ? `?threshold=${threshold}` : "";
  const res = await fetch(`/api/people${qs}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("Failed to load people");
  }
  const data = await res.json();
  return data.people ?? [];
}

export async function createPerson(
  file: File,
  name: string,
  faceIndex = 0,
  threshold = 0.55
): Promise<Person> {
  const uploadFile = await prepareReferenceImageFile(file);
  const form = new FormData();
  form.append("file", uploadFile);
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
  return res.json();
}

export async function fetchPersonTimeline(
  personId: number,
  threshold?: number,
  order: "asc" | "desc" = "desc"
): Promise<PersonTimelineResponse> {
  const params = new URLSearchParams({ order });
  if (typeof threshold === "number") {
    params.set("threshold", String(threshold));
  }
  const res = await fetch(
    `/api/people/${personId}?${params.toString()}`,
    {
      cache: "no-store",
    }
  );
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
}

export function personAvatarUrl(personId: number): string {
  return `/api/people/${personId}/avatar`;
}

export async function fetchAllPhotos({
  limit = 200,
  offset = 0,
  order = "desc",
  folderId = null,
  favoritesOnly = false,
}: {
  limit?: number;
  offset?: number;
  order?: "asc" | "desc";
  folderId?: number | null;
  favoritesOnly?: boolean;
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
  const res = await fetch(`/api/photos?${params.toString()}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to load synced photos");
  }
  return res.json();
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
  return res.json();
}

export async function downloadPhotosZip(photoIds: number[]): Promise<void> {
  const res = await fetch("/api/photos/download-zip", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ photo_ids: photoIds }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to create ZIP archive");
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "kwikpic-photos.zip";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function bulkDeletePhotos(
  photoIds: number[]
): Promise<{ deleted_ids: number[]; deleted_count: number }> {
  const res = await fetch("/api/photos/bulk-delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ photo_ids: photoIds }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to delete photos");
  }
  return res.json();
}
