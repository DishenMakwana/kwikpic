import type {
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

export async function searchByFace(
  file: File,
  threshold: number,
  faceIndices: number[]
): Promise<SearchResponse> {
  const normalized = faceIndices.length > 0 ? faceIndices : [0];
  const form = new FormData();
  form.append("file", file);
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

export async function fetchPeople(threshold = 0.4): Promise<Person[]> {
  const res = await fetch(`/api/people?threshold=${threshold}`, {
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
  faceIndex = 0
): Promise<Person> {
  const form = new FormData();
  form.append("file", file);
  form.append("name", name.trim());
  form.append("face_index", String(faceIndex));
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
  threshold = 0.4,
  order: "asc" | "desc" = "desc"
): Promise<PersonTimelineResponse> {
  const res = await fetch(
    `/api/people/${personId}?threshold=${threshold}&order=${order}`,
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
  threshold = 0.4,
  order: "asc" | "desc" = "desc"
): Promise<PersonTimelineResponse> {
  const res = await fetch(
    `/api/people/${personId}/recompute?threshold=${threshold}&order=${order}`,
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
