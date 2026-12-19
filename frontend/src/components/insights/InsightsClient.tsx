"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BarChart3,
  Calendar,
  CalendarRange,
  Camera,
  Check,
  ChevronDown,
  Folder,
  HardDrive,
  Images,
  MapPin,
  RefreshCw,
  Search,
  Star,
} from "lucide-react";
import { PageTransition } from "@/components/PageTransition";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import { Sidebar } from "@/components/Sidebar";
import { ExposureHistogramsCard } from "@/components/insights/ExposureHistogramsCard";
import { GearLeaderboardCard } from "@/components/insights/GearLeaderboardCard";
import { LargestPhotosCard } from "@/components/insights/LargestPhotosCard";
import { ShootingHeatmapCard } from "@/components/insights/ShootingHeatmapCard";
import { StorageChartsCard } from "@/components/insights/StorageChartsCard";
import {
  formatBytes,
  formatMonthLabel,
  formatNumber,
  formatShortDate,
} from "@/components/insights/formatters";
import {
  fetchLibraryInsights,
  getCachedLibraryInsights,
} from "@/lib/insightsService";
import { fetchStats } from "@/lib/api";
import { toast } from "@/lib/toast";
import type { LibraryStats, SearchMatch } from "@/types/face-search";
import type {
  InsightsClientProps,
  LibraryInsightsResponse,
} from "@/types/insights";

