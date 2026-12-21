"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Award,
  Check,
  ChevronDown,
  Folder,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";
import { AddToAlbumModal } from "@/components/AddToAlbumModal";
import { ConfirmDeleteModal } from "@/components/ConfirmDeleteModal";
import { PageTransition } from "@/components/PageTransition";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import { PhotoTimelineView } from "@/components/PhotoTimelineView";
import { SelectionDock } from "@/components/SelectionDock";
import { Sidebar } from "@/components/Sidebar";
import { usePhotoActions } from "@/hooks/usePhotoActions";
import { fetchStats } from "@/lib/api";
import {
  fetchBestShots,
  getCachedBestShots,
  invalidateBestShotsCache,
} from "@/lib/bestShotsService";
import { toast } from "@/lib/toast";
import type {
  BestShotsClientProps,
  BestShotsFocus,
  BestShotsResponse,
  BestShotsSortField,
  BestShotsSortOrder,
  BestShotsTier,
} from "@/types/best-shots";
import type { LibraryStats, SearchMatch } from "@/types/face-search";

const PAGE_SIZE = 120;

const TIER_OPTIONS: { key: BestShotsTier; label: string }[] = [
  { key: "top10", label: "Top 10%" },
  { key: "top25", label: "Top 25%" },
  { key: "score75", label: "75+ Score" },
  { key: "all", label: "All" },
];

const FOCUS_OPTIONS: { key: BestShotsFocus; label: string }[] = [
  { key: "all", label: "All Subjects" },
  { key: "people", label: "People" },
  { key: "scenic", label: "Scenic" },
];

const SORT_OPTIONS: {
  label: string;
  sort: BestShotsSortField;
  order: BestShotsSortOrder;
}[] = [
  { label: "Highest Score", sort: "score", order: "desc" },
  { label: "Newest", sort: "date", order: "desc" },
  { label: "Oldest", sort: "date", order: "asc" },
  { label: "Largest", sort: "size", order: "desc" },
];

