"use client";

import {
  Suspense,
  use,
  useCallback,
  useEffect,
  useState,
  type JSX,
} from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowUpNarrowWide,
  Check,
  Pencil,
  RefreshCw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { PageTransition } from "@/components/PageTransition";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import { PhotoTimelineView } from "@/components/PhotoTimelineView";
import { Sidebar } from "@/components/Sidebar";
import {
  fetchPersonTimeline,
  fetchStats,
  personAvatarUrl,
  recomputePersonMatches,
  renamePerson,
} from "@/lib/api";
import type { LibraryStats, Person, SearchMatch } from "@/types/face-search";

function PersonTimelineContent({
  personId,
}: {
  personId: number;
}): JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const orderParam = searchParams.get("order");
  const sortOrder: "asc" | "desc" = orderParam === "asc" ? "asc" : "desc";

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(null);
  const [person, setPerson] = useState<Person | null>(null);
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [threshold, setThreshold] = useState(0.4);
  const [loading, setLoading] = useState(true);
  const [recomputing, setRecomputing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");

  // Ensure order is visible in URL params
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

  const loadTimeline = useCallback(async () => {
    if (!Number.isFinite(personId)) {
      setError("Invalid person ID");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [statsData, timeline] = await Promise.all([
        fetchStats().catch(() => null),
        fetchPersonTimeline(personId, threshold, sortOrder),
      ]);
      if (statsData) setStats(statsData);
      setPerson(timeline.person);
      setMatches(timeline.matches);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load timeline");
    } finally {
      setLoading(false);
    }
  }, [personId, threshold, sortOrder]);

  useEffect(() => {
    void loadTimeline();
  }, [loadTimeline]);

  async function handleRecompute() {
    if (!Number.isFinite(personId) || recomputing) return;
    setRecomputing(true);
    setError(null);
    try {
      const timeline = await recomputePersonMatches(
        personId,
        threshold,
        sortOrder
      );
      setPerson(timeline.person);
      setMatches(timeline.matches);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to re-run matching"
      );
    } finally {
      setRecomputing(false);
    }
  }

  async function handleSaveRename() {
    const clean = draftName.trim();
    if (!person || !clean) {
      setEditingName(false);
      return;
    }
    try {
      const updated = await renamePerson(person.id, clean);
      setPerson(updated);
      setEditingName(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rename");
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100 lg:flex-row">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        stats={stats}
      />

      <main className="min-w-0 flex-1 p-5 sm:p-7 lg:p-8">
        <PageTransition className="w-full space-y-6">
          {/* Google Photos-style Person Header */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
            <div className="flex items-center gap-3.5">
              <Link
                href="/people"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.1] bg-zinc-900 text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
                title="Back to People"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>

              {person && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={personAvatarUrl(person.id)}
                    alt={person.name}
                    className="h-11 w-11 rounded-full object-cover ring-2 ring-white/[0.12]"
                  />
                  <div>
                    {editingName ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          autoFocus
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleSaveRename();
                            if (e.key === "Escape") setEditingName(false);
                          }}
                          className="rounded-lg border border-white/[0.15] bg-zinc-900 px-2.5 py-1 text-sm font-semibold text-zinc-100 focus:border-emerald-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveRename()}
                          className="rounded-lg bg-emerald-500 p-1.5 text-zinc-950 hover:bg-emerald-400"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingName(false)}
                          className="rounded-lg bg-zinc-800 p-1.5 text-zinc-300 hover:bg-zinc-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <h1 className="text-lg font-semibold text-zinc-100">
                          {person.name}
                        </h1>
                        <button
                          type="button"
                          onClick={() => {
                            setDraftName(person.name);
                            setEditingName(true);
                          }}
                          className="rounded-md p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
                          title="Rename"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                    <p className="text-xs text-zinc-400">
                      {matches.length}{" "}
                      {matches.length === 1 ? "photo" : "photos"} ·{" "}
                      {sortOrder === "desc"
                        ? "Sorted newest first"
                        : "Sorted oldest first"}
                    </p>
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={recomputing || loading}
                onClick={() => void handleRecompute()}
                title="Re-run face matching across all indexed photos and save results in database"
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-900/70 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-emerald-400 ${
                    recomputing ? "animate-spin" : ""
                  }`}
                />
                <span>{recomputing ? "Matching..." : "Re-run Matching"}</span>
              </button>

              <button
                type="button"
                onClick={handleToggleOrder}
                title={`Toggle date sort order (currently ${sortOrder.toUpperCase()})`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-900/70 px-3.5 py-2 text-xs font-medium text-emerald-300 transition hover:bg-zinc-800"
              >
                {sortOrder === "desc" ? (
                  <ArrowDownWideNarrow className="h-3.5 w-3.5" />
                ) : (
                  <ArrowUpNarrowWide className="h-3.5 w-3.5" />
                )}
                <span>{sortOrder === "desc" ? "Newest ↓" : "Oldest ↑"}</span>
              </button>

              <div className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-zinc-900/70 px-3.5 py-2">
                <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
                <span className="text-xs text-zinc-400">Threshold</span>
                <input
                  type="range"
                  min="0.25"
                  max="0.70"
                  step="0.02"
                  value={threshold}
                  onChange={(e) => setThreshold(parseFloat(e.target.value))}
                  className="w-24 accent-sky-500"
                />
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-sky-300">
                  {threshold.toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
              {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-6">
              {Array.from({ length: 2 }).map((_, gIdx) => (
                <div key={gIdx} className="space-y-2.5">
                  <div className="h-4 w-32 animate-pulse rounded bg-zinc-900" />
                  <div className="flex gap-1">
                    <div className="h-44 flex-1 animate-pulse rounded bg-zinc-900" />
                    <div className="h-44 flex-[1.5] animate-pulse rounded bg-zinc-900" />
                    <div className="h-44 flex-1 animate-pulse rounded bg-zinc-900" />
                  </div>
                </div>
              ))}
            </div>
          ) : matches.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.1] bg-zinc-900/40 px-6 py-14 text-center text-xs text-zinc-400">
              No photos matched above similarity {threshold.toFixed(2)}. Try
              lowering the threshold slider.
            </div>
          ) : (
            <PhotoTimelineView
              matches={matches}
              groupByDate
              onSelectMatch={(_match, idx) => setLightboxIndex(idx)}
            />
          )}
        </PageTransition>
      </main>

      <PhotoLightbox
        matches={matches}
        activeIndex={lightboxIndex}
        onSelectIndex={setLightboxIndex}
      />
    </div>
  );
}

export default function PersonTimelinePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const personId = Number(id);

  return (
    <Suspense fallback={<div className="min-h-screen bg-zinc-950" />}>
      <PersonTimelineContent personId={personId} />
    </Suspense>
  );
}
