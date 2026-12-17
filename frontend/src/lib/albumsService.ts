import { cache } from "react";
import { getApiBaseUrl } from "@/data/cache";
import type {
  AlbumDetailResponse,
  AlbumsResponse,
  AlbumSummary,
} from "@/types/face-search";

export const getAlbumsList = cache(async (): Promise<AlbumSummary[] | null> => {
  const baseUrl = getApiBaseUrl();
  const res = await fetch(`${baseUrl}/api/albums`, { cache: "no-store" });
  if (!res.ok) return null;
  const data: AlbumsResponse = await res.json();
  return data.albums;
});

export const getAlbumDetail = cache(
  async (albumId: number): Promise<AlbumDetailResponse | null> => {
    const baseUrl = getApiBaseUrl();
    const res = await fetch(`${baseUrl}/api/albums/${albumId}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    return res.json();
  }
);
