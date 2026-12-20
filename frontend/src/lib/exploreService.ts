import { CACHE_LIMITS, CACHE_TTLS, getApiBaseUrl } from "@/data/cache";
import { getGlobalCache } from "@/lib/cacheRegistry";
import type { CachedEntry } from "@/types/cache";
import type {
  ExploreCategoryDetailResponse,
  ExploreSortField,
  ExploreSortOrder,
  ExploreSummaryResponse,
} from "@/types/explore";

const summaryCache = getGlobalCache<string, CachedEntry<ExploreSummaryResponse>>(
  "explore:summary",
  CACHE_LIMITS.defaultMaxSize
);
const summaryInFlight = getGlobalCache<string, Promise<ExploreSummaryResponse>>(
  "explore:summaryInFlight",
  CACHE_LIMITS.defaultMaxSize
);
const detailCache = getGlobalCache<
  string,
  CachedEntry<ExploreCategoryDetailResponse>
>("explore:detail", CACHE_LIMITS.photosMaxSize);
const detailInFlight = getGlobalCache<
  string,
  Promise<ExploreCategoryDetailResponse>
>("explore:detailInFlight", CACHE_LIMITS.photosMaxSize);

function buildDetailKey(params: {
  slug: string;
  folderId?: number | null;
  threshold?: number | null;
  sort?: ExploreSortField;
  order?: ExploreSortOrder;
  limit?: number;
  offset?: number;
}): string {
  return `detail:${params.slug}:${params.folderId ?? "all"}:${params.threshold ?? "def"}:${params.sort ?? "relevance"}:${params.order ?? "desc"}:${params.limit ?? 120}:${params.offset ?? 0}`;
}

export function getCachedExploreSummary(
  folderId?: number | null
): ExploreSummaryResponse | null {
  return summaryCache.get(`summary:${folderId ?? "all"}`)?.data ?? null;
}

export function getCachedExploreDetail(params: {
  slug: string;
  folderId?: number | null;
  threshold?: number | null;
  sort?: ExploreSortField;
  order?: ExploreSortOrder;
  limit?: number;
  offset?: number;
}): ExploreCategoryDetailResponse | null {
  return detailCache.get(buildDetailKey(params))?.data ?? null;
}

export function invalidateExploreCache(): void {
  summaryCache.clear();
  summaryInFlight.clear();
  detailCache.clear();
  detailInFlight.clear();
}

export async function fetchExploreSummary(params?: {
  folderId?: number | null;
  fresh?: boolean;
}): Promise<ExploreSummaryResponse> {
  const folderId = params?.folderId ?? null;
  const fresh = params?.fresh ?? false;
  const key = `summary:${folderId ?? "all"}`;
  const ttlMs = CACHE_TTLS.statsIdleMs;

  if (!fresh) {
    const cached = summaryCache.get(key);
    if (cached && Date.now() - cached.timestamp < ttlMs) {
      return cached.data;
    }
    const existing = summaryInFlight.get(key);
    if (existing) {
      return existing;
    }
  }

  const qs = new URLSearchParams();
  if (folderId !== null) qs.set("folder_id", String(folderId));
  if (fresh) qs.set("fresh", "true");
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  const req = (async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/explore${suffix}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const err = await res.text().catch(() => "");
        throw new Error(
          err || `Failed to load explore categories (${res.status})`
        );
      }
      const data = (await res.json()) as ExploreSummaryResponse;
      summaryCache.set(key, { data, timestamp: Date.now() });
      return data;
    } finally {
      summaryInFlight.delete(key);
    }
  })();

  summaryInFlight.set(key, req);
  return req;
}

export async function fetchExploreCategoryDetail(params: {
  slug: string;
  folderId?: number | null;
  threshold?: number | null;
  sort?: ExploreSortField;
  order?: ExploreSortOrder;
  limit?: number;
  offset?: number;
  fresh?: boolean;
}): Promise<ExploreCategoryDetailResponse> {
  const key = buildDetailKey(params);
  const ttlMs = CACHE_TTLS.photosMs;

  if (!params.fresh) {
    const cached = detailCache.get(key);
    if (cached && Date.now() - cached.timestamp < ttlMs) {
      return cached.data;
    }
    const existing = detailInFlight.get(key);
    if (existing) {
      return existing;
    }
  }

  const qs = new URLSearchParams();
  if (params.folderId !== null && params.folderId !== undefined) {
    qs.set("folder_id", String(params.folderId));
  }
  if (params.threshold !== null && params.threshold !== undefined) {
    qs.set("threshold", String(params.threshold));
  }
  if (params.sort) qs.set("sort", params.sort);
  if (params.order) qs.set("order", params.order);
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  const req = (async () => {
    try {
      const res = await fetch(
        `${getApiBaseUrl()}/api/explore/${encodeURIComponent(params.slug)}${suffix}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const err = await res.text().catch(() => "");
        throw new Error(
          err || `Failed to load category "${params.slug}" (${res.status})`
        );
      }
      const data = (await res.json()) as ExploreCategoryDetailResponse;
      detailCache.set(key, { data, timestamp: Date.now() });
      return data;
    } finally {
      detailInFlight.delete(key);
    }
  })();

  detailInFlight.set(key, req);
  return req;
}
