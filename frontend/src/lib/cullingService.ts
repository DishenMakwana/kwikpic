import { cache } from "react";
import { CACHE_LIMITS, CACHE_TTLS, getApiBaseUrl } from "@/data/cache";
import { getGlobalCache } from "@/lib/cacheRegistry";
import type { CachedEntry } from "@/types/cache";
import type { CullingGroupsResponse } from "@/types/face-search";

interface CullingQueryParams {
  folderId?: number | null;
  mode?: "all" | "bursts" | "duplicates";
  minSimilarity?: number;
  order?: "desc" | "asc";
  sort?: "date" | "size";
  limit?: number;
  offset?: number;
}

const dataCache = getGlobalCache<string, CachedEntry<CullingGroupsResponse>>(
  "culling:data",
  CACHE_LIMITS.defaultMaxSize
);
const inFlightCache = getGlobalCache<string, Promise<CullingGroupsResponse>>(
  "culling:inFlight",
  CACHE_LIMITS.defaultMaxSize
);

function buildKey(params: CullingQueryParams = {}): string {
  return [
    params.folderId ?? "all",
    params.mode ?? "all",
    (params.minSimilarity ?? 0.9).toFixed(2),
    params.order ?? "desc",
    params.sort ?? "date",
    params.limit ?? 40,
    params.offset ?? 0,
  ].join(":");
}

export function invalidateCullingCache(): void {
  dataCache.clear();
  inFlightCache.clear();
}

export function getCachedCullingGroups(
  params: CullingQueryParams = {}
): CullingGroupsResponse | null {
  const entry = dataCache.get(buildKey(params));
  if (entry && Date.now() - entry.timestamp < CACHE_TTLS.photosMs) {
    return entry.data;
  }
  return null;
}

export const getCullingGroups = cache(
  async (params: CullingQueryParams = {}): Promise<CullingGroupsResponse> => {
    const key = buildKey(params);
    const cached = dataCache.get(key);
    if (cached && Date.now() - cached.timestamp < CACHE_TTLS.photosMs) {
      return cached.data;
    }
    const existing = inFlightCache.get(key);
    if (existing) {
      return existing;
    }

    const qs = new URLSearchParams();
    if (params.folderId !== undefined && params.folderId !== null) {
      qs.set("folder_id", String(params.folderId));
    }
    if (params.mode) qs.set("mode", params.mode);
    if (params.minSimilarity !== undefined) {
      qs.set("min_similarity", String(params.minSimilarity));
    }
    if (params.order) qs.set("order", params.order);
    if (params.sort) qs.set("sort", params.sort);
    if (params.limit !== undefined) qs.set("limit", String(params.limit));
    if (params.offset !== undefined) qs.set("offset", String(params.offset));

    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const req = (async () => {
      try {
        const res = await fetch(
          `${getApiBaseUrl()}/api/culling/groups${suffix}`,
          {
            cache: "no-store",
          }
        );
        if (!res.ok) {
          throw new Error(`Failed to fetch culling groups (${res.status})`);
        }
        const data = (await res.json()) as CullingGroupsResponse;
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
