"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
} from "react";
import dynamic from "next/dynamic";
import { Check, ChevronDown, Folder, Loader2, MapPin, Users, X } from "lucide-react";
import { ConfirmDeleteModal } from "@/components/ConfirmDeleteModal";
import { PageTransition } from "@/components/PageTransition";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import { PhotoTimelineView } from "@/components/PhotoTimelineView";
import { SelectionDock } from "@/components/SelectionDock";
import { Sidebar } from "@/components/Sidebar";
import { usePhotoActions } from "@/hooks/usePhotoActions";
import {
  fetchPeople,
  fetchPlacesPhotos,
  fetchPlacesPoints,
  fetchStats,
} from "@/lib/api";
import type { PlacesClientProps, PlacesMapBounds } from "@/types/components";
import type {
  GeoPhotoPoint,
  LibraryStats,
  Person,
  SearchMatch,
  SyncedFolder,
} from "@/types/face-search";

const PlacesMapCanvas = dynamic(
  () => import("@/components/PlacesMapCanvas"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[420px] w-full items-center justify-center rounded-2xl border border-white/[0.08] bg-zinc-950/70 text-xs text-zinc-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-emerald-400" />
        Loading interactive map...
      </div>
    ),
  }
);

function getFolderLabel(folder: SyncedFolder): string {
  const custom = folder.display_name?.trim();
  if (custom) return custom;
  const cleaned = folder.folder_path.replace(/[/\\]+$/, "");
  const parts = cleaned.split(/[/\\]/);
  return parts[parts.length - 1] || folder.folder_path;
}

