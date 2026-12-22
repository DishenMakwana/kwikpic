import { Suspense, type JSX } from "react";
import { SlideshowSkeleton } from "@/components/PageSkeletons";
import { StudioClient } from "@/components/studio/StudioClient";
import { getAlbumsList } from "@/lib/albumsService";
import { getLibraryStats } from "@/lib/statsService";
import { fetchStudioPhotos } from "@/lib/studioService";

export const dynamic = "force-dynamic";

interface SlideshowPageProps {
  searchParams: Promise<{
    ids?: string;
    album_id?: string;
  }>;
}

export default async function SlideshowPage({
  searchParams,
}: SlideshowPageProps): Promise<JSX.Element> {
  const sp = await searchParams;
  const albumRaw = sp.album_id ? Number(sp.album_id) : null;
  const albumId =
    albumRaw !== null && Number.isFinite(albumRaw) && albumRaw > 0
      ? albumRaw
      : null;
  const ids = typeof sp.ids === "string" && sp.ids.trim() ? sp.ids.trim() : null;

  const [initialStats, initialAlbums, initialStudioData] = await Promise.all([
    getLibraryStats().catch(() => null),
    getAlbumsList().catch(() => []),
    ids || albumId
      ? fetchStudioPhotos({ ids, albumId }).catch(() => null)
      : Promise.resolve(null),
  ]);

  return (
    <Suspense fallback={<SlideshowSkeleton />}>
      <StudioClient
        initialStats={initialStats}
        initialAlbums={initialAlbums ?? []}
        initialStudioData={initialStudioData}
        initialAlbumId={albumId}
        initialIds={ids}
        initialMode="slideshow"
      />
    </Suspense>
  );
}
