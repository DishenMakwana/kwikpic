"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Folder,
  FolderHeart,
  Loader2,
  Search,
  X,
} from "lucide-react";
import {
  fetchAllPhotos,
  fetchPeople,
  fetchPersonTimeline,
  getCachedPeople,
  personAvatarUrl,
  thumbnailUrl,
} from "@/lib/api";
import { toast } from "@/lib/toast";
import type { Person, SearchMatch } from "@/types/face-search";
import type {
  StudioGalleryPickerModalProps,
  StudioPhotoItem,
} from "@/types/studio";

const PAGE_SIZE = 100;

function toStudioItem(m: SearchMatch): StudioPhotoItem {
  return {
    photo_id: m.photo_id,
    filename: m.filename,
    width: m.width,
    height: m.height,
    taken_at: m.taken_at,
    folder_name: null,
  };
}

export function StudioGalleryPickerModal({
  open,
  mode,
  maxSelect,
  existingIds,
  folders,
  albums,
  onClose,
  onConfirmPick,
  onConfirmReplace,
  onSelectAlbum,
}: StudioGalleryPickerModalProps): JSX.Element | null {
  const [folderId, setFolderId] = useState<number | null>(null);
  const [selectedPersonId, setSelectedPersonId] = useState<number | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [photos, setPhotos] = useState<SearchMatch[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedMap, setSelectedMap] = useState<Map<number, StudioPhotoItem>>(
    new Map()
  );
  const [folderQuery, setFolderQuery] = useState("");
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const facesStripRef = useRef<HTMLDivElement | null>(null);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setSelectedMap(new Map());
    const cachedPeople = getCachedPeople();
    if (cachedPeople && cachedPeople.length > 0) {
      setPeople(cachedPeople);
    }
    fetchPeople()
      .then((list) => setPeople(list))
      .catch(() => {});
  }, [open]);

  const loadPage = useCallback(
    async (
      nextFolderId: number | null,
      personId: number | null,
      offset: number,
      append: boolean
    ) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        if (personId !== null) {
          const res = await fetchPersonTimeline(
            personId,
            undefined,
            "desc",
            PAGE_SIZE,
            offset,
            nextFolderId
          );
          const nextMatches = res.matches ?? [];
          setHasMore(Boolean(res.has_more));
          setPhotos((prev) => {
            if (!append) return nextMatches;
            const seen = new Set(prev.map((p) => p.photo_id));
            return [
              ...prev,
              ...nextMatches.filter((p) => !seen.has(p.photo_id)),
            ];
          });
        } else {
          const res = await fetchAllPhotos({
            limit: PAGE_SIZE,
            offset,
            order: "desc",
            sort: "date",
            folderId: nextFolderId,
          });
          setHasMore(res.has_more);
          setPhotos((prev) => {
            if (!append) return res.photos;
            const seen = new Set(prev.map((p) => p.photo_id));
            return [
              ...prev,
              ...res.photos.filter((p) => !seen.has(p.photo_id)),
            ];
          });
        }
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to load gallery photos"
        );
      } finally {
        loadingMoreRef.current = false;
        setLoading(false);
        setLoadingMore(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!open) return;
    void loadPage(folderId, selectedPersonId, 0, false);
  }, [folderId, loadPage, open, selectedPersonId]);

  useEffect(() => {
    if (!open || !hasMore) return;
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loading && !loadingMoreRef.current) {
          loadingMoreRef.current = true;
          void loadPage(folderId, selectedPersonId, photos.length, true);
        }
      },
      { rootMargin: "300px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [folderId, hasMore, loadPage, loading, open, photos.length, selectedPersonId]);

  const filteredFolders = useMemo(() => {
    const q = folderQuery.trim().toLowerCase();
    if (!q) return folders;
    return folders.filter((f) =>
      (f.display_name || f.folder_path).toLowerCase().includes(q)
    );
  }, [folderQuery, folders]);

  if (!open) return null;

  const existingSet = new Set(existingIds);

  const handlePhotoClick = (m: SearchMatch) => {
    const item = toStudioItem(m);
    if (mode === "replace") {
      onConfirmReplace(item);
      onClose();
      return;
    }
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(item.photo_id)) {
        next.delete(item.photo_id);
      } else {
        if (next.size >= maxSelect) {
          toast.info(`Maximum ${maxSelect} photos for this mode.`);
          return prev;
        }
        next.set(item.photo_id, item);
      }
      return next;
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2.5 sm:p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#141416] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              {mode === "replace"
                ? "Replace Photo in Slot"
                : `Pick Photos from Gallery (up to ${maxSelect})`}
            </h2>
            <p className="text-[11px] text-zinc-400">
              {mode === "replace"
                ? "Click any photo below to swap it into the selected slot"
                : `${selectedMap.size} selected`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {mode === "pick" && (
              <button
                type="button"
                disabled={selectedMap.size === 0}
                onClick={() => {
                  onConfirmPick(Array.from(selectedMap.values()));
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" />
                Add {selectedMap.size > 0 ? selectedMap.size : ""} Photos
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[220px_1fr]">
          {/* Folder Sidebar */}
          <aside className="flex min-h-0 flex-col gap-2 overflow-hidden border-b border-white/[0.06] bg-zinc-950/60 p-3 md:border-b-0 md:border-r">
            <div className="flex shrink-0 items-center gap-2 rounded-xl border border-white/[0.07] bg-zinc-900/70 px-2.5 py-1.5">
              <Search className="h-3.5 w-3.5 text-zinc-500" />
              <input
                type="text"
                value={folderQuery}
                onChange={(e) => setFolderQuery(e.target.value)}
                placeholder="Filter folders..."
                className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              />
            </div>
            <div className="flex max-h-36 min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pr-1 md:max-h-none">
              {albums.length > 0 && onSelectAlbum && (
                <div className="mb-2 flex shrink-0 flex-col gap-0.5 border-b border-white/[0.06] pb-2">
                  <span className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Load Album
                  </span>
                  {albums
                    .filter(
                      (a) =>
                        !folderQuery.trim() ||
                        a.title
                          .toLowerCase()
                          .includes(folderQuery.trim().toLowerCase())
                    )
                    .map((a) => (
                      <button
                        key={`alb-${a.id}`}
                        type="button"
                        onClick={() => {
                          onSelectAlbum(a.id);
                          onClose();
                        }}
                        className="flex shrink-0 items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-zinc-300 transition hover:bg-emerald-500/10 hover:text-emerald-300"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <FolderHeart className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          <span className="truncate">{a.title}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                          {a.photo_count}
                        </span>
                      </button>
                    ))}
                </div>
              )}

              <span className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Folders
              </span>
              <button
                type="button"
                onClick={() => setFolderId(null)}
                className={`flex shrink-0 items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                  folderId === null
                    ? "bg-emerald-500/15 font-medium text-emerald-300"
                    : "text-zinc-300 hover:bg-white/[0.05]"
                }`}
              >
                <Folder className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span className="truncate">All Folders</span>
              </button>
              {filteredFolders.map((f) => {
                const label =
                  f.display_name ||
                  f.folder_path.split(/[/\\]/).pop() ||
                  f.folder_path;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFolderId(f.id)}
                    className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                      folderId === f.id
                        ? "bg-emerald-500/15 font-medium text-emerald-300"
                        : "text-zinc-300 hover:bg-white/[0.05]"
                    }`}
                  >
                    <span className="truncate">{label}</span>
                    <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                      {f.photo_count}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Saved Faces Row + Photo Grid */}
          <div className="flex min-h-0 flex-col overflow-hidden p-3.5">
            {people.length > 0 && (
              <div className="mb-3 shrink-0 border-b border-white/[0.06] pb-2.5">
                <div className="mb-1.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Saved Faces
                    </span>
                    {selectedPersonId !== null && (
                      <button
                        type="button"
                        onClick={() => setSelectedPersonId(null)}
                        className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300 hover:bg-emerald-500/25"
                      >
                        Show All Photos
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Scroll saved faces left"
                      onClick={() =>
                        facesStripRef.current?.scrollBy({
                          left: -280,
                          behavior: "smooth",
                        })
                      }
                      className="rounded-lg border border-white/[0.08] bg-zinc-900 p-1 text-zinc-400 hover:text-zinc-100"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Scroll saved faces right"
                      onClick={() =>
                        facesStripRef.current?.scrollBy({
                          left: 280,
                          behavior: "smooth",
                        })
                      }
                      className="rounded-lg border border-white/[0.08] bg-zinc-900 p-1 text-zinc-400 hover:text-zinc-100"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div
                  ref={facesStripRef}
                  className="flex gap-2.5 overflow-x-auto pb-1"
                >
                  {people.map((person) => {
                    const active = selectedPersonId === person.id;
                    return (
                      <button
                        key={person.id}
                        type="button"
                        onClick={() =>
                          setSelectedPersonId((prev) =>
                            prev === person.id ? null : person.id
                          )
                        }
                        className={`flex w-[calc((100%-2.5rem)/5)] min-w-[112px] shrink-0 flex-col items-center gap-1 rounded-xl border p-1.5 transition ${
                          active
                            ? "border-emerald-400 bg-emerald-500/15 ring-1 ring-emerald-400/50"
                            : "border-white/[0.08] bg-zinc-900/60 hover:border-white/25"
                        }`}
                      >
                        <div className="h-11 w-11 overflow-hidden rounded-full border border-white/10 bg-zinc-800">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={personAvatarUrl(person.id, person.updated_at)}
                            alt={person.name}
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <span className="w-full truncate text-center text-[11px] font-medium text-zinc-200">
                          {person.name}
                        </span>
                        <span className="text-[10px] text-zinc-500">
                          {person.photo_count} photos
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              {loading ? (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-5">
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
                  <div
                    key={i}
                    className="aspect-square animate-pulse rounded-xl bg-zinc-900"
                  />
                ))}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-5">
                  {photos.map((m) => {
                    const selected = selectedMap.has(m.photo_id);
                    const alreadyIn = existingSet.has(m.photo_id);
                    return (
                      <button
                        key={m.photo_id}
                        type="button"
                        onClick={() => handlePhotoClick(m)}
                        className={`group relative aspect-square overflow-hidden rounded-xl border transition ${
                          selected
                            ? "border-emerald-400 ring-2 ring-emerald-400/50"
                            : "border-white/[0.08] hover:border-white/30"
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={thumbnailUrl(m.photo_id)}
                          alt={m.filename}
                          loading="lazy"
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                        />
                        {selected && (
                          <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 shadow">
                            <Check className="h-3.5 w-3.5 stroke-[3]" />
                          </span>
                        )}
                        {alreadyIn && !selected && mode === "pick" && (
                          <span className="absolute bottom-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] text-zinc-300">
                            In Studio
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {hasMore && (
                  <div
                    ref={sentinelRef}
                    className="flex items-center justify-center py-4 text-xs text-zinc-400"
                  >
                    {loadingMore && (
                      <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                    )}
                  </div>
                )}
              </>
            )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
