import { cache } from "react";
import {
  CACHE_LIMITS,
  CACHE_TTLS,
  getApiBaseUrl,
  getDynamicStatsTtlMs,
} from "@/data/cache";
import { getGlobalCache } from "@/lib/cacheRegistry";
import type { CachedEntry, CacheFetchOptions } from "@/types/cache";
import type { LibraryStats } from "@/types/face-search";

const STATS_CACHE_KEY = "library_stats";
const dataCache = getGlobalCache<string, CachedEntry<LibraryStats>>(
  "stats:data",
  CACHE_LIMITS.defaultMaxSize
);
const inFlightCache = getGlobalCache<string, Promise<LibraryStats>>(
  "stats:inFlight",
  CACHE_LIMITS.defaultMaxSize
);
const inFlightBgRefresh = getGlobalCache<string, Promise<void>>(
  "stats:bgRefresh",
  CACHE_LIMITS.defaultMaxSize
);

async function fetchStatsFromBackend(): Promise<LibraryStats> {
  const res = await fetch(`${getApiBaseUrl()}/api/stats`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Failed to load library stats (${res.status})`);
  }
  return (await res.json()) as LibraryStats;
}

function triggerStatsBackgroundRefresh(): void {
  if (inFlightBgRefresh.has(STATS_CACHE_KEY)) return;
  const bgPromise = (async () => {
    try {
      const fresh = await fetchStatsFromBackend();
      dataCache.set(STATS_CACHE_KEY, { data: fresh, timestamp: Date.now() });
    } catch {
      // Keep stale entry if background refresh fails
    } finally {
      inFlightBgRefresh.delete(STATS_CACHE_KEY);
    }
  })();
  inFlightBgRefresh.set(STATS_CACHE_KEY, bgPromise);
}

export const getLibraryStats = cache(
  async (options: CacheFetchOptions = {}): Promise<LibraryStats> => {
    const entry = dataCache.get(STATS_CACHE_KEY);
    const ttlMs =
      options.ttlMs ??
      getDynamicStatsTtlMs(entry?.data.scan.status === "running");
    const staleGraceMs = options.staleGraceMs ?? CACHE_TTLS.staleGraceMs;
    const age = entry ? Date.now() - entry.timestamp : Infinity;

    if (!options.bypassCache && entry) {
      if (age < ttlMs) {
        return entry.data;
      }
      if (age < staleGraceMs) {
        triggerStatsBackgroundRefresh();
        return entry.data;
      }
    }

    const existingFlight = inFlightCache.get(STATS_CACHE_KEY);
    if (existingFlight) {
      return existingFlight;
    }

    const computePromise = (async () => {
      const result = await fetchStatsFromBackend();
      dataCache.set(STATS_CACHE_KEY, {
        data: result,
        timestamp: Date.now(),
      });
      return result;
    })();

    inFlightCache.set(STATS_CACHE_KEY, computePromise);
    try {
      return await computePromise;
    } finally {
      inFlightCache.delete(STATS_CACHE_KEY);
    }
  }
);

export function clearStatsCache(): void {
  dataCache.clear();
  inFlightCache.clear();
  inFlightBgRefresh.clear();
}
