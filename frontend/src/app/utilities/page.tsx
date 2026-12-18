import { Suspense, type JSX } from "react";
import { UtilitiesSkeleton } from "@/components/PageSkeletons";
import { UtilitiesClient } from "@/components/UtilitiesClient";
import { getLibraryStats } from "@/lib/statsService";
import {
  getUtilitiesPhotos,
  getUtilitiesSummary,
} from "@/lib/utilitiesService";
import type { UtilityCategory } from "@/types/face-search";

export const dynamic = "force-dynamic";

export default async function UtilitiesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<JSX.Element> {
  const sp = await searchParams;
  const catRaw = typeof sp.category === "string" ? sp.category : "all";
  const category: UtilityCategory =
    catRaw === "whatsapp" ||
    catRaw === "screenshot" ||
    catRaw === "document" ||
    catRaw === "blurry"
      ? catRaw
      : "all";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const sort: "date" | "size" = sp.sort === "size" ? "size" : "date";
  const order: "desc" | "asc" = sp.order === "asc" ? "asc" : "desc";
  const blurRaw = typeof sp.blur === "string" ? Number(sp.blur) : NaN;
  const blurThreshold =
    !Number.isNaN(blurRaw) && blurRaw >= 20 && blurRaw <= 200 ? blurRaw : 75;

  const [initialStats, initialSummary, initialPhotosData] = await Promise.all([
    getLibraryStats().catch(() => null),
    getUtilitiesSummary().catch(() => null),
    getUtilitiesPhotos({
      category,
      q,
      sort,
      order,
      blurThreshold,
      limit: 100,
      offset: 0,
    }).catch(() => null),
  ]);

  return (
    <Suspense fallback={<UtilitiesSkeleton />}>
      <UtilitiesClient
        initialStats={initialStats}
        initialSummary={initialSummary}
        initialPhotosData={initialPhotosData}
      />
    </Suspense>
  );
}
