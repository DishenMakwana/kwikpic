import type { JSX } from "react";
import { notFound } from "next/navigation";
import { AlbumDetailClient } from "@/components/AlbumDetailClient";
import { getAlbumDetail } from "@/lib/albumsService";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function AlbumDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<JSX.Element> {
  const { id } = await params;
  const albumId = Number(id);
  if (!Number.isInteger(albumId) || albumId <= 0) {
    notFound();
  }
  const [initialStats, initialDetail] = await Promise.all([
    getLibraryStats().catch(() => null),
    getAlbumDetail(albumId).catch(() => null),
  ]);
  return (
    <AlbumDetailClient
      albumId={albumId}
      initialStats={initialStats}
      initialDetail={initialDetail}
    />
  );
}
