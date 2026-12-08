"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
} from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Check,
  ChevronDown,
  Folder,
  FolderSync,
  HardDrive,
  Images,
  Laptop,
  Loader2,
  Search,
  Star,
  X,
} from "lucide-react";
import { ConfirmDeleteModal } from "@/components/ConfirmDeleteModal";
import { PageTransition } from "@/components/PageTransition";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import { PhotoTimelineView } from "@/components/PhotoTimelineView";
import { SelectionDock } from "@/components/SelectionDock";
import { Sidebar } from "@/components/Sidebar";
import { usePhotoActions } from "@/hooks/usePhotoActions";
import {
  fetchAllPhotos,
  fetchStats,
  getCachedPhotos,
  getCachedStats,
} from "@/lib/api";
import type { SyncedPhotosViewProps } from "@/types/components";
import type {
  AllPhotosResponse,
  LibraryStats,
  SearchMatch,
  SyncedFolder,
} from "@/types/face-search";

const PAGE_SIZE = 200;

function getFolderLabel(folder: SyncedFolder): string {
  const custom = folder.display_name?.trim();
  if (custom) return custom;
  const cleaned = folder.folder_path.replace(/[/\\]+$/, "");
  const parts = cleaned.split(/[/\\]/);
  return parts[parts.length - 1] || folder.folder_path;
}

