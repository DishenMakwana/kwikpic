import { NextResponse } from "next/server";
import { invalidateAlbumsCache } from "@/lib/albumsService";
import { clearAllGlobalCaches } from "@/lib/cacheRegistry";
import { invalidateMemoriesCache } from "@/lib/memoriesService";
import { clearPeopleCache } from "@/lib/peopleService";
import { clearPhotosCache } from "@/lib/photosService";
import { invalidatePlacesCache } from "@/lib/placesService";
import { clearStatsCache } from "@/lib/statsService";
import type { CacheInvalidationScope } from "@/types/cache";

export async function POST(request: Request): Promise<NextResponse> {
  let scope: CacheInvalidationScope = "all";
  try {
    const body = (await request.json()) as { scope?: CacheInvalidationScope };
    if (
      body.scope === "all" ||
      body.scope === "stats" ||
      body.scope === "photos" ||
      body.scope === "people" ||
      body.scope === "albums" ||
      body.scope === "memories"
    ) {
      scope = body.scope;
    }
  } catch {
    // Default to "all" when no JSON body is provided
  }

  if (scope === "stats") {
    clearStatsCache();
  } else if (scope === "photos") {
    clearPhotosCache();
    invalidateAlbumsCache();
    invalidateMemoriesCache();
    invalidatePlacesCache();
  } else if (scope === "people") {
    clearPeopleCache();
    invalidatePlacesCache();
  } else if (scope === "albums") {
    invalidateAlbumsCache();
  } else if (scope === "memories") {
    invalidateMemoriesCache();
  } else {
    clearAllGlobalCaches();
  }

  return NextResponse.json({ cleared: scope });
}
