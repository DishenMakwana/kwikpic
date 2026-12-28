export const CACHE_LIMITS = {
  defaultMaxSize: 200,
  photosMaxSize: 300,
  timelinesMaxSize: 200,
  treePreviewMaxSize: 100,
} as const;

const ONE_HOUR_MS = 60 * 60 * 1000;

export const CACHE_TTLS = {
  statsActiveMs: 3_000,
  statsIdleMs: ONE_HOUR_MS,
  photosMs: ONE_HOUR_MS,
  peopleMs: ONE_HOUR_MS,
  personTimelineMs: ONE_HOUR_MS,
  folderTreeMs: ONE_HOUR_MS,
  albumsMs: ONE_HOUR_MS,
  memoriesMs: 10 * 60 * 1000,
  staleGraceMs: ONE_HOUR_MS * 2,
} as const;

export function getDynamicStatsTtlMs(isScanning = false): number {
  return isScanning ? CACHE_TTLS.statsActiveMs : CACHE_TTLS.statsIdleMs;
}

export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    return "";
  }
  return process.env.BACKEND_URL ?? "http://127.0.0.1:8000";
}
