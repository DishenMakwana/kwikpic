import { Suspense, type JSX } from "react";
import { InsightsSkeleton } from "@/components/PageSkeletons";
import { InsightsClient } from "@/components/insights/InsightsClient";
import { fetchLibraryInsights } from "@/lib/insightsService";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

interface InsightsPageProps {
  searchParams: Promise<{
    folder_id?: string;
    year?: string;
  }>;
}

export default async function InsightsPage({
  searchParams,
}: InsightsPageProps): Promise<JSX.Element> {
  const sp = await searchParams;
  const folderId = sp.folder_id ? Number(sp.folder_id) : null;
  const year = sp.year ? Number(sp.year) : null;
  const validFolderId =
    folderId !== null && Number.isFinite(folderId) && folderId > 0
      ? folderId
      : null;
  const validYear =
    year !== null && Number.isFinite(year) && year >= 1970 ? year : null;

  const [initialStats, initialInsights] = await Promise.all([
    getLibraryStats().catch(() => null),
    fetchLibraryInsights({ folderId: validFolderId, year: validYear }).catch(
      () => null
    ),
  ]);

  return (
    <Suspense fallback={<InsightsSkeleton />}>
      <InsightsClient
        initialStats={initialStats}
        initialInsights={initialInsights}
        initialFolderId={validFolderId}
        initialYear={validYear}
      />
    </Suspense>
  );
}
