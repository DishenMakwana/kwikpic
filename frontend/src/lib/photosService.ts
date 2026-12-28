import { cache } from "react";
import { CACHE_LIMITS, CACHE_TTLS, getApiBaseUrl } from "@/data/cache";
import { getGlobalCache } from "@/lib/cacheRegistry";
import type {
  CachedEntry,
  CacheFetchOptions,
  PhotoQueryParams,
} from "@/types/cache";
import type { AllPhotosResponse } from "@/types/face-search";

const dataCache = getGlobalCache<string, CachedEntry<AllPhotosResponse>>(
  "photos:data",
  CACHE_LIMITS.photosMaxSize
);
const inFlightCache = getGlobalCache<string, Promise<AllPhotosResponse>>(
  "photos:inFlight",
  CACHE_LIMITS.photosMaxSize
);

function buildPhotosCacheKey(params: PhotoQueryParams): string {
  const limit = params.limit ?? 200;
  const offset = params.offset ?? 0;
  const order = params.order ?? "desc";
  const sort = params.sort ?? "date";
  const folder = params.folderId ?? "all";
  const fav = params.favoritesOnly ? "fav" : "all";
  const storage = params.storageType ?? "all";
  return `photos_${limit}_${offset}_${order}_${sort}_${folder}_${fav}_${storage}`;
}

export const getPhotosPage = cache(
  async (
    params: PhotoQueryParams = {},
    options: CacheFetchOptions = {}
  ): Promise<AllPhotosResponse> => {
    const key = buildPhotosCacheKey(params);
    const ttlMs = options.ttlMs ?? CACHE_TTLS.photosMs;

    if (!options.bypassCache) {
      const entry = dataCache.get(key);
      if (entry && Date.now() - entry.timestamp < ttlMs) {
        return entry.data;
      }
    }

    const existingFlight = inFlightCache.get(key);
    if (existingFlight) {
      return existingFlight;
    }

    const computePromise = (async () => {
      const qs = new URLSearchParams({
        limit: String(params.limit ?? 200),
        offset: String(params.offset ?? 0),
        order: params.order ?? "desc",
        sort: params.sort ?? "date",
      });
      if (params.folderId !== null && params.folderId !== undefined) {
        qs.set("folder_id", String(params.folderId));
      }
      if (params.favoritesOnly) {
        qs.set("favorites_only", "true");
      }
      if (params.storageType) {
        qs.set("storage_type", params.storageType);
      }

      const res = await fetch(
        `${getApiBaseUrl()}/api/photos?${qs.toString()}`,
        {
          cache: "no-store",
        }
      );
      if (!res.ok) {
        throw new Error(`Failed to load photos (${res.status})`);
      }
      const result = (await res.json()) as AllPhotosResponse;
      dataCache.set(key, { data: result, timestamp: Date.now() });
      return result;
    })();

    inFlightCache.set(key, computePromise);
    try {
      return await computePromise;
    } finally {
      inFlightCache.delete(key);
    }
  }
);

export function clearPhotosCache(): void {
  dataCache.clear();
  inFlightCache.clear();
}