export function PlacesClient({
  initialStats = null,
  initialPeople = null,
  initialPoints = null,
}: PlacesClientProps): JSX.Element {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [people, setPeople] = useState<Person[]>(initialPeople ?? []);
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(null);
  const [selectedPersonId, setSelectedPersonId] = useState<number | null>(null);
  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [personMenuOpen, setPersonMenuOpen] = useState(false);

  const [points, setPoints] = useState<GeoPhotoPoint[]>(initialPoints ?? []);
  const [loadingPoints, setLoadingPoints] = useState(initialPoints === null);
  const [bounds, setBounds] = useState<PlacesMapBounds | null>(null);

  const [photos, setPhotos] = useState<SearchMatch[]>([]);
  const [totalInBounds, setTotalInBounds] = useState(0);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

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
      setTotalInBounds((t) => Math.max(0, t - deletedCount));
      const freshStats = await fetchStats().catch(() => null);
      if (freshStats) setStats(freshStats);
    },
  });

  const allSelected =
    photos.length > 0 && photos.every((p) => selectedIds.has(p.photo_id));
  const handleToggleSelectAll = useCallback(() => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(photos.map((p) => p.photo_id)));
    }
  }, [allSelected, photos, setSelectedIds]);

  const folderMenuRef = useRef<HTMLDivElement>(null);
  const personMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchStats().catch(() => null),
      initialPeople ? Promise.resolve(initialPeople) : fetchPeople().catch(() => []),
    ]).then(([s, p]) => {
      if (!active) return;
      if (s) setStats(s);
      if (p) setPeople(p);
    });
    return () => {
      active = false;
    };
  }, [initialPeople]);

  const skippedInitialPointsFetchRef = useRef(false);

  useEffect(() => {
    if (
      !skippedInitialPointsFetchRef.current &&
      initialPoints !== null &&
      selectedFolderId === null &&
      selectedPersonId === null
    ) {
      skippedInitialPointsFetchRef.current = true;
      return;
    }
    let active = true;
    setLoadingPoints(true);
    fetchPlacesPoints({
      folderId: selectedFolderId,
      personId: selectedPersonId,
    })
      .then((res) => {
        if (active) setPoints(res.points);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingPoints(false);
      });
    return () => {
      active = false;
    };
  }, [initialPoints, selectedFolderId, selectedPersonId]);

  useEffect(() => {
    if (!bounds) return;
    let active = true;
    const timer = window.setTimeout(() => {
      setLoadingPhotos(true);
      fetchPlacesPhotos({
        minLat: bounds.minLat,
        maxLat: bounds.maxLat,
        minLng: bounds.minLng,
        maxLng: bounds.maxLng,
        folderId: selectedFolderId,
        personId: selectedPersonId,
        limit: 100,
        offset: 0,
      })
        .then((res) => {
          if (!active) return;
          setPhotos(res.photos);
          setTotalInBounds(res.total);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoadingPhotos(false);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [bounds, selectedFolderId, selectedPersonId]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (
        folderMenuRef.current &&
        !folderMenuRef.current.contains(e.target as Node)
      ) {
        setFolderMenuOpen(false);
      }
      if (
        personMenuRef.current &&
        !personMenuRef.current.contains(e.target as Node)
      ) {
        setPersonMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  const handleSelectPhotoId = useCallback(
    (photoId: number) => {
      const idx = photos.findIndex((p) => p.photo_id === photoId);
      if (idx >= 0) setLightboxIndex(idx);
    },
    [photos]
  );

  const syncedFolders = useMemo(
    () => stats?.synced_folders ?? [],
    [stats?.synced_folders]
  );
  const selectedFolder = useMemo(
    () => syncedFolders.find((f) => f.id === selectedFolderId) ?? null,
    [syncedFolders, selectedFolderId]
  );
  const selectedPerson = useMemo(
    () => people.find((p) => p.id === selectedPersonId) ?? null,
    [people, selectedPersonId]
  );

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
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
              <div>
                <h1 className="text-base font-semibold text-zinc-100">Places</h1>
                <p className="text-xs text-zinc-400">
                  {loadingPoints
                    ? "Loading geotagged photos..."
                    : `${points.length.toLocaleString()} geotagged photos · ${totalInBounds.toLocaleString()} in current map area`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-800/70 bg-emerald-950/60 px-3 py-1 text-xs font-semibold text-emerald-300">
                  <MapPin className="h-3 w-3" />
                  {points.length.toLocaleString()} mapped
                </span>

                {syncedFolders.length > 1 && (
                  <div ref={folderMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setFolderMenuOpen((o) => !o);
                        setPersonMenuOpen(false);
                      }}
                      className="inline-flex max-w-[200px] items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
                    >
                      <Folder className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <span className="truncate">
                        {selectedFolder ? getFolderLabel(selectedFolder) : "All Folders"}
                      </span>
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                    </button>

                    {folderMenuOpen && (
                      <div className="absolute right-0 z-30 mt-2 max-h-72 w-64 overflow-y-auto rounded-2xl border border-white/[0.1] bg-[#141416]/95 p-1.5 shadow-2xl backdrop-blur-xl">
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
                          {selectedFolderId === null && <Check className="h-3.5 w-3.5" />}
                        </button>
                        {syncedFolders.map((f) => (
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
                    )}
                  </div>
                )}

                {people.length > 0 && (
                  <div ref={personMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setPersonMenuOpen((o) => !o);
                        setFolderMenuOpen(false);
                      }}
                      className="inline-flex max-w-[200px] items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
                    >
                      <Users className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <span className="truncate">
                        {selectedPerson ? selectedPerson.name : "All People"}
                      </span>
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                    </button>

                    {personMenuOpen && (
                      <div className="absolute right-0 z-30 mt-2 max-h-72 w-60 overflow-y-auto rounded-2xl border border-white/[0.1] bg-[#141416]/95 p-1.5 shadow-2xl backdrop-blur-xl">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPersonId(null);
                            setPersonMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs ${
                            selectedPersonId === null
                              ? "bg-emerald-500/15 font-medium text-emerald-300"
                              : "text-zinc-200 hover:bg-white/[0.05]"
                          }`}
                        >
                          <span>All People</span>
                          {selectedPersonId === null && <Check className="h-3.5 w-3.5" />}
                        </button>
                        {people.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setSelectedPersonId(p.id);
                              setPersonMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs ${
                              selectedPersonId === p.id
                                ? "bg-emerald-500/15 font-medium text-emerald-300"
                                : "text-zinc-200 hover:bg-white/[0.05]"
                            }`}
                          >
                            <span className="truncate">{p.name}</span>
                            <span className="font-mono text-[10px] text-zinc-400">
                              {p.photo_count.toLocaleString()}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <PlacesMapCanvas
              points={points}
              onBoundsChange={setBounds}
              onSelectPhotoId={handleSelectPhotoId}
            />

            <div className="mt-5">
              {error && (
                <p className="mb-3 rounded-xl border border-red-900/60 bg-red-950/40 px-4 py-2.5 text-xs text-red-300">
                  {error}
                </p>
              )}
              {notice && (
                <div className="mb-3 flex items-center justify-between rounded-xl border border-emerald-800/60 bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-200">
                  <span>{notice}</span>
                  <button type="button" onClick={() => setNotice(null)}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="mb-3 flex items-center justify-between text-xs text-zinc-400">
                <span>
                  {loadingPhotos
                    ? "Loading photos in map view..."
                    : `Showing ${photos.length.toLocaleString()} of ${totalInBounds.toLocaleString()} photos in visible area`}
                </span>
              </div>

              {photos.length > 0 ? (
                <PhotoTimelineView
                  matches={photos}
                  groupByDate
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
              ) : (
                !loadingPhotos && (
                  <div className="flex min-h-[160px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-zinc-950/40 py-8 text-center">
                    <MapPin className="mb-2 h-6 w-6 text-zinc-600" />
                    <p className="text-xs font-medium text-zinc-300">
                      No geotagged photos in this map area
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Zoom out or pan to a cluster to browse location photos.
                    </p>
                  </div>
                )
              )}
            </div>
          </section>
        </PageTransition>
      </main>

      <PhotoLightbox
        matches={photos}
        activeIndex={lightboxIndex}
        onSelectIndex={setLightboxIndex}
        showSimilarity={false}
      />

      <SelectionDock
        selectedCount={selectedCount}
        allSelected={allSelected}
        downloadingZip={downloadingZip}
        onToggleSelectAll={handleToggleSelectAll}
        onBulkFavorite={handleBulkFavorite}
        onBulkDownloadZip={handleBulkDownloadZip}
        onRequestDelete={() => setDeleteModalOpen(true)}
        onClearSelection={() => setSelectedIds(new Set())}
      />

      <ConfirmDeleteModal
        open={deleteModalOpen}
        title={`Delete ${selectedCount} ${selectedCount === 1 ? "photo" : "photos"}?`}
        description="Moves the selected photos to Trash (Bin) and removes them from the KwikPic index."
        warning="Offline external drive photos are skipped safely."
        confirmLabel={`Delete ${selectedCount} ${selectedCount === 1 ? "Photo" : "Photos"}`}
        isDeleting={isDeleting}
        onCancel={() => !isDeleting && setDeleteModalOpen(false)}
        onConfirm={handleConfirmBulkDelete}
      />
    </div>
  );
}
