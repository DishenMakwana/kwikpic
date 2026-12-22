import { cache } from "react";
import { CACHE_LIMITS, CACHE_TTLS, getApiBaseUrl } from "@/data/cache";
import { getGlobalCache } from "@/lib/cacheRegistry";
import type { CachedEntry } from "@/types/cache";
import type { StudioPhotosResponse } from "@/types/studio";

const dataCache = getGlobalCache<string, CachedEntry<StudioPhotosResponse>>(
  "studio:data",
  CACHE_LIMITS.defaultMaxSize
);
const inFlightCache = getGlobalCache<string, Promise<StudioPhotosResponse>>(
  "studio:inFlight",
  CACHE_LIMITS.defaultMaxSize
);

function buildKey(ids?: string | null, albumId?: number | null): string {
  return `studio:${albumId ?? "none"}:${ids ?? "none"}`;
}

export function clearStudioCache(): void {
  dataCache.clear();
  inFlightCache.clear();
}

export function getCachedStudioPhotos(
  ids?: string | null,
  albumId?: number | null
): StudioPhotosResponse | null {
  return dataCache.get(buildKey(ids, albumId))?.data ?? null;
}

export const fetchStudioPhotos = cache(
  async (params: {
    ids?: string | null;
    albumId?: number | null;
  }): Promise<StudioPhotosResponse> => {
    const key = buildKey(params.ids, params.albumId);
    const cached = dataCache.get(key);
    if (cached && Date.now() - cached.timestamp < CACHE_TTLS.photosMs) {
      return cached.data;
    }
    const existing = inFlightCache.get(key);
    if (existing) {
      return existing;
    }

    const qs = new URLSearchParams();
    if (params.albumId !== null && params.albumId !== undefined) {
      qs.set("album_id", String(params.albumId));
    } else if (params.ids) {
      qs.set("ids", params.ids);
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : "";

    const req = (async () => {
      try {
        const res = await fetch(
          `${getApiBaseUrl()}/api/studio/photos${suffix}`,
          {
            cache: "no-store",
          }
        );
        if (!res.ok) {
          const err = await res.text().catch(() => "");
          throw new Error(
            err || `Failed to load studio photos (${res.status})`
          );
        }
        const data = (await res.json()) as StudioPhotosResponse;
        dataCache.set(key, { data, timestamp: Date.now() });
        return data;
      } finally {
        inFlightCache.delete(key);
      }
    })();

    inFlightCache.set(key, req);
    return req;
  }
);
