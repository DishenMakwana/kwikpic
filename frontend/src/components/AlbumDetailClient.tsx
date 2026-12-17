"use client";

import { useCallback, useEffect, useMemo, useState, type JSX } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Clapperboard,
  Download,
  FolderHeart,
  Pencil,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { ConfirmDeleteModal } from "@/components/ConfirmDeleteModal";
import { PageTransition } from "@/components/PageTransition";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import { PhotoTimelineView } from "@/components/PhotoTimelineView";
import { SelectionDock } from "@/components/SelectionDock";
import { Sidebar } from "@/components/Sidebar";
import { SmartAlbumModal } from "@/components/SmartAlbumModal";
import { useRangeSelect } from "@/hooks/useRangeSelect";
import {
  albumZipUrl,
  bulkSetFavorite,
  deleteAlbum,
  downloadPhotosZip,
  fetchAlbumDetail,
  fetchStats,
  removePhotosFromAlbum,
  togglePhotoFavorite,
  updateAlbum,
} from "@/lib/api";
import type { AlbumDetailClientProps } from "@/types/components";
import type { AlbumSummary, LibraryStats, SearchMatch } from "@/types/face-search";

export function AlbumDetailClient({
  albumId,
  initialStats = null,
  initialDetail = null,
}: AlbumDetailClientProps): JSX.Element {
  const router = useRouter();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [album, setAlbum] = useState<AlbumSummary | null>(
    initialDetail?.album ?? null
  );
  const [photos, setPhotos] = useState<SearchMatch[]>(
    initialDetail?.photos ?? []
  );
  const [loading, setLoading] = useState(initialDetail === null);
  const [error, setError] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(initialDetail?.album.title ?? "");
  const [showEditRules, setShowEditRules] = useState(false);
  const [confirmDeleteAlbum, setConfirmDeleteAlbum] = useState(false);
  const [deletingAlbum, setDeletingAlbum] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const orderedPhotoIds = useMemo(() => photos.map((p) => p.photo_id), [photos]);
  const { rangeAnchorId, handleToggleSelect } = useRangeSelect({
    orderedPhotoIds,
    setSelectedIds,
  });

  const handleToggleSelectGroup = useCallback(
    (groupIds: number[]) => {
      setSelectedIds((prev) => {
        const allInGroup = groupIds.every((id) => prev.has(id));
        const next = new Set(prev);
        for (const id of groupIds) {
          if (allInGroup) next.delete(id);
          else next.add(id);
        }
        return next;
      });
    },
    []
  );

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, detail] = await Promise.all([
        fetchStats().catch(() => null),
        fetchAlbumDetail(albumId),
      ]);
      if (statsRes) setStats(statsRes);
      setAlbum(detail.album);
      setTitleDraft(detail.album.title);
      setPhotos(detail.photos);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load album");
    } finally {
      setLoading(false);
    }
  }, [albumId]);

  useEffect(() => {
    if (initialDetail === null) {
      void loadDetail();
    }
  }, [initialDetail, loadDetail]);

  const handleSaveTitle = async () => {
    if (!album || !titleDraft.trim()) {
      setEditingTitle(false);
      return;
    }
    try {
      const res = await updateAlbum(album.id, { title: titleDraft.trim() });
      setAlbum(res.album);
    } catch {
      // ignore transient error
    } finally {
      setEditingTitle(false);
    }
  };

  const handleDeleteAlbum = async () => {
    if (!album) return;
    setDeletingAlbum(true);
    try {
      await deleteAlbum(album.id);
      router.push("/albums");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete album");
      setDeletingAlbum(false);
      setConfirmDeleteAlbum(false);
    }
  };

  const handleToggleFavorite = async (photoId: number, nextFav: boolean) => {
    setPhotos((prev) =>
      prev.map((p) =>
        p.photo_id === photoId ? { ...p, is_favorite: nextFav } : p
      )
    );
    try {
      await togglePhotoFavorite(photoId, nextFav);
    } catch {
      // ignore
    }
  };

  const handleRemoveSelected = async () => {
    if (!album || selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    try {
      const res = await removePhotosFromAlbum(album.id, ids);
      setPhotos((prev) => prev.filter((p) => !selectedIds.has(p.photo_id)));
      setAlbum((prev) =>
        prev ? { ...prev, photo_count: res.photo_count } : null
      );
      setSelectedIds(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove photos");
    }
  };

  const handleBulkFavorite = async (nextFav: boolean) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setPhotos((prev) =>
      prev.map((p) =>
        selectedIds.has(p.photo_id) ? { ...p, is_favorite: nextFav } : p
      )
    );
    await bulkSetFavorite(ids, nextFav).catch(() => {});
    setSelectedIds(new Set());
  };

  const handleBulkZip = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setDownloadingZip(true);
    try {
      await downloadPhotosZip(ids);
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100 lg:flex-row">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        stats={stats}
      />

      <main className="flex min-w-0 flex-1 flex-col p-5 sm:p-7 lg:p-8">
        <PageTransition className="flex w-full flex-1 flex-col space-y-6">
          <section className="flex flex-1 flex-col rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5 shadow-xl shadow-black/20">
            {album ? (
              <>
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
                  <div className="flex items-center gap-3">
                    <Link
                      href="/albums"
                      aria-label="Back to albums"
                      className="rounded-xl border border-white/[0.08] bg-zinc-950/80 p-2 text-zinc-300 transition hover:bg-zinc-800"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </Link>
                    <div>
                      {editingTitle ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={titleDraft}
                            onChange={(e) => setTitleDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void handleSaveTitle();
                              if (e.key === "Escape") setEditingTitle(false);
                            }}
                            autoFocus
                            className="rounded-lg border border-emerald-500/50 bg-zinc-950 px-2.5 py-1 text-sm font-semibold text-zinc-100 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveTitle()}
                            className="rounded-lg bg-emerald-500 p-1.5 text-zinc-950"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <h1 className="text-base font-semibold text-zinc-100">
                            {album.title}
                          </h1>
                          {album.is_smart && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              <Sparkles className="h-2.5 w-2.5" />
                              Smart
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setTitleDraft(album.title);
                              setEditingTitle(true);
                            }}
                            aria-label="Rename album"
                            className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                      <p className="text-xs text-zinc-400">
                        {photos.length} photo{photos.length === 1 ? "" : "s"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {album.is_smart && (
                      <button
                        type="button"
                        onClick={() => setShowEditRules(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/25"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        Edit Rules
                      </button>
                    )}
                    {photos.length > 0 && (
                      <Link
                        href={`/studio?album_id=${album.id}`}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
                      >
                        <Clapperboard className="h-3.5 w-3.5 text-sky-400" />
                        Open in Studio
                      </Link>
                    )}
                    {photos.length > 0 && (
                      <a
                        href={albumZipUrl(album.id)}
                        download
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download ZIP
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteAlbum(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-900/50 bg-red-950/30 px-3 py-1.5 text-xs font-medium text-red-300 transition hover:bg-red-950/60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Album
                    </button>
                  </div>
                </div>

                {error && (
                  <p className="mb-4 rounded-xl border border-red-900/60 bg-red-950/40 px-4 py-3 text-xs text-red-300">
                    {error}
                  </p>
                )}

                {photos.length === 0 ? (
                  <div className="flex min-h-[260px] flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-zinc-950/40 py-14 text-center">
                    <FolderHeart className="mb-3 h-8 w-8 text-zinc-600" />
                    <p className="text-sm font-medium text-zinc-300">
                      This album is empty
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Select photos in Gallery or People and click Add to Album.
                    </p>
                  </div>
                ) : (
                  <PhotoTimelineView
                    matches={photos}
                    groupByDate={false}
                    showBoxes={false}
                    showSimilarity={false}
                    showFavoriteToggle
                    onToggleFavorite={handleToggleFavorite}
                    selectable
                    selectedIds={selectedIds}
                    rangeAnchorId={rangeAnchorId}
                    onToggleSelect={handleToggleSelect}
                    onToggleSelectGroup={handleToggleSelectGroup}
                    onSelectMatch={(_, idx) => setLightboxIndex(idx)}
                  />
                )}
              </>
            ) : loading ? (
              <div className="h-64 animate-pulse rounded-xl bg-zinc-950/60" />
            ) : (
              <div className="flex min-h-[260px] flex-col items-center justify-center text-center">
                <p className="text-sm font-medium text-zinc-300">
                  Album not found
                </p>
                <Link
                  href="/albums"
                  className="mt-3 rounded-xl border border-white/[0.08] px-3.5 py-2 text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  Back to Albums
                </Link>
              </div>
            )}
          </section>
        </PageTransition>
      </main>

      <SelectionDock
        selectedCount={selectedIds.size}
        allSelected={photos.length > 0 && selectedIds.size === photos.length}
        onToggleSelectAll={() => handleToggleSelectGroup(orderedPhotoIds)}
        onBulkFavorite={(nextFav) => void handleBulkFavorite(nextFav)}
        onBulkDownloadZip={() => void handleBulkZip()}
        downloadingZip={downloadingZip}
        deleteLabel="Remove"
        onRequestDelete={() => void handleRemoveSelected()}
        onClearSelection={() => setSelectedIds(new Set())}
      />

      <ConfirmDeleteModal
        open={confirmDeleteAlbum}
        title="Delete Album?"
        description={
          <>
            Delete album{" "}
            <span className="font-semibold text-zinc-100">
              {album?.title}
            </span>
            ?
          </>
        }
        warning="Your original photos will remain safely in your library."
        confirmLabel="Delete Album"
        isDeleting={deletingAlbum}
        onCancel={() => setConfirmDeleteAlbum(false)}
        onConfirm={() => void handleDeleteAlbum()}
      />

      <PhotoLightbox
        matches={photos}
        activeIndex={lightboxIndex}
        onSelectIndex={setLightboxIndex}
        showSimilarity={false}
        onDeletePhoto={(pid) => {
          setPhotos((prev) => prev.filter((p) => p.photo_id !== pid));
          setAlbum((prev) =>
            prev
              ? { ...prev, photo_count: Math.max(0, prev.photo_count - 1) }
              : null
          );
        }}
        onSetAsCover={async (pid) => {
          if (!album) return;
          const res = await updateAlbum(album.id, { cover_photo_id: pid });
          setAlbum(res.album);
        }}
      />

      {album && album.is_smart && (
        <SmartAlbumModal
          open={showEditRules}
          initialAlbum={album}
          folders={stats?.synced_folders ?? []}
          onClose={() => setShowEditRules(false)}
          onSaved={() => {
            void loadDetail();
          }}
        />
      )}
    </div>
  );
}