export function InsightsClient({
  initialStats,
  initialInsights,
  initialFolderId,
  initialYear,
}: InsightsClientProps): JSX.Element {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [collapsed, setCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [insights, setInsights] = useState<LibraryInsightsResponse | null>(
    () =>
      initialInsights ??
      getCachedLibraryInsights(initialFolderId, initialYear)
  );
  const [folderId, setFolderId] = useState<number | null>(initialFolderId);
  const [year, setYear] = useState<number | null>(initialYear);
  const [loading, setLoading] = useState(
    () =>
      !initialInsights &&
      !getCachedLibraryInsights(initialFolderId, initialYear)
  );
  const [refreshing, setRefreshing] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [folderQuery, setFolderQuery] = useState("");
  const [yearMenuOpen, setYearMenuOpen] = useState(false);
  const folderMenuRef = useRef<HTMLDivElement | null>(null);
  const yearMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (folderMenuRef.current && !folderMenuRef.current.contains(target)) {
        setFolderMenuOpen(false);
      }
      if (yearMenuRef.current && !yearMenuRef.current.contains(target)) {
        setYearMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFolderMenuOpen(false);
        setYearMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const loadInsights = useCallback(
    async (
      nextFolderId: number | null,
      nextYear: number | null,
      fresh = false
    ) => {
      if (fresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const [insRes, statsRes] = await Promise.all([
          fetchLibraryInsights({
            folderId: nextFolderId,
            year: nextYear,
            fresh,
          }),
          stats ? Promise.resolve(stats) : fetchStats().catch(() => null),
        ]);
        setInsights(insRes);
        if (statsRes) setStats(statsRes);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to load insights.";
        toast.error(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [stats]
  );

  useEffect(() => {
    if (!initialInsights) {
      void loadInsights(initialFolderId, initialYear);
    }
  }, [initialFolderId, initialInsights, initialYear, loadInsights]);

  const updateFilters = useCallback(
    (nextFolderId: number | null, nextYear: number | null) => {
      setFolderId(nextFolderId);
      setYear(nextYear);
      const next = new URLSearchParams(searchParams.toString());
      if (nextFolderId !== null) {
        next.set("folder_id", String(nextFolderId));
      } else {
        next.delete("folder_id");
      }
      if (nextYear !== null) {
        next.set("year", String(nextYear));
      } else {
        next.delete("year");
      }
      const q = next.toString();
      router.replace(q ? `/insights?${q}` : "/insights", { scroll: false });
      void loadInsights(nextFolderId, nextYear);
    },
    [loadInsights, router, searchParams]
  );

  const largestMatches: SearchMatch[] = useMemo(() => {
    if (!insights) return [];
    return insights.largest_photos.map((p) => ({
      face_id: p.id,
      photo_id: p.id,
      filename: p.filename,
      path: p.path,
      width: p.width,
      height: p.height,
      similarity: 1,
      bbox: [0, 0, 0, 0],
      det_score: 1,
      taken_at: p.taken_at,
      file_size: p.file_size,
      camera_make: null,
      camera_model: p.camera_model,
      format: p.format,
    }));
  }, [insights]);

  const ov = insights?.overview;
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
  const geotaggedPct =
    ov && ov.total_photos > 0
      ? Math.round((ov.geotagged_count / ov.total_photos) * 100)
      : 0;
  const exifPct =
    ov && ov.total_photos > 0
      ? Math.round((ov.exif_photos_count / ov.total_photos) * 100)
      : 0;

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100 lg:flex-row">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((prev) => !prev)}
        stats={stats}
      />

      <main className="min-w-0 flex-1 p-4 sm:p-6">
        <PageTransition className="mx-auto flex w-full max-w-7xl flex-col gap-5">
          {/* Header & Scope Filters */}
          <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#111214] p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                <BarChart3 className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-zinc-100">
                  Library Insights
                </h1>
                <p className="text-xs text-zinc-400">
                  {ov
                    ? `Analytics across ${formatNumber(ov.total_photos)} visible photos · ${formatBytes(ov.total_bytes)}`
                    : "Loading storage, camera gear, EXIF, and shooting rhythm analytics..."}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div ref={folderMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setFolderMenuOpen((o) => !o);
                    setFolderQuery("");
                    setYearMenuOpen(false);
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={folderMenuOpen}
                  aria-label="Filter by folder"
                  className="inline-flex h-9 max-w-[220px] items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/[0.16] hover:bg-zinc-800"
                >
                  <Folder className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="truncate">
                    {selectedFolder ? getFolderLabel(selectedFolder) : "All Folders"}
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
                        aria-selected={folderId === null}
                        onClick={() => {
                          setFolderMenuOpen(false);
                          updateFilters(null, year);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                          folderId === null
                            ? "bg-emerald-500/15 font-medium text-emerald-300"
                            : "text-zinc-200 hover:bg-white/[0.05]"
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <Check
                            className={`h-3.5 w-3.5 shrink-0 ${
                              folderId === null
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

                      {filteredFolders.map((f) => {
                        const active = folderId === f.id;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            role="option"
                            aria-selected={active}
                            onClick={() => {
                              setFolderMenuOpen(false);
                              updateFilters(f.id, year);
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
                              <span className="truncate">{getFolderLabel(f)}</span>
                            </span>
                            <span className="shrink-0 rounded-md bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                              {f.photo_count.toLocaleString()}
                            </span>
                          </button>
                        );
                      })}

                      {filteredFolders.length === 0 && (
                        <div className="px-2.5 py-4 text-center text-xs text-zinc-500">
                          No folders match &ldquo;{folderQuery}&rdquo;
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div ref={yearMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setYearMenuOpen((o) => !o);
                    setFolderMenuOpen(false);
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={yearMenuOpen}
                  aria-label="Filter heatmap year"
                  className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/[0.16] hover:bg-zinc-800"
                >
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span>{year ?? "Last 12 Months"}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform ${
                      yearMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {yearMenuOpen && (
                  <div
                    role="listbox"
                    aria-label="Filter by year"
                    className="absolute right-0 z-30 mt-2 w-48 overflow-hidden rounded-2xl border border-white/[0.1] bg-[#141416]/95 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl"
                  >
                    <div className="max-h-72 space-y-0.5 overflow-y-auto pr-0.5">
                      <button
                        type="button"
                        role="option"
                        aria-selected={year === null}
                        onClick={() => {
                          setYearMenuOpen(false);
                          updateFilters(folderId, null);
                        }}
                        className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                          year === null
                            ? "bg-emerald-500/15 font-medium text-emerald-300"
                            : "text-zinc-200 hover:bg-white/[0.05]"
                        }`}
                      >
                        <Check
                          className={`h-3.5 w-3.5 shrink-0 ${
                            year === null
                              ? "text-emerald-400 opacity-100"
                              : "opacity-0"
                          }`}
                        />
                        <span>Last 12 Months</span>
                      </button>
                      {(insights?.available_years ?? []).map((yr) => {
                        const active = year === yr;
                        return (
                          <button
                            key={yr}
                            type="button"
                            role="option"
                            aria-selected={active}
                            onClick={() => {
                              setYearMenuOpen(false);
                              updateFilters(folderId, yr);
                            }}
                            className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                              active
                                ? "bg-emerald-500/15 font-medium text-emerald-300"
                                : "text-zinc-200 hover:bg-white/[0.05]"
                            }`}
                          >
                            <Check
                              className={`h-3.5 w-3.5 shrink-0 ${
                                active
                                  ? "text-emerald-400 opacity-100"
                                  : "opacity-0"
                              }`}
                            />
                            <span>{yr}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => void loadInsights(folderId, year, true)}
                disabled={refreshing}
                title="Refresh analytics"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/[0.16] hover:bg-zinc-800 hover:text-emerald-300 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                />
                Refresh
              </button>
            </div>
          </header>

          {loading && !insights ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-60 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-900/50"
                />
              ))}
            </div>
          ) : insights && ov ? (
            <>
              {/* KPI Summary Strip */}
              <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-white/[0.08] bg-[#111214] p-4">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Total Storage</span>
                    <HardDrive className="h-4 w-4 text-emerald-400" />
                  </div>
                  <div className="mt-2 text-2xl font-bold text-zinc-100">
                    {formatBytes(ov.total_bytes)}
                  </div>
                  <div className="mt-1 text-xs text-zinc-500">
                    Avg {formatBytes(ov.avg_bytes)} / photo · {exifPct}% with EXIF
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.08] bg-[#111214] p-4">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Visible Photos</span>
                    <Images className="h-4 w-4 text-sky-400" />
                  </div>
                  <div className="mt-2 text-2xl font-bold text-zinc-100">
                    {formatNumber(ov.total_photos)}
                  </div>
                  <div className="mt-1 flex items-center gap-3 text-xs text-zinc-500">
                    <span className="inline-flex items-center gap-1">
                      <Star className="h-3 w-3 text-amber-400" />
                      {formatNumber(ov.favorites_count)} favs
                    </span>
                    <Link
                      href="/places"
                      className="inline-flex items-center gap-1 hover:text-emerald-300"
                    >
                      <MapPin className="h-3 w-3 text-emerald-400" />
                      {geotaggedPct}% geotagged
                    </Link>
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.08] bg-[#111214] p-4">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Unique Gear</span>
                    <Camera className="h-4 w-4 text-violet-400" />
                  </div>
                  <div className="mt-2 text-2xl font-bold text-zinc-100">
                    {formatNumber(ov.unique_cameras)}{" "}
                    <span className="text-sm font-normal text-zinc-400">
                      cameras
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-zinc-500">
                    {formatNumber(ov.unique_lenses)} distinct lenses detected
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.08] bg-[#111214] p-4">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Date Span</span>
                    <CalendarRange className="h-4 w-4 text-amber-400" />
                  </div>
                  <div className="mt-2 text-sm font-semibold text-zinc-100">
                    {formatShortDate(ov.earliest_date)} →{" "}
                    {formatShortDate(ov.latest_date)}
                  </div>
                  <div className="mt-2 text-xs text-zinc-500">
                    {ov.peak_month
                      ? `Peak: ${formatMonthLabel(ov.peak_month.month)} (${formatNumber(ov.peak_month.count)})`
                      : "No peak month recorded"}
                  </div>
                </div>
              </section>

              {/* Storage + Gear */}
              <section className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-2">
                <StorageChartsCard
                  storageSplit={insights.storage_split}
                  folders={insights.folders}
                  formats={insights.formats}
                  utilities={insights.utilities}
                  totalBytes={ov.total_bytes}
                />
                <GearLeaderboardCard
                  cameras={insights.cameras}
                  lenses={insights.lenses}
                  uniqueCameras={ov.unique_cameras}
                  uniqueLenses={ov.unique_lenses}
                  exifPhotosCount={ov.exif_photos_count}
                  totalPhotos={ov.total_photos}
                />
              </section>

              {/* Exposure Histograms */}
              <ExposureHistogramsCard distributions={insights.distributions} />

              {/* Shooting Heatmap */}
              <ShootingHeatmapCard
                selectedYear={year}
                availableYears={insights.available_years}
                onSelectYear={(nextYear) => updateFilters(folderId, nextYear)}
                dailyHeatmap={insights.daily_heatmap}
                monthlyTrend={insights.monthly_trend}
                hourlyActivity={insights.hourly_activity}
              />

              {/* Largest Photos */}
              <LargestPhotosCard
                photos={insights.largest_photos}
                onSelectPhoto={(idx) => setLightboxIndex(idx)}
              />
            </>
          ) : null}
        </PageTransition>
      </main>

      <PhotoLightbox
        matches={largestMatches}
        activeIndex={lightboxIndex}
        onSelectIndex={setLightboxIndex}
        showSimilarity={false}
      />
    </div>
  );
}
