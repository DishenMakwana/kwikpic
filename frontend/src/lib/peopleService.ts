import { cache } from "react";
import { CACHE_LIMITS, CACHE_TTLS, getApiBaseUrl } from "@/data/cache";
import { getGlobalCache } from "@/lib/cacheRegistry";
import type { CachedEntry, CacheFetchOptions } from "@/types/cache";
import type { Person, PersonTimelineResponse } from "@/types/face-search";

const peopleDataCache = getGlobalCache<string, CachedEntry<Person[]>>(
  "people:data",
  CACHE_LIMITS.defaultMaxSize
);
const peopleInFlightCache = getGlobalCache<string, Promise<Person[]>>(
  "people:inFlight",
  CACHE_LIMITS.defaultMaxSize
);

const timelineDataCache = getGlobalCache<
  string,
  CachedEntry<PersonTimelineResponse>
>("personTimeline:data", CACHE_LIMITS.timelinesMaxSize);
const timelineInFlightCache = getGlobalCache<
  string,
  Promise<PersonTimelineResponse>
>("personTimeline:inFlight", CACHE_LIMITS.timelinesMaxSize);

export const getPeopleList = cache(
  async (
    threshold?: number,
    options: CacheFetchOptions = {}
  ): Promise<Person[]> => {
    const key =
      typeof threshold === "number" ? `people_${threshold}` : "people_default";
    const ttlMs = options.ttlMs ?? CACHE_TTLS.peopleMs;

    if (!options.bypassCache) {
      const entry = peopleDataCache.get(key);
      if (entry && Date.now() - entry.timestamp < ttlMs) {
        return entry.data;
      }
    }

    const existingFlight = peopleInFlightCache.get(key);
    if (existingFlight) {
      return existingFlight;
    }

    const computePromise = (async () => {
      const qs = typeof threshold === "number" ? `?threshold=${threshold}` : "";
      const res = await fetch(`${getApiBaseUrl()}/api/people${qs}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`Failed to load people (${res.status})`);
      }
      const json = (await res.json()) as { people?: Person[] };
      const result = json.people ?? [];
      peopleDataCache.set(key, { data: result, timestamp: Date.now() });
      return result;
    })();

    peopleInFlightCache.set(key, computePromise);
    try {
      return await computePromise;
    } finally {
      peopleInFlightCache.delete(key);
    }
  }
);

export const getPersonTimelineData = cache(
  async (
    personId: number,
    threshold?: number,
    order: "asc" | "desc" = "desc",
    options: CacheFetchOptions & {
      limit?: number;
      offset?: number;
      folderId?: number | null;
      only?: boolean;
    } = {}
  ): Promise<PersonTimelineResponse> => {
    const limit = options.limit ?? 100;
    const offset = options.offset ?? 0;
    const folderId = options.folderId ?? null;
    const only = Boolean(options.only);
    const key = `person_${personId}_${threshold ?? "default"}_${order}_${limit}_${offset}_${folderId ?? "all"}_${only ? "only" : "all"}`;
    const ttlMs = options.ttlMs ?? CACHE_TTLS.personTimelineMs;

    if (!options.bypassCache) {
      const entry = timelineDataCache.get(key);
      if (entry && Date.now() - entry.timestamp < ttlMs) {
        return entry.data;
      }
    }

    const existingFlight = timelineInFlightCache.get(key);
    if (existingFlight) {
      return existingFlight;
    }

    const computePromise = (async () => {
      const params = new URLSearchParams({
        order,
        limit: String(limit),
        offset: String(offset),
      });
      if (typeof folderId === "number") {
        params.set("folder_id", String(folderId));
      }
      if (typeof threshold === "number") {
        params.set("threshold", String(threshold));
      }
      if (only) {
        params.set("only", "true");
      }
      const res = await fetch(
        `${getApiBaseUrl()}/api/people/${personId}?${params.toString()}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        throw new Error(`Failed to load person timeline (${res.status})`);
      }
      const result = (await res.json()) as PersonTimelineResponse;
      timelineDataCache.set(key, { data: result, timestamp: Date.now() });
      return result;
    })();

    timelineInFlightCache.set(key, computePromise);
    try {
      return await computePromise;
    } finally {
      timelineInFlightCache.delete(key);
    }
  }
);

export function clearPeopleCache(): void {
  peopleDataCache.clear();
  peopleInFlightCache.clear();
  timelineDataCache.clear();
  timelineInFlightCache.clear();
}
