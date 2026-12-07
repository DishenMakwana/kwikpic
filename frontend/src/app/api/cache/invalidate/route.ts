import { NextResponse } from "next/server";
import { clearAllGlobalCaches } from "@/lib/cacheRegistry";
import { clearPeopleCache } from "@/lib/peopleService";
import { clearPhotosCache } from "@/lib/photosService";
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
      body.scope === "people"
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
  } else if (scope === "people") {
    clearPeopleCache();
  } else {
    clearAllGlobalCaches();
  }

  return NextResponse.json({ cleared: scope });
}
