"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Car,
  Check,
  ChevronDown,
  Compass,
  Flower2,
  Folder,
  Heart,
  Landmark,
  MoonStar,
  PartyPopper,
  PawPrint,
  Plane,
  RefreshCw,
  Search,
  Sparkles,
  Trees,
  UserCheck,
  Utensils,
  Waves,
} from "lucide-react";
import { PageTransition } from "@/components/PageTransition";
import { Sidebar } from "@/components/Sidebar";
import { fetchStats, thumbnailUrl } from "@/lib/api";
import {
  fetchExploreSummary,
  getCachedExploreSummary,
} from "@/lib/exploreService";
import { toast } from "@/lib/toast";
import type {
  ExploreClientProps,
  ExploreSummaryResponse,
} from "@/types/explore";
import type { LibraryStats } from "@/types/face-search";

const CATEGORY_ICONS: Record<string, typeof Compass> = {
  weddings: Heart,
  nature: Trees,
  food: Utensils,
  portraits: UserCheck,
  night: MoonStar,
  architecture: Landmark,
  flowers: Flower2,
  vehicles: Car,
  pets: PawPrint,
  "beach-water": Waves,
  festivals: PartyPopper,
  travel: Plane,
};

export function ExploreClient({
  initialStats,
  initialSummary,
  initialFolderId,
}: ExploreClientProps): JSX.Element {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [collapsed, setCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [summary, setSummary] = useState<ExploreSummaryResponse | null>(
    () => initialSummary ?? getCachedExploreSummary(initialFolderId)
  );
  const [folderId, setFolderId] = useState<number | null>(initialFolderId);
  const [loading, setLoading] = useState(
    () => !initialSummary && !getCachedExploreSummary(initialFolderId)
  );
  const [refreshing, setRefreshing] = useState(false);
  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [folderQuery, setFolderQuery] = useState("");
  const folderMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (
        folderMenuRef.current &&
        !folderMenuRef.current.contains(e.target as Node)
      ) {
        setFolderMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFolderMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const loadSummary = useCallback(
    async (nextFolderId: number | null, fresh = false) => {
      if (fresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const [sumRes, statsRes] = await Promise.all([
          fetchExploreSummary({ folderId: nextFolderId, fresh }),
          stats ? Promise.resolve(stats) : fetchStats().catch(() => null),
        ]);
        setSummary(sumRes);
        if (statsRes) setStats(statsRes);
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to load explore categories."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [stats]
  );

  useEffect(() => {
    if (!initialSummary) {
      void loadSummary(initialFolderId);
    }
  }, [initialFolderId, initialSummary, loadSummary]);

  const handleFolderChange = useCallback(
    (nextFolderId: number | null) => {
      setFolderId(nextFolderId);
      const next = new URLSearchParams(searchParams.toString());
      if (nextFolderId !== null) {
        next.set("folder", String(nextFolderId));
      } else {
        next.delete("folder");
      }
      const q = next.toString();
      router.replace(q ? `/explore?${q}` : "/explore", { scroll: false });
      void loadSummary(nextFolderId);
    },
    [loadSummary, router, searchParams]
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

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100 lg:flex-row">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((p) => !p)}
        stats={stats}
      />

      <main className="min-w-0 flex-1 p-4 sm:p-6">
        <PageTransition className="mx-auto flex w-full max-w-7xl flex-col gap-5">
          <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#111214] p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                <Compass className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-zinc-100">
                  Explore Scenes &amp; Things
                </h1>
                <p className="text-xs text-zinc-400">
                  {summary
                    ? `Auto-organized across ${summary.indexed_photos.toLocaleString()} AI-searchable photos`
                    : "Grouping your library into visual categories using local CLIP..."}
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
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={folderMenuOpen}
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
                          handleFolderChange(null);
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
                              handleFolderChange(f.id);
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
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => void loadSummary(folderId, true)}
                disabled={refreshing}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/[0.16] hover:bg-zinc-800 hover:text-emerald-300 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                />
                Refresh
              </button>
            </div>
          </header>

          {loading && !summary ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                <div
                  key={i}
                  className="h-64 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-900/50"
                />
              ))}
            </div>
          ) : summary && summary.indexed_photos === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/[0.1] bg-[#111214] px-6 py-16 text-center">
              <Sparkles className="h-8 w-8 text-emerald-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                No AI-searchable photos yet
              </h2>
              <p className="max-w-md text-xs text-zinc-400">
                Run semantic indexing in Photo Library or wait for background
                CLIP indexing to finish so Explore can categorize your scenes.
              </p>
              <Link
                href="/library"
                className="mt-1 rounded-xl bg-emerald-500/15 px-4 py-2 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/25"
              >
                Go to Photo Library
              </Link>
            </div>
          ) : (
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {(summary?.categories ?? []).map((cat) => {
                const Icon = CATEGORY_ICONS[cat.slug] ?? Compass;
                const href =
                  folderId !== null
                    ? `/explore/${cat.slug}?folder=${folderId}`
                    : `/explore/${cat.slug}`;
                const covers = cat.cover_photo_ids;
                return (
                  <Link
                    key={cat.slug}
                    href={href}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111214] transition hover:border-emerald-500/40 hover:bg-zinc-900/80"
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-zinc-950">
                      {covers.length >= 4 ? (
                        <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-0.5">
                          {covers.slice(0, 4).map((pid) => (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              key={pid}
                              src={thumbnailUrl(pid)}
                              alt={cat.title}
                              loading="lazy"
                              className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                            />
                          ))}
                        </div>
                      ) : covers.length > 0 ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={thumbnailUrl(covers[0])}
                          alt={cat.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-700">
                          <Icon className="h-10 w-10" />
                        </div>
                      )}

                      <span className="absolute right-2.5 top-2.5 rounded-full border border-white/15 bg-black/70 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-100 backdrop-blur-md">
                        {cat.photo_count.toLocaleString()}
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col gap-1 p-3.5">
                      <div className="flex items-center gap-2">
                        <Icon className="h-4 w-4 shrink-0 text-emerald-400" />
                        <h2 className="truncate text-sm font-semibold text-zinc-100 group-hover:text-emerald-300">
                          {cat.title}
                        </h2>
                      </div>
                      <p className="line-clamp-2 text-xs text-zinc-400">
                        {cat.description}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </section>
          )}
        </PageTransition>
      </main>
    </div>
  );
}
