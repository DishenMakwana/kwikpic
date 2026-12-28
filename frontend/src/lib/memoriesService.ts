import { cache } from "react";
import { CACHE_LIMITS, CACHE_TTLS, getApiBaseUrl } from "@/data/cache";
import { getGlobalCache } from "@/lib/cacheRegistry";
import type { CachedEntry } from "@/types/cache";
import type { MemoriesResponse } from "@/types/face-search";

const dataCache = getGlobalCache<string, CachedEntry<MemoriesResponse>>(
  "memories:data",
  CACHE_LIMITS.defaultMaxSize
);
const inFlightCache = getGlobalCache<string, Promise<MemoriesResponse | null>>(
  "memories:inFlight",
  CACHE_LIMITS.defaultMaxSize
);

export function invalidateMemoriesCache(): void {
  dataCache.clear();
  inFlightCache.clear();
}

export const getMemoriesData = cache(
  async (): Promise<MemoriesResponse | null> => {
    const key = "all";
    const cached = dataCache.get(key);
    if (cached && Date.now() - cached.timestamp < CACHE_TTLS.statsIdleMs) {
      return cached.data;
    }
    const existing = inFlightCache.get(key);
    if (existing) {
      return existing;
    }

    const req = (async () => {
      try {
        const res = await fetch(`${getApiBaseUrl()}/api/memories`, {
          cache: "no-store",
        });
        if (!res.ok) return null;
        const data: MemoriesResponse = await res.json();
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
