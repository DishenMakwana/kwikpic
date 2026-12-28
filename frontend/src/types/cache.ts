export interface CachedEntry<T> {
  data: T;
  timestamp: number;
}

export type GlobalCacheRegistry = Map<string, Map<unknown, unknown>>;

export interface CacheFetchOptions {
  ttlMs?: number;
  staleGraceMs?: number;
  bypassCache?: boolean;
}

export interface PhotoQueryParams {
  limit?: number;
  offset?: number;
  order?: "asc" | "desc";
  sort?: "date" | "size";
  folderId?: number | null;
  favoritesOnly?: boolean;
  storageType?: "internal" | "external" | null;
}

export type CacheInvalidationScope =
  | "all"
  | "stats"
  | "photos"
  | "people"
  | "albums"
  | "memories";
