import { Suspense, type JSX } from "react";
import { ExploreListSkeleton } from "@/components/PageSkeletons";
import { ExploreClient } from "@/components/explore/ExploreClient";
import { fetchExploreSummary } from "@/lib/exploreService";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

interface ExplorePageProps {
  searchParams: Promise<{ folder?: string }>;
}

export default async function ExplorePage({
  searchParams,
}: ExplorePageProps): Promise<JSX.Element> {
  const sp = await searchParams;
  const folderRaw = sp.folder ? Number(sp.folder) : null;
  const folderId =
    folderRaw !== null && Number.isFinite(folderRaw) && folderRaw > 0
      ? folderRaw
      : null;

  const [initialStats, initialSummary] = await Promise.all([
    getLibraryStats().catch(() => null),
    fetchExploreSummary({ folderId }).catch(() => null),
  ]);

  return (
    <Suspense fallback={<ExploreListSkeleton />}>
      <ExploreClient
        initialStats={initialStats}
        initialSummary={initialSummary}
        initialFolderId={folderId}
      />
    </Suspense>
  );
}
