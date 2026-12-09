"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
} from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowUpNarrowWide,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Folder,
  ImagePlus,
  Loader2,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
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
  addPersonReference,
  fetchPersonTimeline,
  fetchStats,
  getCachedStats,
  personAvatarUrl,
  recomputePersonMatches,
  renamePerson,
} from "@/lib/api";
import type { PersonTimelineClientProps } from "@/types/components";
import type {
  LibraryStats,
  Person,
  PersonFolderCount,
  PersonTimelineResponse,
  SearchMatch,
} from "@/types/face-search";

const PAGE_SIZE = 100;

function getFolderLabel(folder: {
  folder_path: string;
  display_name?: string | null;
}): string {
  const custom = folder.display_name?.trim();
  if (custom) return custom;
  const cleaned = folder.folder_path.replace(/[/\\]+$/, "");
  const parts = cleaned.split(/[/\\]/);
  return parts[parts.length - 1] || folder.folder_path;
}

function PersonTimelineContent({
  personId,
  initialStats = null,
  initialTimeline = null,
}: PersonTimelineClientProps): JSX.Element {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const orderParam = searchParams.get("order");
  const folderParam = searchParams.get("folder");
  const initialFolderId =
    folderParam && /^\d+$/.test(folderParam) ? Number(folderParam) : null;
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">(
    orderParam === "asc" ? "asc" : "desc"
  );
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(
    initialFolderId
  );
  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [folderQuery, setFolderQuery] = useState("");
  const folderMenuRef = useRef<HTMLDivElement>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [person, setPerson] = useState<Person | null>(
    initialTimeline?.person ?? null
  );
  const [matches, setMatches] = useState<SearchMatch[]>(
    initialTimeline?.matches ?? []
  );
  const [personFolders, setPersonFolders] = useState<PersonFolderCount[]>(
    initialTimeline?.folders ?? []
  );
  const [total, setTotal] = useState<number>(
    initialTimeline?.total ?? initialTimeline?.matches.length ?? 0
  );
  const [hasMore, setHasMore] = useState<boolean>(
    Boolean(initialTimeline?.has_more)
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [threshold, setThreshold] = useState<number | null>(
    initialTimeline?.threshold ?? null
  );
  const [showBoxes, setShowBoxes] = useState(false);
  const [addingReference, setAddingReference] = useState(false);
  const [loading, setLoading] = useState(!initialTimeline);
  const [recomputing, setRecomputing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");
  const refInputRef = useRef<HTMLInputElement>(null);
  const timelineCacheRef = useRef<Map<string, PersonTimelineResponse>>(
    new Map()
  );

  const timelineKey = `${personId}:${threshold ?? "default"}:${sortOrder}:${selectedFolderId ?? "all"}`;

  useEffect(() => {
    if (
      initialTimeline &&
      !timelineCacheRef.current.has(
        `${personId}:default:${sortOrder}:${initialFolderId ?? "all"}`
      )
    ) {
      timelineCacheRef.current.set(
        `${personId}:default:${sortOrder}:${initialFolderId ?? "all"}`,
        initialTimeline
      );
      timelineCacheRef.current.set(
        `${personId}:${initialTimeline.threshold}:${sortOrder}:${initialFolderId ?? "all"}`,
        initialTimeline
      );
    }
  }, [initialTimeline, personId, sortOrder, initialFolderId]);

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
    setPhotos: setMatches,
    setError,
    setNotice,
  });

  const effectiveThreshold = threshold ?? 0.55;

  // Sync order into URL bar without triggering a Next.js SSR re-execution
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      orderParam !== "asc" &&
      orderParam !== "desc"
    ) {
      const params = new URLSearchParams(window.location.search);
      params.set("order", sortOrder);
      window.history.replaceState(null, "", `${pathname}?${params.toString()}`);
    }
  }, [orderParam, sortOrder, pathname]);

  const selectedFolder = useMemo(
    () =>
      personFolders.find((f) => f.id === selectedFolderId) ??
      stats?.synced_folders?.find((f) => f.id === selectedFolderId) ??
      null,
    [personFolders, stats?.synced_folders, selectedFolderId]
  );

  const allFoldersCount = useMemo(
    () =>
      personFolders.reduce((sum, f) => sum + f.photo_count, 0) ||
      person?.photo_count ||
      0,
    [personFolders, person?.photo_count]
  );

  const filteredFolders = useMemo(() => {
    const q = folderQuery.trim().toLowerCase();
    if (!q) return personFolders;
    return personFolders.filter((f) =>
      getFolderLabel(f).toLowerCase().includes(q)
    );
  }, [personFolders, folderQuery]);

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

  const handleFolderChange = useCallback(
    (nextFolderId: string) => {
      const parsed =
        nextFolderId && /^\d+$/.test(nextFolderId)
          ? Number(nextFolderId)
          : null;
      setSelectedFolderId(parsed);
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        if (parsed !== null) {
          params.set("folder", String(parsed));
        } else {
          params.delete("folder");
        }
        const qs = params.toString();
        window.history.replaceState(
          null,
          "",
          qs ? `${pathname}?${qs}` : pathname
        );
      }
    },
    [pathname]
  );

  const handleToggleOrder = useCallback(() => {
    const nextOrder = sortOrder === "desc" ? "asc" : "desc";
    setSortOrder(nextOrder);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      params.set("order", nextOrder);
      window.history.replaceState(null, "", `${pathname}?${params.toString()}`);
    }
  }, [sortOrder, pathname]);

  const loadTimeline = useCallback(async () => {
    if (!Number.isFinite(personId)) {
      setError("Invalid person ID");
      setLoading(false);
      return;
    }
    const sessionHit = timelineCacheRef.current.get(timelineKey);
    if (sessionHit) {
      setPerson(sessionHit.person);
      setMatches(sessionHit.matches);
      if (sessionHit.folders) setPersonFolders(sessionHit.folders);
      setTotal(sessionHit.total ?? sessionHit.matches.length);
      setHasMore(Boolean(sessionHit.has_more));
      if (threshold === null) {
        setThreshold(sessionHit.threshold);
      }
      setLoading(false);
      return;
    }

    const cachedStats = stats ? null : getCachedStats();
    if (cachedStats) setStats(cachedStats);
    setLoading(true);
    setError(null);
    try {
      const [statsData, timeline] = await Promise.all([
        stats ? Promise.resolve(null) : fetchStats().catch(() => null),
        fetchPersonTimeline(
          personId,
          threshold ?? undefined,
          sortOrder,
          PAGE_SIZE,
          0,
          selectedFolderId
        ),
      ]);
      if (statsData) setStats(statsData);
      timelineCacheRef.current.set(timelineKey, timeline);
      setPerson(timeline.person);
      setMatches(timeline.matches);
      if (timeline.folders) setPersonFolders(timeline.folders);
      setTotal(timeline.total ?? timeline.matches.length);
      setHasMore(Boolean(timeline.has_more));
      if (threshold === null) {
        setThreshold(timeline.threshold);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load timeline");
    } finally {
      setLoading(false);
    }
  }, [personId, threshold, sortOrder, selectedFolderId, timelineKey, stats]);

  const loadMore = useCallback(async () => {
    if (loading || loadingMoreRef.current || !hasMore) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const res = await fetchPersonTimeline(
        personId,
        threshold ?? undefined,
        sortOrder,
        PAGE_SIZE,
        matches.length,
        selectedFolderId
      );
      setMatches((prev) => {
        const seen = new Set(prev.map((m) => m.photo_id));
        const next = res.matches.filter((m) => !seen.has(m.photo_id));
        const merged = [...prev, ...next];
        if (person) {
          timelineCacheRef.current.set(timelineKey, {
            ...res,
            person,
            matches: merged,
          });
        }
        return merged;
      });
      setTotal(res.total ?? matches.length + res.matches.length);
      setHasMore(Boolean(res.has_more));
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
    personId,
    threshold,
    sortOrder,
    selectedFolderId,
    matches.length,
    person,
    timelineKey,
  ]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || loading) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadMore();
        }
      },
      { rootMargin: "600px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loading, loadMore]);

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
      setMatches(timeline.matches.slice(0, PAGE_SIZE));
      if (timeline.folders) setPersonFolders(timeline.folders);
      setTotal(timeline.total ?? timeline.matches.length);
      setHasMore(
        typeof timeline.has_more === "boolean"
          ? timeline.has_more
          : timeline.matches.length > PAGE_SIZE
      );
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
        sortOrder,
        PAGE_SIZE,
        0,
        selectedFolderId
      );
      setMatches(timeline.matches);
      if (timeline.folders) setPersonFolders(timeline.folders);
      setTotal(timeline.total ?? timeline.matches.length);
      setHasMore(Boolean(timeline.has_more));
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
          {/* Person Header & Controls Card */}
          <div className="space-y-3.5 rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-4 shadow-xl shadow-black/20">
            {/* Row 1: Identity & Primary Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3.5">
                <Link
                  href="/people"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.1] bg-zinc-900 text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
                  title="Back to People"
                >
                  <ArrowLeft className="h-4 w-4" />
                </Link>

                {person ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={personAvatarUrl(person.id, person.updated_at)}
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
                        {total.toLocaleString()}{" "}
                        {total === 1 ? "photo" : "photos"} ·{" "}
                        {sortOrder === "desc"
                          ? "Sorted newest first"
                          : "Sorted oldest first"}
                        {person.reference_count && person.reference_count > 1
                          ? ` · ${person.reference_count} reference photos`
                          : ""}
                      </p>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center gap-3.5">
                    <div className="h-11 w-11 animate-pulse rounded-full bg-zinc-800" />
                    <div className="space-y-1.5">
                      <div className="h-4 w-28 animate-pulse rounded bg-zinc-800" />
                      <div className="h-3 w-40 animate-pulse rounded bg-zinc-800/70" />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {person &&
                  (!person.member_ids || person.member_ids.length === 0) && (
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
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 text-xs font-medium text-zinc-200 transition hover:border-white/[0.16] hover:bg-zinc-800 disabled:opacity-50"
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
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      recomputing ? "animate-spin" : ""
                    }`}
                  />
                  <span>{recomputing ? "Matching..." : "Re-run Matching"}</span>
                </button>
              </div>
            </div>

            {/* Row 2: Threshold (left) & Filters / View Toggles (right) */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.06] pt-3">
              <div className="inline-flex h-9 items-center gap-2.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3">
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
                <div className="inline-flex items-center rounded-lg border border-emerald-500/25 bg-zinc-950/80 p-0.5">
                  <button
                    type="button"
                    disabled={effectiveThreshold <= 0.25}
                    onClick={() =>
                      setThreshold(
                        Math.max(
                          0.25,
                          Number((effectiveThreshold - 0.02).toFixed(2))
                        )
                      )
                    }
                    aria-label="Decrease threshold"
                    className="rounded-md p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="min-w-[40px] text-center font-mono text-[11px] font-semibold text-emerald-300">
                    {effectiveThreshold.toFixed(2)}
                  </span>
                  <button
                    type="button"
                    disabled={effectiveThreshold >= 0.75}
                    onClick={() =>
                      setThreshold(
                        Math.min(
                          0.75,
                          Number((effectiveThreshold + 0.02).toFixed(2))
                        )
                      )
                    }
                    aria-label="Increase threshold"
                    className="rounded-md p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(personFolders.length > 1 || selectedFolderId !== null) && (
                  <div ref={folderMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setFolderMenuOpen((open) => !open);
                        setFolderQuery("");
                      }}
                      aria-haspopup="listbox"
                      aria-expanded={folderMenuOpen}
                      className="inline-flex h-9 max-w-[220px] items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 text-xs font-medium text-zinc-200 transition hover:border-white/[0.16] hover:bg-zinc-800"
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
                        {personFolders.length > 6 && (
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
                              {allFoldersCount.toLocaleString()}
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

                <div className="inline-flex h-9 items-center rounded-xl border border-white/[0.08] bg-zinc-950/80 p-1">
                  <button
                    type="button"
                    onClick={() => setShowBoxes((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition hover:bg-zinc-800 ${
                      showBoxes
                        ? "bg-zinc-800/80 text-zinc-100"
                        : "text-zinc-400"
                    }`}
                  >
                    {showBoxes ? (
                      <Eye className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-zinc-500" />
                    )}
                    <span>{showBoxes ? "Face Boxes" : "Boxes Hidden"}</span>
                  </button>

                  <span className="mx-1 h-4 w-px bg-white/[0.08]" />

                  <button
                    type="button"
                    onClick={handleToggleOrder}
                    title={`Toggle date sort order (currently ${sortOrder.toUpperCase()})`}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-emerald-300 transition hover:bg-zinc-800"
                  >
                    {sortOrder === "desc" ? (
                      <ArrowDownWideNarrow className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowUpNarrowWide className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {sortOrder === "desc" ? "Newest ↓" : "Oldest ↑"}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
              {error}
            </div>
          )}

          {notice && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-800/60 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-200">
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
          ) : matches.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.1] bg-zinc-900/40 px-6 py-14 text-center text-xs text-zinc-400">
              No photos matched above similarity {effectiveThreshold.toFixed(2)}
              . Try lowering the threshold slider or adding another reference
              photo.
            </div>
          ) : (
            <>
              <PhotoTimelineView
                matches={matches}
                groupByDate
                showBoxes={showBoxes}
                showFavoriteToggle
                onToggleFavorite={(photoId, nextFav) =>
                  void handleToggleFavorite(photoId, nextFav)
                }
                selectable
                selectedIds={selectedIds}
                onToggleSelect={handleToggleSelect}
                onToggleSelectGroup={handleToggleSelectGroup}
                onSelectMatch={(_match, idx) => setLightboxIndex(idx)}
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
                      `Load more (${Math.max(0, total - matches.length).toLocaleString()} remaining)`
                    )}
                  </button>
                </div>
              )}
            </>
          )}
        </PageTransition>
      </main>

      <SelectionDock
        selectedCount={selectedCount}
        allSelected={
          matches.length > 0 &&
          matches.every((m) => selectedIds.has(m.photo_id))
        }
        downloadingZip={downloadingZip}
        onToggleSelectAll={() =>
          handleToggleSelectGroup(matches.map((m) => m.photo_id))
        }
        onBulkFavorite={(nextFav) => void handleBulkFavorite(nextFav)}
        onBulkDownloadZip={() => void handleBulkDownloadZip()}
        onRequestDelete={() => setDeleteModalOpen(true)}
        onClearSelection={() => setSelectedIds(new Set())}
      />

      <PhotoLightbox
        matches={matches}
        activeIndex={lightboxIndex}
        onSelectIndex={setLightboxIndex}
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

export function PersonTimelineClient({
  personId,
  initialStats = null,
  initialTimeline = null,
}: PersonTimelineClientProps): JSX.Element {
  return (
    <Suspense fallback={<div className="min-h-screen bg-zinc-950" />}>
      <PersonTimelineContent
        personId={personId}
        initialStats={initialStats}
        initialTimeline={initialTimeline}
      />
    </Suspense>
  );
}
