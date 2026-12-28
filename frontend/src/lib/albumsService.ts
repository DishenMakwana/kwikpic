import { cache } from "react";
import { CACHE_LIMITS, CACHE_TTLS, getApiBaseUrl } from "@/data/cache";
import { getGlobalCache } from "@/lib/cacheRegistry";
import type { CachedEntry } from "@/types/cache";
import type {
  AlbumDetailResponse,
  AlbumsResponse,
  AlbumSummary,
} from "@/types/face-search";

const listCache = getGlobalCache<string, CachedEntry<AlbumSummary[]>>(
  "albums:list",
  CACHE_LIMITS.defaultMaxSize
);
const listInFlight = getGlobalCache<string, Promise<AlbumSummary[] | null>>(
  "albums:listInFlight",
  CACHE_LIMITS.defaultMaxSize
);
const detailCache = getGlobalCache<number, CachedEntry<AlbumDetailResponse>>(
  "albums:detail",
  CACHE_LIMITS.defaultMaxSize
);
const detailInFlight = getGlobalCache<
  number,
  Promise<AlbumDetailResponse | null>
>("albums:detailInFlight", CACHE_LIMITS.defaultMaxSize);

export function invalidateAlbumsCache(): void {
  listCache.clear();
  listInFlight.clear();
  detailCache.clear();
  detailInFlight.clear();
}

export const getAlbumsList = cache(async (): Promise<AlbumSummary[] | null> => {
  const key = "all";
  const cached = listCache.get(key);
  if (cached && Date.now() - cached.timestamp < CACHE_TTLS.statsIdleMs) {
    return cached.data;
  }
  const existing = listInFlight.get(key);
  if (existing) {
    return existing;
  }

  const req = (async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/albums`, {
        cache: "no-store",
      });
      if (!res.ok) return null;
      const data: AlbumsResponse = await res.json();
      listCache.set(key, { data: data.albums, timestamp: Date.now() });
      return data.albums;
    } finally {
      listInFlight.delete(key);
    }
  })();

  listInFlight.set(key, req);
  return req;
});

export const getAlbumDetail = cache(
  async (albumId: number): Promise<AlbumDetailResponse | null> => {
    const cached = detailCache.get(albumId);
    if (cached && Date.now() - cached.timestamp < CACHE_TTLS.statsIdleMs) {
      return cached.data;
    }
    const existing = detailInFlight.get(albumId);
    if (existing) {
      return existing;
    }

    const req = (async () => {
      try {
        const res = await fetch(`${getApiBaseUrl()}/api/albums/${albumId}`, {
          cache: "no-store",
        });
        if (!res.ok) return null;
        const data: AlbumDetailResponse = await res.json();
        detailCache.set(albumId, { data, timestamp: Date.now() });
        return data;
      } finally {
        detailInFlight.delete(albumId);
      }
    })();

    detailInFlight.set(albumId, req);
    return req;
  }
);
