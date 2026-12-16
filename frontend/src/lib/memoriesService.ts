import { cache } from "react";
import { getApiBaseUrl } from "@/data/cache";
import type { MemoriesResponse } from "@/types/face-search";

export const getMemoriesData = cache(
  async (): Promise<MemoriesResponse | null> => {
    const baseUrl = getApiBaseUrl();
    const res = await fetch(`${baseUrl}/api/memories`, { cache: "no-store" });
    if (!res.ok) return null;
    return res.json();
  }
);
