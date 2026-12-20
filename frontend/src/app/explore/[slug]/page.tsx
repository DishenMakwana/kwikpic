import { Suspense, type JSX } from "react";
import { ExploreDetailSkeleton } from "@/components/PageSkeletons";
import { ExploreDetailClient } from "@/components/explore/ExploreDetailClient";
import { fetchExploreCategoryDetail } from "@/lib/exploreService";
import { getLibraryStats } from "@/lib/statsService";
import type { ExploreSortField, ExploreSortOrder } from "@/types/explore";

export const dynamic = "force-dynamic";

interface ExploreDetailPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    folder?: string;
    threshold?: string;
    sort?: string;
    order?: string;
  }>;
}

export default async function ExploreDetailPage({
  params,
  searchParams,
}: ExploreDetailPageProps): Promise<JSX.Element> {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const folderRaw = sp.folder ? Number(sp.folder) : null;
  const folderId =
    folderRaw !== null && Number.isFinite(folderRaw) && folderRaw > 0
      ? folderRaw
      : null;
  const thresholdRaw = sp.threshold ? Number(sp.threshold) : null;
  const threshold =
    thresholdRaw !== null &&
    Number.isFinite(thresholdRaw) &&
    thresholdRaw >= 0.05 &&
    thresholdRaw <= 0.9
      ? thresholdRaw
      : null;
  const sort: ExploreSortField =
    sp.sort === "date" || sp.sort === "size" ? sp.sort : "relevance";
  const order: ExploreSortOrder = sp.order === "asc" ? "asc" : "desc";

  const [initialStats, initialDetail] = await Promise.all([
    getLibraryStats().catch(() => null),
    fetchExploreCategoryDetail({
      slug,
      folderId,
      threshold,
      sort,
      order,
      limit: 120,
      offset: 0,
    }).catch(() => null),
  ]);

  return (
    <Suspense fallback={<ExploreDetailSkeleton />}>
      <ExploreDetailClient
        slug={slug}
        initialStats={initialStats}
        initialDetail={initialDetail}
        initialFolderId={folderId}
        initialThreshold={threshold}
        initialSort={sort}
        initialOrder={order}
      />
    </Suspense>
  );
}
