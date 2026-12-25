import { Suspense, type JSX } from "react";
import { CullingClient } from "@/components/CullingClient";
import { GallerySkeleton } from "@/components/PageSkeletons";
import { getCullingGroups } from "@/lib/cullingService";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function CullingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<JSX.Element> {
  const sp = await searchParams;
  const mode =
    sp.mode === "bursts" || sp.mode === "duplicates" ? sp.mode : "all";
  const order = sp.order === "asc" ? "asc" : "desc";
  const sort = sp.sort === "size" ? "size" : "date";
  const folderRaw = typeof sp.folder === "string" ? sp.folder : "";
  const folderId = /^\d+$/.test(folderRaw) ? Number(folderRaw) : null;
  const matchRaw = typeof sp.match === "string" ? Number(sp.match) : NaN;
  const minSimilarity =
    !Number.isNaN(matchRaw) && matchRaw >= 0.86 && matchRaw <= 0.98
      ? Number(matchRaw.toFixed(2))
      : 0.9;

  const [initialStats, initialGroupsData] = await Promise.all([
    getLibraryStats().catch(() => null),
    getCullingGroups({
      folderId,
      mode,
      minSimilarity,
      order,
      sort,
      limit: 40,
      offset: 0,
    }).catch(() => null),
  ]);

  return (
    <Suspense fallback={<GallerySkeleton />}>
      <CullingClient
        initialStats={initialStats}
        initialGroupsData={initialGroupsData}
      />
    </Suspense>
  );
}
