import { cache } from "react";
import { CACHE_LIMITS, CACHE_TTLS, getApiBaseUrl } from "@/data/cache";
import { getGlobalCache } from "@/lib/cacheRegistry";
import type { CachedEntry, CacheFetchOptions } from "@/types/cache";
import type { GoogleAccountsResponse } from "@/types/face-search";

const ACCOUNTS_KEY = "google_accounts";
const accountsDataCache = getGlobalCache<
  string,
  CachedEntry<GoogleAccountsResponse>
>("googleAccounts:data", CACHE_LIMITS.defaultMaxSize);
const accountsInFlightCache = getGlobalCache<
  string,
  Promise<GoogleAccountsResponse>
>("googleAccounts:inFlight", CACHE_LIMITS.defaultMaxSize);

export const getGoogleAccountsData = cache(
  async (options: CacheFetchOptions = {}): Promise<GoogleAccountsResponse> => {
    const ttlMs = options.ttlMs ?? CACHE_TTLS.peopleMs;
    if (!options.bypassCache) {
      const entry = accountsDataCache.get(ACCOUNTS_KEY);
      if (entry && Date.now() - entry.timestamp < ttlMs) {
        return entry.data;
      }
    }

    const existingFlight = accountsInFlightCache.get(ACCOUNTS_KEY);
    if (existingFlight) {
      return existingFlight;
    }

    const computePromise = (async () => {
      const res = await fetch(`${getApiBaseUrl()}/api/google/accounts`, {
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`Failed to load Google accounts (${res.status})`);
      }
      const result = (await res.json()) as GoogleAccountsResponse;
      accountsDataCache.set(ACCOUNTS_KEY, {
        data: result,
        timestamp: Date.now(),
      });
      return result;
    })();

    accountsInFlightCache.set(ACCOUNTS_KEY, computePromise);
    try {
      return await computePromise;
    } finally {
      accountsInFlightCache.delete(ACCOUNTS_KEY);
    }
  }
);
