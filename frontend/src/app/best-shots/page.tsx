import { Suspense, type JSX } from "react";
import { BestShotsSkeleton } from "@/components/PageSkeletons";
import { BestShotsClient } from "@/components/best-shots/BestShotsClient";
import { fetchBestShots } from "@/lib/bestShotsService";
import { getLibraryStats } from "@/lib/statsService";
import type {
  BestShotsFocus,
  BestShotsSortField,
  BestShotsSortOrder,
  BestShotsTier,
} from "@/types/best-shots";

export const dynamic = "force-dynamic";

interface BestShotsPageProps {
  searchParams: Promise<{
    folder?: string;
    tier?: string;
    focus?: string;
    sort?: string;
    order?: string;
  }>;
}

export default async function BestShotsPage({
  searchParams,
}: BestShotsPageProps): Promise<JSX.Element> {
  const sp = await searchParams;
  const folderRaw = sp.folder ? Number(sp.folder) : null;
  const folderId =
    folderRaw !== null && Number.isFinite(folderRaw) && folderRaw > 0
      ? folderRaw
      : null;
  const tier: BestShotsTier =
    sp.tier === "top25" || sp.tier === "score75" || sp.tier === "all"
      ? sp.tier
      : "top10";
  const focus: BestShotsFocus =
    sp.focus === "people" || sp.focus === "scenic" ? sp.focus : "all";
  const sort: BestShotsSortField =
    sp.sort === "date" || sp.sort === "size" ? sp.sort : "score";
  const order: BestShotsSortOrder = sp.order === "asc" ? "asc" : "desc";

  const [initialStats, initialData] = await Promise.all([
    getLibraryStats().catch(() => null),
    fetchBestShots({
      folderId,
      tier,
      focus,
      sort,
      order,
      limit: 120,
      offset: 0,
    }).catch(() => null),
  ]);

  return (
    <Suspense fallback={<BestShotsSkeleton />}>
      <BestShotsClient
        initialStats={initialStats}
        initialData={initialData}
        initialFolderId={folderId}
        initialTier={tier}
        initialFocus={focus}
        initialSort={sort}
        initialOrder={order}
      />
    </Suspense>
  );
}
