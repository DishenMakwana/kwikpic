import { Suspense, type JSX } from "react";
import { SyncedPhotosView } from "@/components/SyncedPhotosView";
import { getPhotosPage } from "@/lib/photosService";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function AllPhotosPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<JSX.Element> {
  const sp = await searchParams;
  const order = sp.order === "asc" ? "asc" : "desc";
  const folderRaw = typeof sp.folder === "string" ? sp.folder : "";
  const folderId = /^\d+$/.test(folderRaw) ? Number(folderRaw) : null;
  const storageType =
    sp.storage === "internal" || sp.storage === "external" ? sp.storage : null;

  const [initialStats, initialPhotosData] = await Promise.all([
    getLibraryStats().catch(() => null),
    getPhotosPage({
      limit: 200,
      offset: 0,
      order,
      folderId,
      favoritesOnly: false,
      storageType,
    }).catch(() => null),
  ]);

  return (
    <Suspense fallback={<div className="min-h-screen bg-zinc-950" />}>
      <SyncedPhotosView
        mode="gallery"
        initialStats={initialStats}
        initialPhotosData={initialPhotosData}
      />
    </Suspense>
  );
}