export function BestShotsClient({
  initialStats,
  initialData,
  initialFolderId,
  initialTier,
  initialFocus,
  initialSort,
  initialOrder,
}: BestShotsClientProps): JSX.Element {
  const router = useRouter();
  const searchParams = useSearchParams();

  const cachedInitial =
    initialData ??
    getCachedBestShots({
      folderId: initialFolderId,
      tier: initialTier,
      focus: initialFocus,
      sort: initialSort,
      order: initialOrder,
      limit: PAGE_SIZE,
      offset: 0,
    });

  const [collapsed, setCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [data, setData] = useState<BestShotsResponse | null>(cachedInitial);
  const [photos, setPhotos] = useState<SearchMatch[]>(
    cachedInitial?.photos ?? []
  );
  const [total, setTotal] = useState<number>(cachedInitial?.total ?? 0);
  const [hasMore, setHasMore] = useState<boolean>(
    cachedInitial?.has_more ?? false
  );
  const [folderId, setFolderId] = useState<number | null>(initialFolderId);
  const [tier, setTier] = useState<BestShotsTier>(initialTier);
  const [focus, setFocus] = useState<BestShotsFocus>(initialFocus);
  const [sort, setSort] = useState<BestShotsSortField>(initialSort);
  const [order, setOrder] = useState<BestShotsSortOrder>(initialOrder);
  const [loading, setLoading] = useState(!cachedInitial);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [albumModalOpen, setAlbumModalOpen] = useState(false);

  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [folderQuery, setFolderQuery] = useState("");
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const folderMenuRef = useRef<HTMLDivElement | null>(null);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);
  const loadingMoreRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (folderMenuRef.current && !folderMenuRef.current.contains(target)) {
        setFolderMenuOpen(false);
      }
      if (sortMenuRef.current && !sortMenuRef.current.contains(target)) {
        setSortMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFolderMenuOpen(false);
        setSortMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const orderedPhotoIds = useMemo(
    () => photos.map((p) => p.photo_id),
    [photos]
  );

  const actions = usePhotoActions({
    setPhotos,
    setError: (msg) => {
      if (msg) toast.error(msg);
    },
    setNotice: (msg) => {
      if (msg) toast.success(msg);
    },
    onDeleted: (count) => {
      setTotal((prev) => Math.max(0, prev - count));
      invalidateBestShotsCache();
    },
    orderedPhotoIds,
  });

  const loadBestShots = useCallback(
    async (opts: {
      nextFolderId: number | null;
      nextTier: BestShotsTier;
      nextFocus: BestShotsFocus;
      nextSort: BestShotsSortField;
      nextOrder: BestShotsSortOrder;
      offset?: number;
      append?: boolean;
      fresh?: boolean;
    }) => {
      if (opts.append) {
        setLoadingMore(true);
      } else if (opts.fresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const [res, statsRes] = await Promise.all([
          fetchBestShots({
            folderId: opts.nextFolderId,
            tier: opts.nextTier,
            focus: opts.nextFocus,
            sort: opts.nextSort,
            order: opts.nextOrder,
            limit: PAGE_SIZE,
            offset: opts.offset ?? 0,
            fresh: opts.fresh,
          }),
          stats ? Promise.resolve(stats) : fetchStats().catch(() => null),
        ]);
        setData(res);
        setTotal(res.total);
        setHasMore(res.has_more);
        setPhotos((prev) => {
          if (!opts.append) return res.photos;
          const seen = new Set(prev.map((p) => p.photo_id));
          return [...prev, ...res.photos.filter((p) => !seen.has(p.photo_id))];
        });
        if (statsRes) setStats(statsRes);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to load best shots."
        );
      } finally {
        loadingMoreRef.current = false;
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    },
    [stats]
  );

  useEffect(() => {
    if (!cachedInitial) {
      void loadBestShots({
        nextFolderId: initialFolderId,
        nextTier: initialTier,
        nextFocus: initialFocus,
        nextSort: initialSort,
        nextOrder: initialOrder,
      });
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (loading || loadingMoreRef.current || !hasMore) return;
    loadingMoreRef.current = true;
    await loadBestShots({
      nextFolderId: folderId,
      nextTier: tier,
      nextFocus: focus,
      nextSort: sort,
      nextOrder: order,
      offset: photos.length,
      append: true,
    });
  }, [loading, hasMore, loadBestShots, folderId, tier, focus, sort, order, photos.length]);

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

  const applyFilters = useCallback(
    (
      nextFolderId: number | null,
      nextTier: BestShotsTier,
      nextFocus: BestShotsFocus,
      nextSort: BestShotsSortField,
      nextOrder: BestShotsSortOrder
    ) => {
      setFolderId(nextFolderId);
      setTier(nextTier);
      setFocus(nextFocus);
      setSort(nextSort);
      setOrder(nextOrder);
      actions.setSelectedIds(new Set());

      const next = new URLSearchParams(searchParams.toString());
      if (nextFolderId !== null) next.set("folder", String(nextFolderId));
      else next.delete("folder");
      next.set("tier", nextTier);
      next.set("focus", nextFocus);
      next.set("sort", nextSort);
      next.set("order", nextOrder);
      router.replace(`/best-shots?${next.toString()}`, { scroll: false });

      void loadBestShots({
        nextFolderId,
        nextTier,
        nextFocus,
        nextSort,
        nextOrder,
      });
    },
    [actions, loadBestShots, router, searchParams]
  );

  const syncedFolders = stats?.synced_folders ?? [];
  const selectedFolder = syncedFolders.find((f) => f.id === folderId) ?? null;
  const getFolderLabel = useCallback(
    (f: (typeof syncedFolders)[number]) =>
      f.display_name || f.folder_path.split(/[/\\]/).pop() || f.folder_path,
    []
  );
  const filteredFolders = useMemo(() => {
    const q = folderQuery.trim().toLowerCase();
    if (!q) return syncedFolders;
    return syncedFolders.filter((f) =>
      getFolderLabel(f).toLowerCase().includes(q)
    );
  }, [folderQuery, getFolderLabel, syncedFolders]);

  const currentSortLabel =
    SORT_OPTIONS.find((o) => o.sort === sort && o.order === order)?.label ??
    "Highest Score";

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100 lg:flex-row">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((p) => !p)}
        stats={stats}
      />

      <main className="min-w-0 flex-1 p-4 sm:p-6">
        <PageTransition className="mx-auto flex w-full max-w-7xl flex-col gap-5">
          <header className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#111214] p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                  <Award className="h-5 w-5" />
                </div>
                <div>
                  <h1 className="text-lg font-semibold tracking-tight text-zinc-100">
                    Best Shots
                  </h1>
                  <p className="text-xs text-zinc-400">
                    {data
                      ? `${total.toLocaleString()} curated hero shots from ${data.scored_total.toLocaleString()} scored photos`
                      : "Scoring photos by composition, sharpness, and subject clarity..."}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* All Folders Dropdown */}
                <div ref={folderMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setFolderMenuOpen((o) => !o);
                      setFolderQuery("");
                      setSortMenuOpen(false);
                    }}
                    className="inline-flex h-9 max-w-[200px] items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
                  >
                    <Folder className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span className="truncate">
                      {selectedFolder
                        ? getFolderLabel(selectedFolder)
                        : "All Folders"}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  </button>
                  {folderMenuOpen && (
                    <div className="absolute right-0 z-30 mt-2 w-72 overflow-hidden rounded-2xl border border-white/[0.1] bg-[#141416]/95 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl">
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
                          onClick={() => {
                            setFolderMenuOpen(false);
                            applyFilters(null, tier, focus, sort, order);
                          }}
                          className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs ${
                            folderId === null
                              ? "bg-emerald-500/15 font-medium text-emerald-300"
                              : "text-zinc-200 hover:bg-white/[0.05]"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <Check
                              className={`h-3.5 w-3.5 ${
                                folderId === null ? "opacity-100" : "opacity-0"
                              }`}
                            />
                            <span>All Folders</span>
                          </span>
                        </button>
                        {filteredFolders.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => {
                              setFolderMenuOpen(false);
                              applyFilters(f.id, tier, focus, sort, order);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs ${
                              folderId === f.id
                                ? "bg-emerald-500/15 font-medium text-emerald-300"
                                : "text-zinc-200 hover:bg-white/[0.05]"
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <Check
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  folderId === f.id
                                    ? "opacity-100"
                                    : "opacity-0"
                                }`}
                              />
                              <span className="truncate">
                                {getFolderLabel(f)}
                              </span>
                            </span>
                            <span className="shrink-0 rounded-md bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                              {f.photo_count.toLocaleString()}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Sort Dropdown */}
                <div ref={sortMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setSortMenuOpen((o) => !o);
                      setFolderMenuOpen(false);
                    }}
                    className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
                  >
                    <span>{currentSortLabel}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                  </button>
                  {sortMenuOpen && (
                    <div className="absolute right-0 z-30 mt-2 w-44 rounded-2xl border border-white/[0.1] bg-[#141416]/95 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl">
                      {SORT_OPTIONS.map((opt) => {
                        const active = opt.sort === sort && opt.order === order;
                        return (
                          <button
                            key={`${opt.sort}-${opt.order}`}
                            type="button"
                            onClick={() => {
                              setSortMenuOpen(false);
                              applyFilters(
                                folderId,
                                tier,
                                focus,
                                opt.sort,
                                opt.order
                              );
                            }}
                            className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs ${
                              active
                                ? "bg-emerald-500/15 font-medium text-emerald-300"
                                : "text-zinc-200 hover:bg-white/[0.05]"
                            }`}
                          >
                            <Check
                              className={`h-3.5 w-3.5 ${
                                active ? "opacity-100" : "opacity-0"
                              }`}
                            />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    void loadBestShots({
                      nextFolderId: folderId,
                      nextTier: tier,
                      nextFocus: focus,
                      nextSort: sort,
                      nextOrder: order,
                      fresh: true,
                    })
                  }
                  disabled={refreshing}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 hover:text-emerald-300 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                  />
                  Refresh
                </button>
              </div>
            </div>

            {/* Tier & Subject Focus Pills */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {TIER_OPTIONS.map((t) => {
                  const active = tier === t.key;
                  const count = data?.tier_counts?.[t.key];
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() =>
                        applyFilters(folderId, t.key, focus, sort, order)
                      }
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                          : "border-white/[0.06] bg-zinc-950/60 text-zinc-300 hover:border-white/[0.14] hover:text-zinc-100"
                      }`}
                    >
                      <span>{t.label}</span>
                      {count !== undefined && (
                        <span className="font-mono text-[10px] text-zinc-400">
                          {count.toLocaleString()}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex rounded-xl border border-white/[0.08] bg-zinc-950 p-0.5 text-xs">
                {FOCUS_OPTIONS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() =>
                      applyFilters(folderId, tier, f.key, sort, order)
                    }
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${
                      focus === f.key
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </header>

          {loading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
                <div
                  key={i}
                  className="aspect-square animate-pulse rounded-xl bg-zinc-900/50"
                />
              ))}
            </div>
          ) : (
            <>
              <PhotoTimelineView
                matches={photos}
                groupByDate={sort === "date"}
                showSimilarity={sort === "score"}
                showFavoriteToggle
                onToggleFavorite={(pid, next) =>
                  void actions.handleToggleFavorite(pid, next)
                }
                selectable
                selectedIds={actions.selectedIds}
                rangeAnchorId={actions.rangeAnchorId}
                onToggleSelect={actions.handleToggleSelect}
                onToggleSelectGroup={actions.handleToggleSelectGroup}
                onSelectMatch={(_m, idx) => setLightboxIndex(idx)}
              />

              {hasMore && (
                <div
                  ref={sentinelRef}
                  className="flex items-center justify-center py-6 text-xs text-zinc-400"
                >
                  {loadingMore && (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                      Loading more hero shots...
                    </span>
                  )}
                </div>
              )}
            </>
          )}
        </PageTransition>
      </main>

      <SelectionDock
        selectedCount={actions.selectedIds.size}
        allSelected={
          photos.length > 0 && actions.selectedIds.size === photos.length
        }
        downloadingZip={actions.downloadingZip}
        showAddToAlbum
        onToggleSelectAll={() => {
          if (photos.length > 0 && actions.selectedIds.size === photos.length) {
            actions.setSelectedIds(new Set());
          } else {
            actions.setSelectedIds(new Set(photos.map((p) => p.photo_id)));
          }
        }}
        onBulkFavorite={(next) => void actions.handleBulkFavorite(next)}
        onBulkDownloadZip={() => void actions.handleBulkDownloadZip()}
        onAddToAlbum={() => setAlbumModalOpen(true)}
        onOpenStudio={() => {
          const ids = Array.from(actions.selectedIds).slice(0, 40).join(",");
          router.push(`/studio?ids=${ids}`);
        }}
        onRequestDelete={() => actions.setDeleteModalOpen(true)}
        onClearSelection={() => actions.setSelectedIds(new Set())}
      />

      <PhotoLightbox
        matches={photos}
        activeIndex={lightboxIndex}
        onSelectIndex={setLightboxIndex}
        showSimilarity={sort === "score"}
        onDeletePhoto={(pid) => {
          setPhotos((prev) => prev.filter((p) => p.photo_id !== pid));
          setTotal((t) => Math.max(0, t - 1));
          if (actions.selectedIds.has(pid)) {
            const next = new Set(actions.selectedIds);
            next.delete(pid);
            actions.setSelectedIds(next);
          }
          invalidateBestShotsCache();
        }}
      />

      <ConfirmDeleteModal
        open={actions.deleteModalOpen}
        title={`Delete ${actions.selectedIds.size} photo${actions.selectedIds.size === 1 ? "" : "s"}?`}
        description="Are you sure you want to delete the selected photo(s)?"
        warning="Original files will be moved to Trash and removed from KwikPic."
        confirmLabel="Delete"
        isDeleting={actions.isDeleting}
        onCancel={() => actions.setDeleteModalOpen(false)}
        onConfirm={() => void actions.handleConfirmBulkDelete()}
      />

      <AddToAlbumModal
        open={albumModalOpen}
        photoIds={Array.from(actions.selectedIds)}
        onClose={() => setAlbumModalOpen(false)}
        onAdded={() => actions.setSelectedIds(new Set())}
      />
    </div>
  );
}
