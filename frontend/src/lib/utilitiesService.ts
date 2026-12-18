import { cache } from "react";
import { CACHE_LIMITS, CACHE_TTLS, getApiBaseUrl } from "@/data/cache";
import { getGlobalCache } from "@/lib/cacheRegistry";
import type { CachedEntry } from "@/types/cache";
import type {
  UtilitiesPhotosResponse,
  UtilitiesSummary,
  UtilityCategory,
} from "@/types/face-search";

const SUMMARY_KEY = "utilities:summary";
const summaryCache = getGlobalCache<string, CachedEntry<UtilitiesSummary>>(
  "utilities:data",
  CACHE_LIMITS.defaultMaxSize
);
const inFlightCache = getGlobalCache<string, Promise<UtilitiesSummary | null>>(
  "utilities:inFlight",
  CACHE_LIMITS.defaultMaxSize
);
const photosCache = getGlobalCache<string, CachedEntry<UtilitiesPhotosResponse>>(
  "utilities:photos",
  CACHE_LIMITS.photosMaxSize
);
const photosInFlight = getGlobalCache<
  string,
  Promise<UtilitiesPhotosResponse | null>
>("utilities:photosInFlight", CACHE_LIMITS.photosMaxSize);

function buildPhotosKey(params: {
  category?: UtilityCategory;
  q?: string;
  sort?: "date" | "size";
  order?: "desc" | "asc";
  blurThreshold?: number;
  limit?: number;
  offset?: number;
}): string {
  return `uphotos:${params.category ?? "all"}:${(params.q ?? "").trim()}:${params.sort ?? "date"}:${params.order ?? "desc"}:${params.blurThreshold ?? 75}:${params.limit ?? 100}:${params.offset ?? 0}`;
}

export function getCachedUtilitiesSummary(): UtilitiesSummary | null {
  return summaryCache.get(SUMMARY_KEY)?.data ?? null;
}

export function getCachedUtilitiesPhotos(params: {
  category?: UtilityCategory;
  q?: string;
  sort?: "date" | "size";
  order?: "desc" | "asc";
  blurThreshold?: number;
  limit?: number;
  offset?: number;
}): UtilitiesPhotosResponse | null {
  return photosCache.get(buildPhotosKey(params))?.data ?? null;
}

export function invalidateUtilitiesCache(): void {
  summaryCache.clear();
  inFlightCache.clear();
  photosCache.clear();
  photosInFlight.clear();
}

export const getUtilitiesSummary = cache(
  async (fresh = false): Promise<UtilitiesSummary | null> => {
    const ttlMs = CACHE_TTLS.statsIdleMs;
    if (!fresh) {
      const cached = summaryCache.get(SUMMARY_KEY);
      if (cached && Date.now() - cached.timestamp < ttlMs) {
        return cached.data;
      }
      const existing = inFlightCache.get(SUMMARY_KEY);
      if (existing) {
        return existing;
      }
    }

    const req = (async () => {
      try {
        const res = await fetch(`${getApiBaseUrl()}/api/utilities/summary`, {
          cache: "no-store",
        });
        if (!res.ok) return null;
        const data = (await res.json()) as UtilitiesSummary;
        summaryCache.set(SUMMARY_KEY, { data, timestamp: Date.now() });
        return data;
      } finally {
        inFlightCache.delete(SUMMARY_KEY);
      }
    })();

    inFlightCache.set(SUMMARY_KEY, req);
    return req;
  }
);

export const getUtilitiesPhotos = cache(
  async (
    params: {
      category?: UtilityCategory;
      q?: string;
      sort?: "date" | "size";
      order?: "desc" | "asc";
      blurThreshold?: number;
      limit?: number;
      offset?: number;
    } = {}
  ): Promise<UtilitiesPhotosResponse | null> => {
    const key = buildPhotosKey(params);
    const cached = photosCache.get(key);
    if (cached && Date.now() - cached.timestamp < CACHE_TTLS.photosMs) {
      return cached.data;
    }
    const existing = photosInFlight.get(key);
    if (existing) {
      return existing;
    }

    const qs = new URLSearchParams({
      category: params.category ?? "all",
      sort: params.sort ?? "date",
      order: params.order ?? "desc",
      blur_threshold: String(params.blurThreshold ?? 75),
      limit: String(params.limit ?? 100),
      offset: String(params.offset ?? 0),
    });
    if (params.q && params.q.trim()) {
      qs.set("q", params.q.trim());
    }

    const req = (async () => {
      try {
        const res = await fetch(
          `${getApiBaseUrl()}/api/utilities/photos?${qs.toString()}`,
          { cache: "no-store" }
        );
        if (!res.ok) return null;
        const data = (await res.json()) as UtilitiesPhotosResponse;
        photosCache.set(key, { data, timestamp: Date.now() });
        return data;
      } finally {
        photosInFlight.delete(key);
      }
    })();

    photosInFlight.set(key, req);
    return req;
  }
);
