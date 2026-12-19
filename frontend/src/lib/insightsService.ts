import { CACHE_LIMITS, CACHE_TTLS, getApiBaseUrl } from "@/data/cache";
import { getGlobalCache } from "@/lib/cacheRegistry";
import type { CachedEntry } from "@/types/cache";
import type { LibraryInsightsResponse } from "@/types/insights";

const dataCache = getGlobalCache<string, CachedEntry<LibraryInsightsResponse>>(
  "insights:data",
  CACHE_LIMITS.defaultMaxSize
);
const inFlightCache = getGlobalCache<string, Promise<LibraryInsightsResponse>>(
  "insights:inFlight",
  CACHE_LIMITS.defaultMaxSize
);

export interface FetchInsightsParams {
  folderId?: number | null;
  year?: number | null;
  fresh?: boolean;
}

function buildCacheKey(folderId?: number | null, year?: number | null): string {
  return `insights:${folderId ?? "all"}:${year ?? "recent"}`;
}

export function getCachedLibraryInsights(
  folderId?: number | null,
  year?: number | null
): LibraryInsightsResponse | null {
  return dataCache.get(buildCacheKey(folderId, year))?.data ?? null;
}

export function invalidateInsightsCache(): void {
  dataCache.clear();
  inFlightCache.clear();
}

export async function fetchLibraryInsights(
  params: FetchInsightsParams = {}
): Promise<LibraryInsightsResponse> {
  const { folderId = null, year = null, fresh = false } = params;
  const key = buildCacheKey(folderId, year);
  const ttlMs = CACHE_TTLS.statsIdleMs;

  if (!fresh) {
    const cached = dataCache.get(key);
    if (cached && Date.now() - cached.timestamp < ttlMs) {
      return cached.data;
    }
    const existing = inFlightCache.get(key);
    if (existing) {
      return existing;
    }
  }

  const qs = new URLSearchParams();
  if (folderId !== null && folderId !== undefined) {
    qs.set("folder_id", String(folderId));
  }
  if (year !== null && year !== undefined) {
    qs.set("year", String(year));
  }
  if (fresh) {
    qs.set("fresh", "true");
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  const req = (async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/insights${suffix}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        throw new Error(
          errBody || `Failed to load library insights (${res.status})`
        );
      }
      const data = (await res.json()) as LibraryInsightsResponse;
      dataCache.set(key, { data, timestamp: Date.now() });
      return data;
    } finally {
      inFlightCache.delete(key);
    }
  })();

  inFlightCache.set(key, req);
  return req;
}
