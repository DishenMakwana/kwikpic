"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Bookmark,
  Calendar,
  Check,
  Film,
  Play,
  RefreshCw,
  Sparkles,
  Users,
} from "lucide-react";
import { MemoryPreviewSkeleton } from "@/components/MemoryPreviewSkeleton";
import { MemoryStoryModal } from "@/components/MemoryStoryModal";
import { PageTransition } from "@/components/PageTransition";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import { PhotoTimelineView } from "@/components/PhotoTimelineView";
import { Sidebar } from "@/components/Sidebar";
import {
  fetchMemories,
  fetchStats,
  markMemorySeen,
  previewImageUrl,
  toggleMemorySaved,
  togglePhotoFavorite,
} from "@/lib/api";
import type { MemoriesClientProps } from "@/types/components";
import type { LibraryStats, MemoryCollection } from "@/types/face-search";

const KIND_LABELS: Record<MemoryCollection["kind"], string> = {
  on_this_day: "On This Day",
  event: "Event Highlight",
  person: "People Spotlight",
  year: "Year in Review",
};

export function MemoriesClient({
  initialStats = null,
  initialMemories = null,
  initialMemoryId = null,
  initialView = "grid",
}: MemoriesClientProps): JSX.Element {
  const router = useRouter();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [memories, setMemories] = useState<MemoryCollection[]>(
    initialMemories?.memories ?? []
  );
  const [savedMemories, setSavedMemories] = useState<MemoryCollection[]>(
    initialMemories?.saved_memories ?? []
  );
  const [loading, setLoading] = useState(initialMemories === null);
  const [error, setError] = useState<string | null>(null);
  const [filterKind, setFilterKind] = useState<
    "all" | "saved" | MemoryCollection["kind"]
  >("all");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [navigatingToPreview, setNavigatingToPreview] = useState(false);
  const markedSeenRef = useRef<Set<string>>(new Set());

  const openMemoryPreview = useCallback(
    (memoryId: string) => {
      setNavigatingToPreview(true);
      router.push(`/memories/${encodeURIComponent(memoryId)}/preview`);
    },
    [router]
  );

  const loadMemories = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const [statsRes, memRes] = await Promise.all([
          initialView === "preview"
            ? Promise.resolve(null)
            : fetchStats().catch(() => null),
          fetchMemories(refresh),
        ]);
        if (statsRes) setStats(statsRes);
        setMemories(memRes.memories);
        setSavedMemories(memRes.saved_memories ?? []);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load memories"
        );
      } finally {
        setLoading(false);
      }
    },
    [initialView]
  );

  useEffect(() => {
    if (initialMemories === null) {
      void loadMemories(false);
    }
  }, [initialMemories, loadMemories]);

  const filteredMemories = useMemo(() => {
    if (filterKind === "saved") return savedMemories;
    if (filterKind === "all") return memories;
    return memories.filter((m) => m.kind === filterKind);
  }, [memories, savedMemories, filterKind]);

  const selectedMemory = useMemo(() => {
    if (!initialMemoryId) return null;
    return (
      memories.find((m) => m.id === initialMemoryId) ??
      savedMemories.find((m) => m.id === initialMemoryId) ??
      null
    );
  }, [memories, savedMemories, initialMemoryId]);

  useEffect(() => {
    if (
      initialMemoryId &&
      initialView === "preview" &&
      selectedMemory &&
      !markedSeenRef.current.has(selectedMemory.id)
    ) {
      markedSeenRef.current.add(selectedMemory.id);
      void markMemorySeen(selectedMemory.id);
    }
  }, [initialMemoryId, initialView, selectedMemory]);

  const handleToggleSaved = useCallback(
    async (memoryId: string, nextSaved: boolean) => {
      setMemories((prev) =>
        prev.map((m) => (m.id === memoryId ? { ...m, saved: nextSaved } : m))
      );
      setSavedMemories((prev) => {
        if (nextSaved) {
          if (prev.some((m) => m.id === memoryId)) {
            return prev.map((m) =>
              m.id === memoryId ? { ...m, saved: true } : m
            );
          }
          const found = memories.find((m) => m.id === memoryId);
          return found ? [{ ...found, saved: true }, ...prev] : prev;
        }
        return prev.filter((m) => m.id !== memoryId);
      });
      try {
        await toggleMemorySaved(memoryId, nextSaved);
      } catch {
        // ignore transient save errors
      }
    },
    [memories]
  );

  const handleToggleFavorite = useCallback(
    async (photoId: number, nextFav: boolean) => {
      setMemories((prev) =>
        prev.map((m) => ({
          ...m,
          photos: m.photos.map((p) =>
            p.photo_id === photoId ? { ...p, is_favorite: nextFav } : p
          ),
        }))
      );
      try {
        await togglePhotoFavorite(photoId, nextFav);
      } catch {
        // Ignore transient favorite toggle errors
      }
    },
    []
  );

  if (navigatingToPreview) {
    return <MemoryPreviewSkeleton />;
  }

  if (initialMemoryId && initialView === "preview") {
    if (selectedMemory) {
      const idx = memories.findIndex((m) => m.id === selectedMemory.id);
      const prevMemory = idx > 0 ? (memories[idx - 1] ?? null) : null;
      const nextMemory =
        idx >= 0 && idx + 1 < memories.length
          ? (memories[idx + 1] ?? null)
          : null;
      return (
        <MemoryStoryModal
          memory={selectedMemory}
          prevMemory={prevMemory}
          nextMemory={nextMemory}
          onSelectMemory={(m) =>
            router.replace(`/memories/${encodeURIComponent(m.id)}/preview`)
          }
          onViewGrid={(m) =>
            router.push(`/memories/${encodeURIComponent(m.id)}`)
          }
          onClose={() => router.push("/memories")}
          onToggleFavorite={handleToggleFavorite}
          onToggleSaved={handleToggleSaved}
        />
      );
    }
    if (loading) {
      return <MemoryPreviewSkeleton />;
    }
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#131314] text-center text-zinc-200">
        <Film className="mb-3 h-8 w-8 text-zinc-500" />
        <p className="text-sm font-medium">Memory not found</p>
        <Link
          href="/memories"
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Memories
        </Link>
      </div>
    );
  }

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
            {initialMemoryId ? (
              selectedMemory ? (
                <>
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
                    <div className="flex items-center gap-3">
                      <Link
                        href="/memories"
                        aria-label="Back to memories"
                        className="rounded-xl border border-white/[0.08] bg-zinc-950/80 p-2 text-zinc-300 transition hover:bg-zinc-800"
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </Link>
                      <div>
                        <h1 className="text-base font-semibold text-zinc-100">
                          {selectedMemory.title}
                        </h1>
                        <p className="text-xs text-zinc-400">
                          {selectedMemory.subtitle} · {selectedMemory.photo_count} hero shots
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openMemoryPreview(selectedMemory.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Play Story
                    </button>
                  </div>

                  <PhotoTimelineView
                    matches={selectedMemory.photos}
                    groupByDate={false}
                    showBoxes={false}
                    showSimilarity={false}
                    showFavoriteToggle
                    onToggleFavorite={handleToggleFavorite}
                    onSelectMatch={(_, idx) => setLightboxIndex(idx)}
                  />
                </>
              ) : loading ? (
                <div className="space-y-4">
                  <div className="h-12 w-64 animate-pulse rounded-xl bg-zinc-950/60" />
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                      <div
                        key={i}
                        className="aspect-square animate-pulse rounded-xl bg-zinc-950/60"
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex min-h-[300px] flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-zinc-950/40 py-14 text-center">
                  <Film className="mb-3 h-8 w-8 text-zinc-600" />
                  <p className="text-sm font-medium text-zinc-300">
                    Memory not found
                  </p>
                  <Link
                    href="/memories"
                    className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back to Memories
                  </Link>
                </div>
              )
            ) : (
              <>
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
                  <div>
                    <h1 className="text-base font-semibold text-zinc-100">
                      Memories
                    </h1>
                    <p className="text-xs text-zinc-400">
                      {loading
                        ? "Curating event highlights & people spotlights..."
                        : `${filteredMemories.length} curated stories from your library`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center rounded-xl border border-white/[0.08] bg-zinc-950/80 p-0.5 text-xs">
                      {(
                        [
                          { key: "all", label: "All" },
                          { key: "event", label: "Events" },
                          { key: "person", label: "People" },
                          { key: "year", label: "Years" },
                          { key: "saved", label: "Saved" },
                        ] as const
                      ).map(({ key, label }) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setFilterKind(key)}
                          className={`rounded-lg px-2.5 py-1 font-medium transition ${
                            filterKind === key
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void loadMemories(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                      />
                      Refresh
                    </button>
                  </div>
                </div>

                {error && (
                  <p className="mb-4 rounded-xl border border-red-900/60 bg-red-950/40 px-4 py-3 text-xs text-red-300">
                    {error}
                  </p>
                )}

                {loading ? (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                      <div
                        key={i}
                        className="h-64 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-950/60"
                      />
                    ))}
                  </div>
                ) : filteredMemories.length === 0 ? (
                  <div className="flex min-h-[300px] flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-zinc-950/40 py-14 text-center">
                    <Film className="mb-3 h-8 w-8 text-zinc-600" />
                    <p className="text-sm font-medium text-zinc-300">
                      {filterKind === "saved"
                        ? "No saved memories yet"
                        : "No memories available yet"}
                    </p>
                    <p className="mt-1 max-w-sm text-xs text-zinc-500">
                      {filterKind === "saved"
                        ? "Bookmark any memory to keep it permanently even after daily rotation."
                        : "Sync folders or save people to automatically generate highlight reels."}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {filteredMemories.map((memory) => {
                      const KindIcon =
                        memory.kind === "person"
                          ? Users
                          : memory.kind === "event"
                            ? Sparkles
                            : Calendar;
                      return (
                        <div
                          key={memory.id}
                          className="group relative flex h-64 flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.08] bg-zinc-950"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={previewImageUrl(memory.cover_photo_id)}
                            alt={memory.title}
                            loading="lazy"
                            onClick={() => openMemoryPreview(memory.id)}
                            className="absolute inset-0 h-full w-full cursor-pointer object-cover transition duration-500 group-hover:scale-105"
                          />
                          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-black/25" />

                          {/* Top row: Viewed badge + Save bookmark */}
                          <div className="relative z-10 flex items-center justify-between p-3">
                            {memory.seen_today && filterKind !== "saved" ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/55 px-2 py-0.5 text-[10px] font-medium text-zinc-300 backdrop-blur-md">
                                <Check className="h-2.5 w-2.5 text-emerald-400" />
                                Viewed
                              </span>
                            ) : (
                              <span />
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                void handleToggleSaved(memory.id, !memory.saved);
                              }}
                              aria-label={
                                memory.saved ? "Remove from saved" : "Save memory"
                              }
                              title={
                                memory.saved
                                  ? "Saved (kept permanently)"
                                  : "Save memory to keep permanently"
                              }
                              className="rounded-full border border-white/15 bg-black/55 p-1.5 text-zinc-200 backdrop-blur-md transition hover:bg-black/80"
                            >
                              <Bookmark
                                className={`h-3.5 w-3.5 ${
                                  memory.saved
                                    ? "fill-emerald-400 text-emerald-400"
                                    : "text-zinc-300"
                                }`}
                              />
                            </button>
                          </div>

                          <div className="relative z-10 flex items-end justify-between gap-3 p-4">
                            <Link
                              href={`/memories/${encodeURIComponent(memory.id)}/preview`}
                              onClick={() => setNavigatingToPreview(true)}
                              className="min-w-0 cursor-pointer"
                            >
                              <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/50 px-2 py-0.5 text-[10px] font-medium text-emerald-300 backdrop-blur-md">
                                <KindIcon className="h-3 w-3" />
                                {KIND_LABELS[memory.kind]}
                              </span>
                              <h2 className="mt-1.5 truncate text-sm font-semibold text-white">
                                {memory.title}
                              </h2>
                              <p className="truncate text-xs text-zinc-300">
                                {memory.subtitle} · {memory.photo_count} photos
                              </p>
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>
        </PageTransition>
      </main>

      {selectedMemory && (
        <PhotoLightbox
          matches={selectedMemory.photos}
          activeIndex={lightboxIndex}
          onSelectIndex={setLightboxIndex}
          showSimilarity={false}
        />
      )}
    </div>
  );
}
