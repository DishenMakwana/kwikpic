"use client";

import {
  Suspense,
  use,
  useCallback,
  useEffect,
  useRef,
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
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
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
  addPersonReference,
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
  const [threshold, setThreshold] = useState<number | null>(null);
  const [showBoxes, setShowBoxes] = useState(false);
  const [addingReference, setAddingReference] = useState(false);
  const [loading, setLoading] = useState(true);
  const [recomputing, setRecomputing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");
  const refInputRef = useRef<HTMLInputElement>(null);

  const effectiveThreshold = threshold ?? 0.55;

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
        fetchPersonTimeline(personId, threshold ?? undefined, sortOrder),
        new Promise((resolve) => setTimeout(resolve, 350)),
      ]);
      if (statsData) setStats(statsData);
      setPerson(timeline.person);
      setMatches(timeline.matches);
      if (threshold === null) {
        setThreshold(timeline.threshold);
      }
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
        effectiveThreshold,
        sortOrder
      );
      setPerson(timeline.person);
      setMatches(timeline.matches);
      setThreshold(timeline.threshold);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to re-run matching"
      );
    } finally {
      setRecomputing(false);
    }
  }

  async function handleAddReference(file: File | null) {
    if (!file || !Number.isFinite(personId) || addingReference) return;
    setAddingReference(true);
    setError(null);
    try {
      const updated = await addPersonReference(personId, file, 0);
      setPerson(updated);
      const timeline = await fetchPersonTimeline(
        personId,
        effectiveThreshold,
        sortOrder
      );
      setMatches(timeline.matches);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to add reference photo"
      );
    } finally {
      setAddingReference(false);
      if (refInputRef.current) {
        refInputRef.current.value = "";
      }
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
                      {person.reference_count && person.reference_count > 1
                        ? ` · ${person.reference_count} reference photos`
                        : ""}
                    </p>
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center rounded-xl border border-white/[0.08] bg-zinc-900/80 p-1">
                {person && (!person.member_ids || person.member_ids.length === 0) && (
                  <>
                    <input
                      ref={refInputRef}
                      type="file"
                      accept="image/*,.heic,.heif,.dng"
                      className="hidden"
                      onChange={(e) =>
                        void handleAddReference(e.target.files?.[0] ?? null)
                      }
                    />
                    <button
                      type="button"
                      disabled={addingReference || loading}
                      onClick={() => refInputRef.current?.click()}
                      title="Add another reference portrait to average face embeddings and improve accuracy"
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
                    >
                      {addingReference ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                      ) : (
                        <ImagePlus className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                      <span>
                        {addingReference ? "Adding..." : "Add Reference"}
                      </span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  disabled={recomputing || loading}
                  onClick={() => void handleRecompute()}
                  title="Save current threshold and re-run face matching across all indexed photos"
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-emerald-400 ${
                      recomputing ? "animate-spin" : ""
                    }`}
                  />
                  <span>{recomputing ? "Matching..." : "Re-run Matching"}</span>
                </button>

                <span className="mx-1 h-4 w-px bg-white/[0.08]" />

                <button
                  type="button"
                  onClick={() => setShowBoxes((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition hover:bg-zinc-800 ${
                    showBoxes ? "bg-zinc-800/80 text-zinc-100" : "text-zinc-400"
                  }`}
                >
                  {showBoxes ? (
                    <Eye className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 text-zinc-500" />
                  )}
                  <span>{showBoxes ? "Face Boxes" : "Boxes Hidden"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleOrder}
                  title={`Toggle date sort order (currently ${sortOrder.toUpperCase()})`}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-zinc-800"
                >
                  {sortOrder === "desc" ? (
                    <ArrowDownWideNarrow className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowUpNarrowWide className="h-3.5 w-3.5" />
                  )}
                  <span>{sortOrder === "desc" ? "Newest ↓" : "Oldest ↑"}</span>
                </button>
              </div>

              <div className="inline-flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-zinc-900/80 px-3 py-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-400" />
                <span className="text-xs font-medium text-zinc-400">
                  Threshold
                </span>
                <input
                  type="range"
                  min="0.25"
                  max="0.75"
                  step="0.02"
                  value={effectiveThreshold}
                  onChange={(e) => setThreshold(parseFloat(e.target.value))}
                  style={{
                    background: `linear-gradient(to right, #10b981 0%, #34d399 ${((effectiveThreshold - 0.25) / 0.5) * 100}%, rgba(255,255,255,0.12) ${((effectiveThreshold - 0.25) / 0.5) * 100}%, rgba(255,255,255,0.12) 100%)`,
                  }}
                  className="threshold-slider w-24"
                />
                <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                  {effectiveThreshold.toFixed(2)}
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
              No photos matched above similarity {effectiveThreshold.toFixed(2)}.
              Try lowering the threshold slider or adding another reference photo.
            </div>
          ) : (
            <PhotoTimelineView
              matches={matches}
              groupByDate
              showBoxes={showBoxes}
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
