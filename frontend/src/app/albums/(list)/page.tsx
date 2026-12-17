import type { JSX } from "react";
import { AlbumsClient } from "@/components/AlbumsClient";
import { getAlbumsList } from "@/lib/albumsService";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function AlbumsPage(): Promise<JSX.Element> {
  const [initialStats, initialAlbums] = await Promise.all([
    getLibraryStats().catch(() => null),
    getAlbumsList().catch(() => null),
  ]);
  return (
    <AlbumsClient initialStats={initialStats} initialAlbums={initialAlbums} />
  );
}