export function SyncedPhotosView({
  mode,
  initialStats = null,
  initialPhotosData = null,
}: SyncedPhotosViewProps): JSX.Element {
  const isFavorites = mode === "favorites";
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const orderParam = searchParams.get("order");
  const sortOrder: "asc" | "desc" = orderParam === "asc" ? "asc" : "desc";

  const folderParam = searchParams.get("folder");
  const selectedFolderId =
    folderParam && /^\d+$/.test(folderParam) ? Number(folderParam) : null;
  const storageParam = searchParams.get("storage");
  const selectedStorageType: "internal" | "external" | null =
    storageParam === "internal" || storageParam === "external"
      ? storageParam
      : null;

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [photos, setPhotos] = useState<SearchMatch[]>(
    initialPhotosData?.photos ?? []
  );
  const [total, setTotal] = useState(initialPhotosData?.total ?? 0);
  const [hasMore, setHasMore] = useState(initialPhotosData?.has_more ?? false);
  const [loading, setLoading] = useState(!initialPhotosData);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [folderQuery, setFolderQuery] = useState("");

  const {
    selectedIds,
    setSelectedIds,
    selectedCount,
    downloadingZip,
    deleteModalOpen,
    setDeleteModalOpen,
    isDeleting,
    handleToggleSelect,
    handleToggleSelectGroup,
    handleToggleFavorite,
    handleBulkFavorite,
    handleBulkDownloadZip,
    handleConfirmBulkDelete,
  } = usePhotoActions({
    setPhotos,
    setError,
    setNotice,
    removeOnUnfavorite: isFavorites,
    onUnfavoriteCountChange: (delta) => {
      sessionCacheRef.current.clear();
      setTotal((t) => Math.max(0, t + delta));
    },
    onDeleted: async (deletedCount) => {
      sessionCacheRef.current.clear();
      setTotal((t) => Math.max(0, t - deletedCount));
      const freshStats = await fetchStats().catch(() => null);
      if (freshStats) setStats(freshStats);
    },
  });

  const sentinelRef = useRef<HTMLDivElement>(null);
  const folderMenuRef = useRef<HTMLDivElement>(null);
  const loadingMoreRef = useRef(false);
  const sessionCacheRef = useRef<Map<string, AllPhotosResponse>>(new Map());

  const currentFilterKey = `${mode}:${sortOrder}:${selectedFolderId ?? "all"}:${selectedStorageType ?? "all"}`;

  useEffect(() => {
    if (initialPhotosData && !sessionCacheRef.current.has(currentFilterKey)) {
      sessionCacheRef.current.set(currentFilterKey, initialPhotosData);
    }
  }, [initialPhotosData, currentFilterKey]);

  useEffect(() => {
    if (orderParam !== "asc" && orderParam !== "desc") {
      const params = new URLSearchParams(searchParams.toString());
      params.set("order", sortOrder);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    }
  }, [orderParam, sortOrder, pathname, router, searchParams]);

  const handleToggleOrder = useCallback(() => {
    const nextOrder = sortOrder === "desc" ? "asc" : "desc";
    const params = new URLSearchParams(searchParams.toString());
    params.set("order", nextOrder);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [sortOrder, pathname, router, searchParams]);

  const handleFolderChange = useCallback(
    (nextFolderId: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (nextFolderId) {
        params.set("folder", nextFolderId);
      } else {
        params.delete("folder");
      }
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const handleStorageChange = useCallback(
    (nextStorage: "" | "internal" | "external") => {
      const params = new URLSearchParams(searchParams.toString());
      if (nextStorage) {
        params.set("storage", nextStorage);
      } else {
        params.delete("storage");
      }
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  useEffect(() => {
    let cancelled = false;

    async function loadInitial() {
      const sessionHit = sessionCacheRef.current.get(currentFilterKey);
      if (sessionHit) {
        setPhotos(sessionHit.photos);
        setTotal(sessionHit.total);
        setHasMore(sessionHit.has_more);
        setLoading(false);
        return;
      }

      const cachedStats = getCachedStats();
      if (cachedStats) setStats(cachedStats);
      const cached = getCachedPhotos({
        limit: PAGE_SIZE,
        offset: 0,
        order: sortOrder,
        folderId: selectedFolderId,
        favoritesOnly: isFavorites,
        storageType: selectedStorageType,
      });
      if (cached) {
        setPhotos(cached.photos);
        setTotal(cached.total);
        setHasMore(cached.has_more);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);
      setSelectedIds(new Set());
      try {
        const [statsData, res] = await Promise.all([
          fetchStats().catch(() => null),
          fetchAllPhotos({
            limit: PAGE_SIZE,
            offset: 0,
            order: sortOrder,
            folderId: selectedFolderId,
            favoritesOnly: isFavorites,
            storageType: selectedStorageType,
          }),
        ]);
        if (cancelled) return;
        if (statsData) setStats(statsData);
        sessionCacheRef.current.set(currentFilterKey, res);
        setPhotos(res.photos);
        setTotal(res.total);
        setHasMore(res.has_more);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load synced photos"
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [
    currentFilterKey,
    sortOrder,
    selectedFolderId,
    isFavorites,
    selectedStorageType,
    setSelectedIds,
  ]);

  const loadMore = useCallback(async () => {
    if (loading || loadingMoreRef.current || !hasMore) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const res = await fetchAllPhotos({
        limit: PAGE_SIZE,
        offset: photos.length,
        order: sortOrder,
        folderId: selectedFolderId,
        favoritesOnly: isFavorites,
        storageType: selectedStorageType,
      });
      setPhotos((prev) => {
        const seen = new Set(prev.map((p) => p.photo_id));
        const next = res.photos.filter((p) => !seen.has(p.photo_id));
        return [...prev, ...next];
      });
      setTotal(res.total);
      setHasMore(res.has_more);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load more photos"
      );
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [
    loading,
    hasMore,
    photos.length,
    sortOrder,
    selectedFolderId,
    isFavorites,
  ]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadMore();
        }
      },
      { rootMargin: "400px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  const syncedFolders = useMemo(
    () => stats?.synced_folders ?? [],
    [stats?.synced_folders]
  );

  const selectedFolder = useMemo(
    () => syncedFolders.find((f) => f.id === selectedFolderId) ?? null,
    [syncedFolders, selectedFolderId]
  );

  const filteredFolders = useMemo(() => {
    const q = folderQuery.trim().toLowerCase();
    if (!q) return syncedFolders;
    return syncedFolders.filter((f) =>
      getFolderLabel(f).toLowerCase().includes(q)
    );
  }, [syncedFolders, folderQuery]);

  useEffect(() => {
    if (!folderMenuOpen) return;
    function onPointerDown(e: MouseEvent) {
      if (
        folderMenuRef.current &&
        !folderMenuRef.current.contains(e.target as Node)
      ) {
        setFolderMenuOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setFolderMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [folderMenuOpen]);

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
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
              <div>
                <h1 className="text-base font-semibold text-zinc-100">
                  {isFavorites ? "Favorites" : "Gallery"}
                </h1>
                <p className="text-xs text-zinc-400">
                  {loading
                    ? isFavorites
                      ? "Loading favorite photos..."
                      : "Loading synced photos..."
                    : `${total.toLocaleString()} ${
                        isFavorites ? "favorite" : "synced"
                      } ${total === 1 ? "photo" : "photos"} · Sorted by date (${sortOrder})`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full border border-emerald-800/70 bg-emerald-950/60 px-3 py-1 text-xs font-semibold text-emerald-300">
                  {total.toLocaleString()} {total === 1 ? "photo" : "photos"}
                </span>

                <div
                  role="group"
                  aria-label="Filter by storage type"
                  className="inline-flex items-center rounded-xl border border-white/[0.08] bg-zinc-950/80 p-0.5 text-xs"
                >
                  {(
                    [
                      { key: "", label: "All", icon: null },
                      { key: "internal", label: "Internal", icon: Laptop },
                      { key: "external", label: "External", icon: HardDrive },
                    ] as const
                  ).map(({ key, label, icon: Icon }) => {
                    const active =
                      (key === "" && selectedStorageType === null) ||
                      key === selectedStorageType;
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => handleStorageChange(key)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                          active
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {Icon && <Icon className="h-3 w-3" />}
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>

                {syncedFolders.length > 1 && (
                  <div ref={folderMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setFolderMenuOpen((open) => !open);
                        setFolderQuery("");
                      }}
                      aria-haspopup="listbox"
                      aria-expanded={folderMenuOpen}
                      className="inline-flex max-w-[220px] items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/[0.16] hover:bg-zinc-800"
                    >
                      <Folder className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <span className="truncate">
                        {selectedFolder
                          ? getFolderLabel(selectedFolder)
                          : "All Folders"}
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform ${
                          folderMenuOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>

                    {folderMenuOpen && (
                      <div
                        role="listbox"
                        aria-label="Filter by synced folder"
                        className="absolute right-0 z-30 mt-2 w-72 overflow-hidden rounded-2xl border border-white/[0.1] bg-[#141416]/95 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl"
                      >
                        {syncedFolders.length > 6 && (
                          <div className="mb-1.5 flex items-center gap-2 rounded-xl border border-white/[0.07] bg-zinc-950/80 px-2.5 py-1.5">
                            <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                            <input
                              type="text"
                              value={folderQuery}
                              onChange={(e) => setFolderQuery(e.target.value)}
                              placeholder="Filter folders..."
                              autoFocus
                              className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                            />
                          </div>
                        )}

                        <div className="max-h-72 space-y-0.5 overflow-y-auto pr-0.5">
                          <button
                            type="button"
                            role="option"
                            aria-selected={selectedFolderId === null}
                            onClick={() => {
                              handleFolderChange("");
                              setFolderMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                              selectedFolderId === null
                                ? "bg-emerald-500/15 font-medium text-emerald-300"
                                : "text-zinc-200 hover:bg-white/[0.05]"
                            }`}
                          >
                            <span className="flex items-center gap-2 truncate">
                              <Check
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  selectedFolderId === null
                                    ? "text-emerald-400 opacity-100"
                                    : "opacity-0"
                                }`}
                              />
                              <span>All Folders</span>
                            </span>
                            <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                              {stats?.photo_count?.toLocaleString() ?? ""}
                            </span>
                          </button>

                          {filteredFolders.map((folder) => {
                            const active = selectedFolderId === folder.id;
                            return (
                              <button
                                key={folder.id}
                                type="button"
                                role="option"
                                aria-selected={active}
                                onClick={() => {
                                  handleFolderChange(String(folder.id));
                                  setFolderMenuOpen(false);
                                }}
                                className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                                  active
                                    ? "bg-emerald-500/15 font-medium text-emerald-300"
                                    : "text-zinc-200 hover:bg-white/[0.05]"
                                }`}
                              >
                                <span className="flex min-w-0 items-center gap-2">
                                  <Check
                                    className={`h-3.5 w-3.5 shrink-0 ${
                                      active
                                        ? "text-emerald-400 opacity-100"
                                        : "opacity-0"
                                    }`}
                                  />
                                  <span className="truncate">
                                    {getFolderLabel(folder)}
                                  </span>
                                </span>
                                <span className="shrink-0 rounded-md bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                                  {folder.photo_count.toLocaleString()}
                                </span>
                              </button>
                            );
                          })}

                          {filteredFolders.length === 0 && (
                            <p className="px-3 py-4 text-center text-xs text-zinc-500">
                              No matching folders
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleToggleOrder}
                  title={`Toggle sort direction (currently ${sortOrder.toUpperCase()})`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-zinc-800"
                >
                  {sortOrder === "desc" ? (
                    <ArrowDownWideNarrow className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowUpNarrowWide className="h-3.5 w-3.5" />
                  )}
                  <span>{sortOrder === "desc" ? "Newest ↓" : "Oldest ↑"}</span>
                </button>
              </div>
            </div>

            {error && (
              <div className="mb-4 rounded-xl border border-red-900/60 bg-red-950/40 px-4 py-3 text-sm text-red-300">
                {error}
              </div>
            )}

            {notice && (
              <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-amber-800/60 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-200">
                <span>{notice}</span>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className="rounded p-0.5 text-amber-300/80 hover:bg-amber-900/40 hover:text-amber-100"
                  aria-label="Dismiss notice"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {loading ? (
              <div className="space-y-7">
                {[
                  ["flex-[1.3]", "flex-[0.8]", "flex-[1.5]", "flex-[1.1]"],
                  ["flex-[0.9]", "flex-[1.4]", "flex-[1.0]", "flex-[1.3]"],
                  ["flex-[1.5]", "flex-[0.9]", "flex-[1.2]", "flex-[0.9]"],
                ].map((widths, gIdx) => (
                  <div key={gIdx} className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="h-4 w-32 animate-pulse rounded bg-zinc-800/80" />
                      <div className="h-3 w-14 animate-pulse rounded bg-zinc-800/60" />
                    </div>
                    <div className="flex gap-1">
                      {widths.map((flexClass, cIdx) => (
                        <div
                          key={cIdx}
                          className={`h-48 ${flexClass} animate-pulse rounded bg-zinc-900/90`}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : photos.length === 0 ? (
              <div className="flex min-h-[320px] flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-zinc-950/40 py-14 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-900 ring-1 ring-white/[0.08]">
                  {isFavorites ? (
                    <Star className="h-6 w-6 text-zinc-500" />
                  ) : (
                    <Images className="h-6 w-6 text-zinc-500" />
                  )}
                </div>
                <p className="text-sm font-medium text-zinc-300">
                  {isFavorites
                    ? "No favorite photos yet"
                    : "No synced photos yet"}
                </p>
                <p className="mt-1 max-w-sm text-xs text-zinc-500">
                  {isFavorites
                    ? "Hover any photo in Gallery and click the star icon to save it to Favorites."
                    : "Index a local folder in Photo Library to browse all your photos here."}
                </p>
                <Link
                  href={isFavorites ? "/photos" : "/library"}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                >
                  {isFavorites ? (
                    <>
                      <Images className="h-3.5 w-3.5" />
                      Browse Gallery
                    </>
                  ) : (
                    <>
                      <FolderSync className="h-3.5 w-3.5" />
                      Go to Photo Library
                    </>
                  )}
                </Link>
              </div>
            ) : (
              <>
                <PhotoTimelineView
                  matches={photos}
                  groupByDate
                  showBoxes={false}
                  showSimilarity={false}
                  showFavoriteToggle
                  onToggleFavorite={(photoId, nextFav) =>
                    void handleToggleFavorite(photoId, nextFav)
                  }
                  selectable
                  selectedIds={selectedIds}
                  onToggleSelect={handleToggleSelect}
                  onToggleSelectGroup={handleToggleSelectGroup}
                  onSelectMatch={(_, idx) => setLightboxIndex(idx)}
                />

                {hasMore && (
                  <div
                    ref={sentinelRef}
                    className="mt-6 flex items-center justify-center py-4"
                  >
                    <button
                      type="button"
                      onClick={() => void loadMore()}
                      disabled={loadingMore}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-4 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
                    >
                      {loadingMore ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                          Loading more photos...
                        </>
                      ) : (
                        `Load more (${(total - photos.length).toLocaleString()} remaining)`
                      )}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        </PageTransition>
      </main>

      <SelectionDock
        selectedCount={selectedCount}
        allSelected={
          photos.length > 0 && photos.every((p) => selectedIds.has(p.photo_id))
        }
        isFavoritesMode={isFavorites}
        downloadingZip={downloadingZip}
        onToggleSelectAll={() =>
          handleToggleSelectGroup(photos.map((p) => p.photo_id))
        }
        onBulkFavorite={(nextFav) => void handleBulkFavorite(nextFav)}
        onBulkDownloadZip={() => void handleBulkDownloadZip()}
        onRequestDelete={() => setDeleteModalOpen(true)}
        onClearSelection={() => setSelectedIds(new Set())}
      />

      <PhotoLightbox
        matches={photos}
        activeIndex={lightboxIndex}
        onSelectIndex={setLightboxIndex}
        showSimilarity={false}
      />

      <ConfirmDeleteModal
        open={deleteModalOpen}
        title="Are you sure you want to delete?"
        description={`You are about to delete ${selectedCount} ${
          selectedCount === 1 ? "photo" : "photos"
        } from your library.`}
        warning="This will permanently delete the original image file(s) from their source path on disk and remove them from the database."
        confirmLabel={`Delete ${selectedCount}`}
        isDeleting={isDeleting}
        onCancel={() => !isDeleting && setDeleteModalOpen(false)}
        onConfirm={() => void handleConfirmBulkDelete()}
      />
    </div>
  );
}
