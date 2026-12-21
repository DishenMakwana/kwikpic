import { CACHE_LIMITS, CACHE_TTLS, getApiBaseUrl } from "@/data/cache";
import { getGlobalCache } from "@/lib/cacheRegistry";
import type {
  BestShotsFocus,
  BestShotsResponse,
  BestShotsSortField,
  BestShotsSortOrder,
  BestShotsTier,
} from "@/types/best-shots";
import type { CachedEntry } from "@/types/cache";

const dataCache = getGlobalCache<string, CachedEntry<BestShotsResponse>>(
  "bestShots:data",
  CACHE_LIMITS.photosMaxSize
);
const inFlightCache = getGlobalCache<string, Promise<BestShotsResponse>>(
  "bestShots:inFlight",
  CACHE_LIMITS.photosMaxSize
);

function buildKey(params: {
  folderId?: number | null;
  tier?: BestShotsTier;
  focus?: BestShotsFocus;
  sort?: BestShotsSortField;
  order?: BestShotsSortOrder;
  limit?: number;
  offset?: number;
}): string {
  return `bs:${params.folderId ?? "all"}:${params.tier ?? "top10"}:${params.focus ?? "all"}:${params.sort ?? "score"}:${params.order ?? "desc"}:${params.limit ?? 120}:${params.offset ?? 0}`;
}

export function getCachedBestShots(params: {
  folderId?: number | null;
  tier?: BestShotsTier;
  focus?: BestShotsFocus;
  sort?: BestShotsSortField;
  order?: BestShotsSortOrder;
  limit?: number;
  offset?: number;
}): BestShotsResponse | null {
  return dataCache.get(buildKey(params))?.data ?? null;
}

export function invalidateBestShotsCache(): void {
  dataCache.clear();
  inFlightCache.clear();
}

export async function fetchBestShots(
  params: {
    folderId?: number | null;
    tier?: BestShotsTier;
    focus?: BestShotsFocus;
    sort?: BestShotsSortField;
    order?: BestShotsSortOrder;
    limit?: number;
    offset?: number;
    fresh?: boolean;
  } = {}
): Promise<BestShotsResponse> {
  const key = buildKey(params);
  if (!params.fresh) {
    const cached = dataCache.get(key);
    if (cached && Date.now() - cached.timestamp < CACHE_TTLS.photosMs) {
      return cached.data;
    }
    const existing = inFlightCache.get(key);
    if (existing) {
      return existing;
    }
  }

  const qs = new URLSearchParams();
  if (params.folderId !== null && params.folderId !== undefined) {
    qs.set("folder_id", String(params.folderId));
  }
  if (params.tier) qs.set("tier", params.tier);
  if (params.focus) qs.set("focus", params.focus);
  if (params.sort) qs.set("sort", params.sort);
  if (params.order) qs.set("order", params.order);
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  if (params.fresh) qs.set("fresh", "true");
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  const req = (async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/best-shots${suffix}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const err = await res.text().catch(() => "");
        throw new Error(err || `Failed to load best shots (${res.status})`);
      }
      const data = (await res.json()) as BestShotsResponse;
      dataCache.set(key, { data, timestamp: Date.now() });
      return data;
    } finally {
      inFlightCache.delete(key);
    }
  })();

  inFlightCache.set(key, req);
  return req;
}
