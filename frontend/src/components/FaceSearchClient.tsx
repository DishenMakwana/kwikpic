"use client";

import { Suspense, useCallback, useEffect, useState, type JSX } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import { ConfirmDeleteModal } from "@/components/ConfirmDeleteModal";
import { PageTransition } from "@/components/PageTransition";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import { ReferenceUploader } from "@/components/ReferenceUploader";
import { ResultsGrid } from "@/components/ResultsGrid";
import { SelectionDock } from "@/components/SelectionDock";
import { Sidebar } from "@/components/Sidebar";
import { usePhotoActions } from "@/hooks/usePhotoActions";
import { fetchStats, getCachedStats, searchByFace } from "@/lib/api";
import type {
  FaceSearchClientProps,
  SortField,
  SortOrder,
} from "@/types/components";
import type {
  LibraryStats,
  ReferenceFace,
  SearchMatch,
} from "@/types/face-search";

function FaceSearchContent({
  initialStats = null,
}: FaceSearchClientProps): JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const sortParam = searchParams.get("sort");
  const orderParam = searchParams.get("order");
  const faceIdParam = searchParams.get("face_id");
  const initialFaceId =
    faceIdParam && /^\d+$/.test(faceIdParam) ? Number(faceIdParam) : null;
  const sortBy: SortField =
    sortParam === "similarity" || sortParam === "date" ? sortParam : "date";
  const sortOrder: SortOrder =
    orderParam === "asc" || orderParam === "desc" ? orderParam : "desc";

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [initialLoading, setInitialLoading] = useState(!initialStats);
  const [threshold, setThreshold] = useState(0.55);
  const [selectedFaceIndices, setSelectedFaceIndices] = useState<number[]>([0]);
  const [detectedFaces, setDetectedFaces] = useState<ReferenceFace[]>([]);
  const [refDimensions, setRefDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [totalIndexedFaces, setTotalIndexedFaces] = useState(0);
  const [searchMs, setSearchMs] = useState<number | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lightboxList, setLightboxList] = useState<SearchMatch[]>([]);
  const [activeMatchIndex, setActiveMatchIndex] = useState<number | null>(null);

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
    setError: setSearchError,
    setNotice,
  });

  // Ensure sort & order are visible in URL params
  useEffect(() => {
    if (!sortParam || !orderParam) {
      const params = new URLSearchParams(searchParams.toString());
      params.set("sort", sortBy);
      params.set("order", sortOrder);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    }
  }, [
    sortParam,
    orderParam,
    sortBy,
    sortOrder,
    pathname,
    router,
    searchParams,
  ]);

  const handleSortChange = useCallback(
    (nextSort: SortField, nextOrder: SortOrder) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("sort", nextSort);
      params.set("order", nextOrder);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const refreshStats = useCallback(async () => {
    const cached = getCachedStats();
    if (cached) {
      setStats(cached);
      setInitialLoading(false);
    }
    try {
      const data = await fetchStats();
      setStats(data);
    } catch {
      // Backend might still be booting
    } finally {
      setInitialLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshStats();
  }, [refreshStats]);

  const handleSearch = useCallback(
    async (
      file: File,
      faceIndices: number[],
      currentThreshold: number,
      faceId?: number | null
    ) => {
      setIsSearching(true);
      setSearchError(null);
      try {
        const res = await searchByFace(
          file,
          currentThreshold,
          faceIndices,
          faceId
        );
        setMatches(res.matches);
        setTotalIndexedFaces(res.total_indexed_faces);
        setSearchMs(typeof res.search_ms === "number" ? res.search_ms : null);
        setDetectedFaces(res.reference.faces);
        setRefDimensions({
          width: res.reference.width,
          height: res.reference.height,
        });
        setSelectedFaceIndices(
          res.selected_face_indices ?? [res.selected_face_index]
        );
        setHasSearched(true);
      } catch (err) {
        setSearchError(
          err instanceof Error ? err.message : "Face search failed"
        );
      } finally {
        setIsSearching(false);
      }
    },
    []
  );

  function handleClearReference() {
    setMatches([]);
    setTotalIndexedFaces(0);
    setSearchMs(null);
    setDetectedFaces([]);
    setRefDimensions(null);
    setSelectedFaceIndices([0]);
    setHasSearched(false);
    setSearchError(null);
  }

  function handleSelectMatch(match: SearchMatch, sortedList: SearchMatch[]) {
    const idx = sortedList.findIndex((m) => m.photo_id === match.photo_id);
    setLightboxList(sortedList);
    setActiveMatchIndex(idx >= 0 ? idx : 0);
  }

  if (initialLoading) {
    return <FaceSearchPageSkeleton />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100 lg:flex-row">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        stats={stats}
      />

      <main className="flex min-w-0 flex-1 flex-col p-5 sm:p-7 lg:p-8">
        <PageTransition className="flex w-full flex-1 flex-col gap-6">
          <ReferenceUploader
            threshold={threshold}
            onThresholdChange={setThreshold}
            selectedFaceIndices={selectedFaceIndices}
            onSelectFaceIndices={setSelectedFaceIndices}
            detectedFaces={detectedFaces}
            refDimensions={refDimensions}
            isSearching={isSearching}
            onSearch={handleSearch}
            onClear={handleClearReference}
            initialFaceId={initialFaceId}
          />

          {searchError && (
            <div className="rounded-xl border border-red-900/60 bg-red-950/40 px-4 py-3 text-sm text-red-300">
              {searchError}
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

          <ResultsGrid
            matches={matches}
            hasSearched={hasSearched}
            isSearching={isSearching}
            totalIndexedFaces={totalIndexedFaces}
            searchMs={searchMs}
            isMultiFace={detectedFaces.length > 1}
            sortBy={sortBy}
            sortOrder={sortOrder}
            onSortChange={handleSortChange}
            onSelectMatch={handleSelectMatch}
            showFavoriteToggle
            onToggleFavorite={(photoId, nextFav) =>
              void handleToggleFavorite(photoId, nextFav)
            }
            selectable
            selectedIds={selectedIds}
            onToggleSelect={handleToggleSelect}
            onToggleSelectGroup={handleToggleSelectGroup}
          />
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
        matches={lightboxList}
        activeIndex={activeMatchIndex}
        onSelectIndex={setActiveMatchIndex}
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

function FaceSearchPageSkeleton(): JSX.Element {
  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100 lg:flex-row">
      <div className="hidden w-[252px] shrink-0 border-r border-white/[0.08] bg-[#111214] p-4 lg:block">
        <div className="mb-6 flex items-center gap-3">
          <div className="h-10 w-10 animate-pulse rounded-xl bg-zinc-800" />
          <div className="space-y-1.5">
            <div className="h-4 w-20 animate-pulse rounded bg-zinc-800" />
            <div className="h-3 w-16 animate-pulse rounded bg-zinc-800/70" />
          </div>
        </div>
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-10 animate-pulse rounded-xl bg-zinc-900/90"
            />
          ))}
        </div>
      </div>
      <main className="flex min-w-0 flex-1 flex-col p-5 sm:p-7 lg:p-8">
        <div className="flex w-full flex-1 flex-col gap-6">
          <div className="h-[246px] animate-pulse rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-5" />
          <div className="flex-1 animate-pulse rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5" />
        </div>
      </main>
    </div>
  );
}

export function FaceSearchClient({
  initialStats = null,
}: FaceSearchClientProps): JSX.Element {
  return (
    <Suspense fallback={<FaceSearchPageSkeleton />}>
      <FaceSearchContent initialStats={initialStats} />
    </Suspense>
  );
}
