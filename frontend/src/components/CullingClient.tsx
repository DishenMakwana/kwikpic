"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
} from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Award,
  Check,
  ChevronDown,
  Folder,
  Layers,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { ConfirmDeleteModal } from "@/components/ConfirmDeleteModal";
import { PageTransition } from "@/components/PageTransition";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import { SelectionDock } from "@/components/SelectionDock";
import { Sidebar } from "@/components/Sidebar";
import { useRangeSelect } from "@/hooks/useRangeSelect";
import {
  bulkDeletePhotos,
  fetchStats,
  rescanCullingGroups,
  thumbnailUrl,
} from "@/lib/api";
import {
  getCachedCullingGroups,
  getCullingGroups,
  invalidateCullingCache,
} from "@/lib/cullingService";
import { toast } from "@/lib/toast";
import type { CullingClientProps } from "@/types/components";
import type {
  CullingGroup,
  CullingPhotoItem,
  LibraryStats,
  SyncedFolder,
} from "@/types/face-search";

const PAGE_SIZE = 40;

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 MB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

function getFolderLabel(folder: SyncedFolder): string {
  const custom = folder.display_name?.trim();
  if (custom) return custom;
  const cleaned = folder.folder_path.replace(/[/\\]+$/, "");
  const parts = cleaned.split(/[/\\]/);
  return parts[parts.length - 1] || folder.folder_path;
}

