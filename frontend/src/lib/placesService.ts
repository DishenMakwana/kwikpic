import { cache } from "react";
import { CACHE_LIMITS, CACHE_TTLS, getApiBaseUrl } from "@/data/cache";
import { getGlobalCache } from "@/lib/cacheRegistry";
import type { CachedEntry } from "@/types/cache";
import type { PlacesPointsResponse } from "@/types/face-search";

const pointsCache = getGlobalCache<string, CachedEntry<PlacesPointsResponse>>(
  "places:points",
  CACHE_LIMITS.defaultMaxSize
);
const inFlightCache = getGlobalCache<
  string,
  Promise<PlacesPointsResponse | null>
>("places:inFlight", CACHE_LIMITS.defaultMaxSize);

export function invalidatePlacesCache(): void {
  pointsCache.clear();
  inFlightCache.clear();
}

export const getPlacesPoints = cache(
  async (
    folderId?: number | null,
    personId?: number | null
  ): Promise<PlacesPointsResponse | null> => {
    const key = `points:${folderId ?? "all"}:${personId ?? "all"}`;
    const cached = pointsCache.get(key);
    if (cached && Date.now() - cached.timestamp < CACHE_TTLS.statsIdleMs) {
      return cached.data;
    }
    const existing = inFlightCache.get(key);
    if (existing) {
      return existing;
    }

    const qs = new URLSearchParams();
    if (folderId !== null && folderId !== undefined) {
      qs.set("folder_id", String(folderId));
    }
    if (personId !== null && personId !== undefined) {
      qs.set("person_id", String(personId));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : "";

    const req = (async () => {
      try {
        const res = await fetch(`${getApiBaseUrl()}/api/places/points${suffix}`, {
          cache: "no-store",
        });
        if (!res.ok) return null;
        const data: PlacesPointsResponse = await res.json();
        pointsCache.set(key, { data, timestamp: Date.now() });
        return data;
      } finally {
        inFlightCache.delete(key);
      }
    })();

    inFlightCache.set(key, req);
    return req;
  }
);
