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
  AlertTriangle,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  FileText,
  Loader2,
  MessageCircle,
  Monitor,
  RefreshCw,
  ScanText,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { AddToAlbumModal } from "@/components/AddToAlbumModal";
import { ConfirmDeleteModal } from "@/components/ConfirmDeleteModal";
import { PageTransition } from "@/components/PageTransition";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import { PhotoTimelineView } from "@/components/PhotoTimelineView";
import { SelectionDock } from "@/components/SelectionDock";
import { Sidebar } from "@/components/Sidebar";
import { usePhotoActions } from "@/hooks/usePhotoActions";
import {
  fetchStats,
  fetchUtilitiesPhotos,
  fetchUtilitiesStatus,
  fetchUtilitiesSummary,
  startUtilitiesScan,
} from "@/lib/api";
import { toast } from "@/lib/toast";
import {
  getCachedUtilitiesPhotos,
  getCachedUtilitiesSummary,
} from "@/lib/utilitiesService";
import type { UtilitiesClientProps } from "@/types/components";
import type {
  LibraryStats,
  SearchMatch,
  UtilitiesStatus,
  UtilitiesSummary,
  UtilityCategory,
} from "@/types/face-search";

const PAGE_SIZE = 100;

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function UtilitiesClient({
  initialStats = null,
  initialSummary = null,
  initialPhotosData = null,
}: UtilitiesClientProps): JSX.Element {
  const searchParams = useSearchParams();
  const catParam = searchParams.get("category");
  const qParam = searchParams.get("q") ?? "";
  const sortParam = searchParams.get("sort");
  const orderParam = searchParams.get("order");
  const blurParam = searchParams.get("blur");

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [summary, setSummary] = useState<UtilitiesSummary | null>(
    () => initialSummary ?? getCachedUtilitiesSummary()
  );
  const [category, setCategory] = useState<UtilityCategory>(
    catParam === "whatsapp" ||
      catParam === "screenshot" ||
      catParam === "document" ||
      catParam === "blurry"
      ? catParam
      : "all"
  );
  const [searchInput, setSearchInput] = useState(qParam);
  const [activeQuery, setActiveQuery] = useState(qParam.trim());
  const [sortBy, setSortBy] = useState<"date" | "size">(
    sortParam === "size" ? "size" : "date"
  );
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">(
    orderParam === "asc" ? "asc" : "desc"
  );
  const [blurThreshold, setBlurThreshold] = useState<number>(() => {
    const parsed = blurParam ? Number(blurParam) : NaN;
    return !Number.isNaN(parsed) && parsed >= 20 && parsed <= 200 ? parsed : 75;
  });
  const cachedPhotos =
    initialPhotosData ??
    getCachedUtilitiesPhotos({
      category,
      q: activeQuery,
      sort: sortBy,
      order: sortOrder,
      blurThreshold,
      limit: PAGE_SIZE,
      offset: 0,
    });
  const [photos, setPhotos] = useState<SearchMatch[]>(
    cachedPhotos?.photos ?? []
  );
  const [total, setTotal] = useState(cachedPhotos?.total ?? 0);
  const [hasMore, setHasMore] = useState(cachedPhotos?.has_more ?? false);
  const [loading, setLoading] = useState(!cachedPhotos);
  const [loadingMore, setLoadingMore] = useState(false);
  const [scanStatus, setScanStatus] = useState<UtilitiesStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [albumModalOpen, setAlbumModalOpen] = useState(false);

  const loadingMoreRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const orderedPhotoIds = useMemo(
    () => photos.map((p) => p.photo_id),
    [photos]
  );

  const {
    selectedIds,
    setSelectedIds,
    rangeAnchorId,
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
    orderedPhotoIds,
    onDeleted: async (deletedCount) => {
      setTotal((t) => Math.max(0, t - deletedCount));
      const [freshStats, freshSummary] = await Promise.all([
        fetchStats().catch(() => null),
        fetchUtilitiesSummary().catch(() => null),
      ]);
      if (freshStats) setStats(freshStats);
      if (freshSummary) setSummary(freshSummary);
    },
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setActiveQuery(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("category", category);
    url.searchParams.set("sort", sortBy);
    url.searchParams.set("order", sortOrder);
    url.searchParams.set("blur", String(blurThreshold));
    if (activeQuery) {
      url.searchParams.set("q", activeQuery);
    } else {
      url.searchParams.delete("q");
    }
    window.history.replaceState(null, "", url.toString());
  }, [category, sortBy, sortOrder, blurThreshold, activeQuery]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, sumRes, listRes, stRes] = await Promise.all([
        fetchStats().catch(() => null),
        fetchUtilitiesSummary(blurThreshold),
        fetchUtilitiesPhotos({
          category,
          q: activeQuery,
          sort: sortBy,
          order: sortOrder,
          blurThreshold,
          limit: PAGE_SIZE,
          offset: 0,
        }),
        fetchUtilitiesStatus().catch(() => null),
      ]);
      if (statsRes) setStats(statsRes);
      setSummary(sumRes);
      setPhotos(listRes.photos);
      setTotal(listRes.total);
      setHasMore(listRes.has_more);
      if (stRes) setScanStatus(stRes);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load Utilities"
      );
    } finally {
      setLoading(false);
    }
  }, [category, activeQuery, sortBy, sortOrder, blurThreshold]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadMore = useCallback(async () => {
    if (loading || loadingMoreRef.current || !hasMore) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const res = await fetchUtilitiesPhotos({
        category,
        q: activeQuery,
        sort: sortBy,
        order: sortOrder,
        blurThreshold,
        limit: PAGE_SIZE,
        offset: photos.length,
      });
      setPhotos((prev) => {
        const seen = new Set(prev.map((p) => p.photo_id));
        return [...prev, ...res.photos.filter((p) => !seen.has(p.photo_id))];
      });
      setHasMore(res.has_more);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [loading, hasMore, category, activeQuery, sortBy, sortOrder, blurThreshold, photos.length]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadMore();
        }
      },
      { rootMargin: "320px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  const isScanning = scanStatus?.status === "running";

  useEffect(() => {
    if (!isScanning) return;
    const timer = window.setInterval(() => {
      fetchUtilitiesStatus()
        .then((st) => {
          setScanStatus(st);
          if (st.status === "completed") {
            toast.success(
              `Utilities scan complete: ${st.whatsapp} WhatsApp, ${st.screenshots} screenshots, ${st.documents} documents, ${st.blurry} blurry`
            );
            void loadData();
          } else if (st.status === "error" && st.error) {
            toast.error(st.error);
          }
        })
        .catch(() => {});
    }, 1500);
    return () => window.clearInterval(timer);
  }, [isScanning, loadData]);

  const handleStartScan = async (force = false) => {
    try {
      const st = await startUtilitiesScan(force);
      setScanStatus(st);
      if (st.status === "completed") {
        toast.info("All photos are already scanned for Utilities & OCR.");
        void loadData();
      }
    } catch {
      // handled by toast
    }
  };

  const cards = [
    {
      key: "whatsapp" as const,
      label: "WhatsApp Images",
      count: summary?.whatsapp_count ?? 0,
      bytes: summary?.whatsapp_bytes ?? 0,
      icon: MessageCircle,
      accent: "text-green-400",
    },
    {
      key: "screenshot" as const,
      label: "Screenshots",
      count: summary?.screenshots_count ?? 0,
      bytes: summary?.screenshots_bytes ?? 0,
      icon: Monitor,
      accent: "text-sky-400",
    },
    {
      key: "document" as const,
      label: "Documents & Receipts",
      count: summary?.documents_count ?? 0,
      bytes: summary?.documents_bytes ?? 0,
      icon: FileText,
      accent: "text-emerald-400",
    },
    {
      key: "blurry" as const,
      label: "Blurry Photos",
      count: summary?.blurry_count ?? 0,
      bytes: summary?.blurry_bytes ?? 0,
      icon: AlertTriangle,
      accent: "text-amber-400",
    },
  ];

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
                  Utilities &amp; Local OCR
                </h1>
                <p className="text-xs text-zinc-400">
                  {summary
                    ? `${summary.ocr_indexed_count.toLocaleString()} photos with searchable text · ${summary.scanned_count.toLocaleString()} analyzed`
                    : "Screenshots, documents & receipts, blurry cleanup, and offline text search"}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => void handleStartScan(true)}
                  title="Re-scan all photos (including already analyzed items)"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isScanning ? "animate-spin text-emerald-400" : ""}`}
                  />
                  <span>Re-scan All</span>
                </button>
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => void handleStartScan(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  {isScanning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {isScanning
                      ? `Scanning ${scanStatus?.processed ?? 0}/${scanStatus?.total ?? 0}`
                      : "Scan Library"}
                  </span>
                </button>
              </div>
            </div>

            {isScanning && scanStatus && (
              <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-medium">
                    Running local blur analysis &amp; Apple Vision OCR...
                  </span>
                  <span className="font-mono">
                    {scanStatus.processed.toLocaleString()} /{" "}
                    {scanStatus.total.toLocaleString()}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-black/40">
                  <div
                    className="h-full rounded-full bg-emerald-400 transition-all duration-300"
                    style={{
                      width: `${
                        scanStatus.total > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (scanStatus.processed / scanStatus.total) * 100
                              )
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Category Cards */}
            <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {cards.map((card) => {
                const Icon = card.icon;
                const active = category === card.key;
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() =>
                      setCategory((prev) =>
                        prev === card.key ? "all" : card.key
                      )
                    }
                    className={`flex items-center justify-between rounded-2xl border p-4 text-left transition ${
                      active
                        ? "border-emerald-500/50 bg-emerald-500/10"
                        : "border-white/[0.08] bg-zinc-950/60 hover:border-white/[0.16]"
                    }`}
                  >
                    <div>
                      <p className="text-xs font-medium text-zinc-400">
                        {card.label}
                      </p>
                      <p className="mt-1 text-lg font-bold text-zinc-100">
                        {card.count.toLocaleString()}
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {formatBytes(card.bytes)}
                      </p>
                    </div>
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-900">
                      <Icon className={`h-5 w-5 ${card.accent}`} />
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Search + Sort Bar */}
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-[240px] flex-1 items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-2">
                <Search className="h-4 w-4 shrink-0 text-zinc-400" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search text inside receipts, documents, screenshots..."
                  className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => setSearchInput("")}
                    className="rounded p-0.5 text-zinc-400 hover:text-zinc-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-xl border border-white/[0.08] bg-zinc-950/80 p-0.5 text-xs">
                  {(
                    [
                      { value: 45, label: "Strict" },
                      { value: 75, label: "Balanced" },
                      { value: 115, label: "Sensitive" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setBlurThreshold(opt.value)}
                      title={`Blur score threshold < ${opt.value}`}
                      className={`rounded-lg px-2.5 py-1 font-medium transition ${
                        blurThreshold === opt.value
                          ? "bg-amber-500/20 text-amber-300"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center rounded-xl border border-white/[0.08] bg-zinc-950/80 p-0.5 text-xs">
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
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-zinc-800"
                >
                  {sortOrder === "desc" ? (
                    <ArrowDownWideNarrow className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowUpNarrowWide className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {sortBy === "size"
                      ? sortOrder === "desc"
                        ? "Largest ↓"
                        : "Smallest ↑"
                      : sortOrder === "desc"
                        ? "Newest ↓"
                        : "Oldest ↑"}
                  </span>
                </button>
              </div>
            </div>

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

            {loading ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                  <div
                    key={i}
                    className="aspect-square animate-pulse rounded-xl bg-zinc-950/60"
                  />
                ))}
              </div>
            ) : photos.length === 0 ? (
              <div className="flex min-h-[280px] flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-zinc-950/40 py-14 text-center">
                <ScanText className="mb-3 h-8 w-8 text-zinc-600" />
                <p className="text-sm font-medium text-zinc-300">
                  {activeQuery
                    ? `No photos matching "${activeQuery}"`
                    : "No utility items found yet"}
                </p>
                <p className="mt-1 max-w-sm text-xs text-zinc-500">
                  Click Scan Library to detect screenshots, receipts, documents, blurry shots, and extract searchable text locally.
                </p>
              </div>
            ) : (
              <>
                <p className="mb-3 text-xs text-zinc-400">
                  Showing {photos.length.toLocaleString()} of{" "}
                  {total.toLocaleString()} item{total === 1 ? "" : "s"}
                </p>
                <PhotoTimelineView
                  matches={photos}
                  groupByDate={sortBy === "date"}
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
                <div ref={sentinelRef} className="h-6" />
                {loadingMore && (
                  <div className="flex items-center justify-center gap-2 py-4 text-xs text-zinc-400">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading more...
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
        downloadingZip={downloadingZip}
        showAddToAlbum
        onToggleSelectAll={() =>
          handleToggleSelectGroup(photos.map((p) => p.photo_id))
        }
        onBulkFavorite={(nextFav) => void handleBulkFavorite(nextFav)}
        onBulkDownloadZip={() => void handleBulkDownloadZip()}
        onAddToAlbum={() => setAlbumModalOpen(true)}
        onRequestDelete={() => setDeleteModalOpen(true)}
        onClearSelection={() => setSelectedIds(new Set())}
      />

      <ConfirmDeleteModal
        open={deleteModalOpen}
        title="Are you sure you want to delete?"
        description={`Delete ${selectedCount} selected item(s) from KwikPic?`}
        warning="This will move the original file(s) to Trash."
        confirmLabel={`Delete ${selectedCount}`}
        isDeleting={isDeleting}
        onCancel={() => !isDeleting && setDeleteModalOpen(false)}
        onConfirm={() => void handleConfirmBulkDelete()}
      />

      <AddToAlbumModal
        open={albumModalOpen}
        photoIds={Array.from(selectedIds)}
        onClose={() => setAlbumModalOpen(false)}
        onAdded={(title, added) => {
          setNotice(
            `Added ${added} photo${added === 1 ? "" : "s"} to "${title}".`
          );
          setSelectedIds(new Set());
        }}
      />

      <PhotoLightbox
        matches={photos}
        activeIndex={lightboxIndex}
        onSelectIndex={setLightboxIndex}
        showSimilarity={false}
        onDeletePhoto={(pid) => {
          setPhotos((prev) => prev.filter((p) => p.photo_id !== pid));
          setTotal((t) => Math.max(0, t - 1));
          void fetchUtilitiesSummary().then(setSummary).catch(() => {});
        }}
      />
    </div>
  );
}