export function CullingClient({
  initialStats = null,
  initialGroupsData = null,
}: CullingClientProps): JSX.Element {
  const searchParams = useSearchParams();
  const modeParam = searchParams.get("mode");
  const orderParam = searchParams.get("order");
  const sortParam = searchParams.get("sort");
  const folderParam = searchParams.get("folder");
  const matchParam = searchParams.get("match");

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [mode, setMode] = useState<"all" | "bursts" | "duplicates">(
    modeParam === "bursts" || modeParam === "duplicates" ? modeParam : "all"
  );
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">(
    orderParam === "asc" ? "asc" : "desc"
  );
  const [sortBy, setSortBy] = useState<"date" | "size">(
    sortParam === "size" ? "size" : "date"
  );
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(
    folderParam && /^\d+$/.test(folderParam) ? Number(folderParam) : null
  );
  const [minSimilarity, setMinSimilarity] = useState<number>(() => {
    const parsed = matchParam ? Number(matchParam) : NaN;
    if (!Number.isNaN(parsed) && parsed >= 0.86 && parsed <= 0.98) {
      return Number(parsed.toFixed(2));
    }
    return 0.9;
  });
  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [folderQuery, setFolderQuery] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("mode", mode);
    url.searchParams.set("order", sortOrder);
    url.searchParams.set("sort", sortBy);
    url.searchParams.set("match", minSimilarity.toFixed(2));
    if (selectedFolderId !== null) {
      url.searchParams.set("folder", String(selectedFolderId));
    } else {
      url.searchParams.delete("folder");
    }
    window.history.replaceState(null, "", url.toString());
  }, [mode, sortOrder, sortBy, minSimilarity, selectedFolderId]);

  const cachedInitial =
    initialGroupsData ??
    getCachedCullingGroups({
      folderId: selectedFolderId,
      mode,
      minSimilarity,
      order: sortOrder,
      sort: sortBy,
      limit: PAGE_SIZE,
      offset: 0,
    });

  const [groups, setGroups] = useState<CullingGroup[]>(
    cachedInitial?.groups ?? []
  );
  const [totalGroups, setTotalGroups] = useState(
    cachedInitial?.total_groups ?? 0
  );
  const [totalRedundant, setTotalRedundant] = useState(
    cachedInitial?.total_redundant_photos ?? 0
  );
  const [reclaimableBytes, setReclaimableBytes] = useState(
    cachedInitial?.reclaimable_bytes ?? 0
  );
  const [hasMore, setHasMore] = useState(cachedInitial?.has_more ?? false);
  const [loading, setLoading] = useState(!cachedInitial);
  const [rescanning, setRescanning] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const [lightboxPhotos, setLightboxPhotos] = useState<CullingPhotoItem[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const folderMenuRef = useRef<HTMLDivElement>(null);
  const loadingMoreRef = useRef(false);

  const loadInitial = useCallback(async () => {
    const query = {
      folderId: selectedFolderId,
      mode,
      minSimilarity,
      order: sortOrder,
      sort: sortBy,
      limit: PAGE_SIZE,
      offset: 0,
    };
    const cached = getCachedCullingGroups(query);
    if (cached) {
      setGroups(cached.groups);
      setTotalGroups(cached.total_groups);
      setTotalRedundant(cached.total_redundant_photos);
      setReclaimableBytes(cached.reclaimable_bytes);
      setHasMore(cached.has_more);
      setLoading(false);
    } else if (!initialGroupsData) {
      setLoading(true);
    }
    setError(null);
    setSelectedIds(new Set());
    try {
      const [statsRes, cullRes] = await Promise.all([
        fetchStats().catch(() => null),
        getCullingGroups(query),
      ]);
      if (statsRes) setStats(statsRes);
      setGroups(cullRes.groups);
      setTotalGroups(cullRes.total_groups);
      setTotalRedundant(cullRes.total_redundant_photos);
      setReclaimableBytes(cullRes.reclaimable_bytes);
      setHasMore(cullRes.has_more);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to analyze burst & duplicate groups"
      );
    } finally {
      setLoading(false);
    }
  }, [
    selectedFolderId,
    mode,
    minSimilarity,
    sortOrder,
    sortBy,
    initialGroupsData,
    setStats,
  ]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const handleRescanAll = useCallback(async () => {
    setRescanning(true);
    setError(null);
    if (selectedFolderId !== null) {
      setSelectedFolderId(null);
    }
    try {
      const [statsRes, res] = await Promise.all([
        fetchStats().catch(() => null),
        rescanCullingGroups({
          folderId: null,
          mode,
          minSimilarity,
          order: sortOrder,
          sort: sortBy,
          limit: PAGE_SIZE,
        }),
      ]);
      if (statsRes) setStats(statsRes);
      invalidateCullingCache();
      setGroups(res.groups);
      setTotalGroups(res.total_groups);
      setTotalRedundant(res.total_redundant_photos);
      setReclaimableBytes(res.reclaimable_bytes);
      setHasMore(res.has_more);
      setSelectedIds(new Set());
      toast.success(
        `Scan complete: ${res.total_groups.toLocaleString()} groups · ${res.total_redundant_photos.toLocaleString()} redundant · ${formatBytes(res.reclaimable_bytes)} reclaimable`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to re-scan all photos";
      setError(msg);
      toast.error(msg);
    } finally {
      setRescanning(false);
    }
  }, [selectedFolderId, mode, minSimilarity, sortOrder, sortBy, setStats]);

  const loadMore = useCallback(async () => {
    if (loading || loadingMoreRef.current || !hasMore) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const res = await getCullingGroups({
        folderId: selectedFolderId,
        mode,
        minSimilarity,
        order: sortOrder,
        sort: sortBy,
        limit: PAGE_SIZE,
        offset: groups.length,
      });
      setGroups((prev) => {
        const seen = new Set(prev.map((g) => g.group_id));
        const next = res.groups.filter((g) => !seen.has(g.group_id));
        return [...prev, ...next];
      });
      setHasMore(res.has_more);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load more groups");
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [loading, hasMore, selectedFolderId, mode, minSimilarity, sortOrder, sortBy, groups.length]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadMore();
      },
      { rootMargin: "400px" }
    );
    obs.observe(sentinel);
    return () => obs.disconnect();
  }, [hasMore, loadMore]);

  useEffect(() => {
    if (!folderMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        folderMenuRef.current &&
        !folderMenuRef.current.contains(e.target as Node)
      ) {
        setFolderMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [folderMenuOpen]);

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

  const orderedPhotoIds = useMemo(() => {
    const ids: number[] = [];
    for (const grp of groups) {
      for (const p of grp.photos) ids.push(p.photo_id);
    }
    return ids;
  }, [groups]);

  const { rangeAnchorId, clearAnchor, handleToggleSelect: togglePhotoId } =
    useRangeSelect({
      orderedPhotoIds,
      setSelectedIds,
    });

  const [shiftHeld, setShiftHeld] = useState(false);
  const [hoveredPhotoId, setHoveredPhotoId] = useState<number | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Shift") setShiftHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Shift") {
        setShiftHeld(false);
        setHoveredPhotoId(null);
      }
    };
    const onBlur = () => {
      setShiftHeld(false);
      setHoveredPhotoId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const previewRangeSet = useMemo(() => {
    if (!shiftHeld || rangeAnchorId === null || hoveredPhotoId === null) {
      return null;
    }
    const aIdx = orderedPhotoIds.indexOf(rangeAnchorId);
    const hIdx = orderedPhotoIds.indexOf(hoveredPhotoId);
    if (aIdx === -1 || hIdx === -1) return null;
    const start = Math.min(aIdx, hIdx);
    const end = Math.max(aIdx, hIdx);
    const set = new Set<number>();
    for (let i = start; i <= end; i += 1) {
      set.add(orderedPhotoIds[i]);
    }
    return set;
  }, [shiftHeld, rangeAnchorId, hoveredPhotoId, orderedPhotoIds]);

  const nonBestIds = useMemo(() => {
    const ids: number[] = [];
    for (const grp of groups) {
      for (const p of grp.photos) {
        if (p.recommended_delete) ids.push(p.photo_id);
      }
    }
    return ids;
  }, [groups]);

  const allNonBestSelected =
    nonBestIds.length > 0 && nonBestIds.every((id) => selectedIds.has(id));

  const handleToggleSelectAllNonBest = useCallback(() => {
    if (allNonBestSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(nonBestIds));
    }
  }, [allNonBestSelected, nonBestIds]);

  const handleKeepBestForGroup = useCallback((group: CullingGroup) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const p of group.photos) {
        if (p.recommended_delete) {
          next.add(p.photo_id);
        } else {
          next.delete(p.photo_id);
        }
      }
      return next;
    });
  }, []);

  const selectedBytes = useMemo(() => {
    let bytes = 0;
    for (const g of groups) {
      for (const p of g.photos) {
        if (selectedIds.has(p.photo_id)) {
          bytes += p.file_size;
        }
      }
    }
    return bytes;
  }, [groups, selectedIds]);

  const handleConfirmDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || isDeleting) return;
    setIsDeleting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await bulkDeletePhotos(ids);
      setDeleteModalOpen(false);
      setSelectedIds(new Set());
      const skipped = res.skipped_offline_count ?? 0;
      setNotice(
        skipped > 0
          ? `Deleted ${res.deleted_count} photos (${skipped} offline external photos skipped).`
          : `Deleted ${res.deleted_count} redundant photos.`
      );
      await loadInitial();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete photos");
    } finally {
      setIsDeleting(false);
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
            <div className="mb-5 space-y-3.5 border-b border-white/[0.06] pb-4">
              {/* Row 1: Title + Summary Pills + Primary Action */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-base font-semibold text-zinc-100">
                    Duplicate Cleaner
                  </h1>
                  <p className="text-xs text-zinc-400">
                    {loading
                      ? "Analyzing burst shots & near-duplicates..."
                      : "Burst shots & near-duplicates ranked by face sharpness, pose, and resolution"}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!loading && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="inline-flex items-center rounded-full border border-white/[0.08] bg-zinc-950/80 px-2.5 py-1 font-medium text-zinc-300">
                        {totalGroups.toLocaleString()}{" "}
                        {totalGroups === 1 ? "group" : "groups"}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-white/[0.08] bg-zinc-950/80 px-2.5 py-1 font-medium text-zinc-300">
                        {totalRedundant.toLocaleString()} redundant
                      </span>
                      <span className="inline-flex items-center rounded-full border border-emerald-800/70 bg-emerald-950/60 px-2.5 py-1 font-semibold text-emerald-300">
                        {formatBytes(reclaimableBytes)} reclaimable
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={loading || rescanning}
                    onClick={() => void handleRescanAll()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${rescanning ? "animate-spin text-emerald-400" : ""}`}
                    />
                    <span>{rescanning ? "Scanning..." : "Re-scan All"}</span>
                  </button>

                  {nonBestIds.length > 0 && (
                    <button
                      type="button"
                      onClick={handleToggleSelectAllNonBest}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        allNonBestSelected
                          ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                          : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        {allNonBestSelected
                          ? "Deselect Non-Best"
                          : "Select Non-Best"}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Row 2: Filters (Left) & Match Sensitivity + Sort (Right) */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-white/[0.06] bg-zinc-950/50 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center rounded-xl border border-white/[0.08] bg-zinc-900/90 p-0.5 text-xs">
                    {(
                      [
                        { key: "all", label: "All" },
                        { key: "bursts", label: "Burst Shots" },
                        { key: "duplicates", label: "Near Duplicates" },
                      ] as const
                    ).map(({ key, label }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setMode(key)}
                        className={`rounded-lg px-2.5 py-1 font-medium transition ${
                          mode === key
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {syncedFolders.length > 1 && (
                    <div ref={folderMenuRef} className="relative">
                      <button
                        type="button"
                        onClick={() => {
                          setFolderMenuOpen((o) => !o);
                          setFolderQuery("");
                        }}
                        className="inline-flex max-w-[210px] items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-900/90 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/[0.16] hover:bg-zinc-800"
                      >
                        <Folder className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        <span className="truncate">
                          {selectedFolder ? getFolderLabel(selectedFolder) : "All Folders"}
                        </span>
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      </button>

                      {folderMenuOpen && (
                        <div className="absolute left-0 z-30 mt-2 w-72 overflow-hidden rounded-2xl border border-white/[0.1] bg-[#141416]/95 p-1.5 shadow-2xl backdrop-blur-xl">
                          {syncedFolders.length > 6 && (
                            <div className="mb-1.5 flex items-center gap-2 rounded-xl border border-white/[0.07] bg-zinc-950/80 px-2.5 py-1.5">
                              <Search className="h-3.5 w-3.5 text-zinc-500" />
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
                          <div className="max-h-72 space-y-0.5 overflow-y-auto">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedFolderId(null);
                                setFolderMenuOpen(false);
                              }}
                              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs ${
                                selectedFolderId === null
                                  ? "bg-emerald-500/15 font-medium text-emerald-300"
                                  : "text-zinc-200 hover:bg-white/[0.05]"
                              }`}
                            >
                              <span>All Folders</span>
                              <Check
                                className={`h-3.5 w-3.5 ${
                                  selectedFolderId === null ? "opacity-100" : "opacity-0"
                                }`}
                              />
                            </button>
                            {filteredFolders.map((f) => (
                              <button
                                key={f.id}
                                type="button"
                                onClick={() => {
                                  setSelectedFolderId(f.id);
                                  setFolderMenuOpen(false);
                                }}
                                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs ${
                                  selectedFolderId === f.id
                                    ? "bg-emerald-500/15 font-medium text-emerald-300"
                                    : "text-zinc-200 hover:bg-white/[0.05]"
                                }`}
                              >
                                <span className="truncate">{getFolderLabel(f)}</span>
                                <span className="font-mono text-[10px] text-zinc-400">
                                  {f.photo_count.toLocaleString()}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex h-9 items-center gap-2.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-xs font-medium text-zinc-400">
                      Match
                    </span>
                    <input
                      type="range"
                      min={0.86}
                      max={0.98}
                      step={0.02}
                      value={minSimilarity}
                      onChange={(e) => setMinSimilarity(parseFloat(e.target.value))}
                      style={{
                        background: `linear-gradient(to right, #10b981 0%, #34d399 ${((minSimilarity - 0.86) / 0.12) * 100}%, rgba(255,255,255,0.12) ${((minSimilarity - 0.86) / 0.12) * 100}%, rgba(255,255,255,0.12) 100%)`,
                      }}
                      className="threshold-slider w-24"
                    />
                    <div className="inline-flex items-center rounded-lg border border-emerald-500/25 bg-zinc-950/80 p-0.5">
                      <button
                        type="button"
                        disabled={minSimilarity <= 0.86}
                        onClick={() =>
                          setMinSimilarity((prev) =>
                            Math.max(0.86, Number((prev - 0.02).toFixed(2)))
                          )
                        }
                        aria-label="Decrease match threshold"
                        className="rounded-md p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="min-w-[40px] text-center font-mono text-[11px] font-semibold text-emerald-300">
                        {Math.round(minSimilarity * 100)}%
                      </span>
                      <button
                        type="button"
                        disabled={minSimilarity >= 0.98}
                        onClick={() =>
                          setMinSimilarity((prev) =>
                            Math.min(0.98, Number((prev + 0.02).toFixed(2)))
                          )
                        }
                        aria-label="Increase match threshold"
                        className="rounded-md p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  <div className="inline-flex items-center rounded-xl border border-white/[0.08] bg-zinc-900/90 p-0.5 text-xs">
                    {(["date", "size"] as const).map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSortBy(key)}
                        className={`rounded-lg px-2.5 py-1 font-medium transition ${
                          sortBy === key
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {key === "date" ? "Date" : "Size"}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))
                    }
                    aria-label={
                      sortBy === "size"
                        ? sortOrder === "desc"
                          ? "Sorted largest first. Click to sort smallest first."
                          : "Sorted smallest first. Click to sort largest first."
                        : sortOrder === "desc"
                          ? "Sorted newest first. Click to sort oldest first."
                          : "Sorted oldest first. Click to sort newest first."
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-900/90 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:border-white/[0.16] hover:bg-zinc-800"
                  >
                    {sortOrder === "desc" ? (
                      <>
                        <ArrowDownWideNarrow className="h-3.5 w-3.5" />
                        <span>{sortBy === "size" ? "Largest ↓" : "Newest ↓"}</span>
                      </>
                    ) : (
                      <>
                        <ArrowUpNarrowWide className="h-3.5 w-3.5" />
                        <span>{sortBy === "size" ? "Smallest ↑" : "Oldest ↑"}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {rescanning && (
              <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-400" />
                <span>
                  Re-running burst &amp; cross-folder duplicate matching across all photos...
                </span>
              </div>
            )}

            {error && (
              <p className="mb-4 rounded-xl border border-red-900/60 bg-red-950/40 px-4 py-3 text-xs text-red-300">
                {error}
              </p>
            )}
            {notice && (
              <div className="mb-4 flex items-center justify-between rounded-xl border border-emerald-800/60 bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-200">
                <span>{notice}</span>
                <button type="button" onClick={() => setNotice(null)}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {loading || rescanning ? (
              <div className="grid grid-cols-1 gap-4">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-56 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-950/60"
                  />
                ))}
              </div>
            ) : groups.length === 0 ? (
              <div className="flex min-h-[300px] flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-zinc-950/40 py-14 text-center">
                <Layers className="mb-3 h-8 w-8 text-zinc-600" />
                <p className="text-sm font-medium text-zinc-300">
                  No burst shots or near-duplicates found
                </p>
                <p className="mt-1 max-w-sm text-xs text-zinc-500">
                  Try lowering the Match % slider or switching to All Folders.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {groups.map((group) => {
                  const isCrossFolder =
                    new Set(group.photos.map((p) => p.folder_id ?? 0)).size > 1;
                  return (
                  <div
                    key={group.group_id}
                    className="rounded-2xl border border-white/[0.08] bg-zinc-950/60 p-4"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-medium ${
                            group.kind === "duplicate"
                              ? "border border-amber-500/30 bg-amber-500/10 text-amber-300"
                              : "border border-sky-500/30 bg-sky-500/10 text-sky-300"
                          }`}
                        >
                          {group.kind === "duplicate"
                            ? "Near Duplicate"
                            : "Burst Shot"}
                        </span>
                        {isCrossFolder && (
                          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-medium text-emerald-300">
                            Cross-folder
                          </span>
                        )}
                        <span className="text-zinc-400">
                          {group.photos.length} photos ·{" "}
                          {formatBytes(group.reclaimable_bytes)} reclaimable
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleKeepBestForGroup(group)}
                        className="rounded-lg border border-white/[0.08] bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
                      >
                        Mark Non-Best for Delete
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                      {group.photos.map((photo, idx) => {
                        const checked = selectedIds.has(photo.photo_id);
                        const isInPreview = Boolean(
                          !checked &&
                            previewRangeSet &&
                            previewRangeSet.has(photo.photo_id)
                        );
                        return (
                          <div
                            key={photo.photo_id}
                            onMouseEnter={() => setHoveredPhotoId(photo.photo_id)}
                            onMouseLeave={() =>
                              setHoveredPhotoId((prev) =>
                                prev === photo.photo_id ? null : prev
                              )
                            }
                            className={`group relative select-none overflow-hidden rounded-xl border transition ${
                              checked
                                ? "border-rose-500/70 ring-2 ring-rose-500/30"
                                : isInPreview
                                  ? "border-[#A8C7FA]/70 ring-2 ring-[#A8C7FA]/30"
                                  : photo.is_best
                                    ? "border-emerald-500/50"
                                    : "border-white/[0.08]"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                const hasRangeMod =
                                  e.shiftKey || e.metaKey || e.ctrlKey;
                                if (selectedIds.size > 0 || hasRangeMod) {
                                  e.preventDefault();
                                  togglePhotoId(photo.photo_id, {
                                    shiftKey: e.shiftKey,
                                    metaKey: e.metaKey,
                                    ctrlKey: e.ctrlKey,
                                  });
                                } else {
                                  setLightboxPhotos(group.photos);
                                  setLightboxIndex(idx);
                                }
                              }}
                              className="block aspect-square w-full overflow-hidden bg-zinc-900"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={thumbnailUrl(photo.photo_id)}
                                alt={photo.filename}
                                loading="lazy"
                                className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                              />
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                togglePhotoId(photo.photo_id, {
                                  shiftKey: e.shiftKey,
                                  metaKey: e.metaKey,
                                  ctrlKey: e.ctrlKey,
                                });
                              }}
                              aria-label={`Select ${photo.filename} for deletion`}
                              className={`absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-md border text-xs transition ${
                                checked
                                  ? "border-rose-400 bg-rose-500 text-white"
                                  : "border-white/30 bg-black/60 text-transparent hover:border-white"
                              }`}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>

                            {photo.is_best && (
                              <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-semibold text-zinc-950 shadow">
                                <Award className="h-3 w-3" />
                                Best Shot
                              </span>
                            )}

                            <div className="flex items-center justify-between gap-1 bg-zinc-950/90 px-2.5 py-1.5 text-[10px] text-zinc-400">
                              <span className="truncate font-medium text-zinc-200">
                                {photo.filename}
                              </span>
                              <span className="shrink-0 font-mono">
                                {Math.round(photo.quality_score)} pts
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  );
                })}
              </div>
            )}

            <div ref={sentinelRef} className="h-6" />
            {loadingMore && (
              <div className="flex items-center justify-center gap-2 py-4 text-xs text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading more groups...
              </div>
            )}
          </section>
        </PageTransition>
      </main>

      <PhotoLightbox
        matches={lightboxPhotos}
        activeIndex={lightboxIndex}
        onSelectIndex={setLightboxIndex}
        showSimilarity={false}
      />

      <SelectionDock
        selectedCount={selectedIds.size}
        allSelected={allNonBestSelected}
        selectAllLabel="Select All Non-Best"
        deselectAllLabel="Deselect Non-Best"
        showFavorite={false}
        showDownloadZip={false}
        onToggleSelectAll={handleToggleSelectAllNonBest}
        onRequestDelete={() => setDeleteModalOpen(true)}
        onClearSelection={() => {
          setSelectedIds(new Set());
          clearAnchor();
        }}
      />

      <ConfirmDeleteModal
        open={deleteModalOpen}
        title={`Delete ${selectedIds.size} ${selectedIds.size === 1 ? "photo" : "photos"}?`}
        description="Moves the selected redundant photos to Trash (Bin) and removes them from the KwikPic index."
        warning={`Estimated space reclaimed: ${formatBytes(selectedBytes)}. Offline external drive photos are skipped safely.`}
        confirmLabel={`Delete ${selectedIds.size} ${selectedIds.size === 1 ? "Photo" : "Photos"}`}
        isDeleting={isDeleting}
        onCancel={() => !isDeleting && setDeleteModalOpen(false)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
