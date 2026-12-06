"use client";

import { useEffect, useMemo, useState, type JSX } from "react";
import { motion } from "framer-motion";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Check,
  Columns3,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  ImageIcon,
  LayoutGrid,
  Rows3,
  Star,
} from "lucide-react";
import { PhotoTimelineView } from "@/components/PhotoTimelineView";
import { fullImageUrl, revealInFinder, thumbnailUrl } from "@/lib/api";
import { getFaceColor } from "@/lib/face-colors";
import type { ResultsGridProps, ViewMode } from "@/types/components";
import type { SearchMatch } from "@/types/face-search";

function toEpochMs(ts: string | null | undefined): number {
  if (!ts) return 0;
  const ms = Date.parse(ts);
  return Number.isNaN(ms) ? 0 : ms;
}

function formatPhotoDate(ts: string | null | undefined): string {
  const ms = toEpochMs(ts);
  if (!ms) return "Unknown date";
  return new Date(ms).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ResultsGrid({
  matches,
  hasSearched,
  isSearching = false,
  totalIndexedFaces,
  searchMs,
  isMultiFace,
  sortBy,
  sortOrder,
  onSortChange,
  onSelectMatch,
  showFavoriteToggle = false,
  onToggleFavorite,
  selectable = false,
  selectedIds,
  onToggleSelect,
  onToggleSelectGroup,
}: ResultsGridProps): JSX.Element {
  const [showBoxes, setShowBoxes] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>("timeline");
  const [columnCount, setColumnCount] = useState(4);
  const selectionActive = Boolean(selectable && selectedIds && selectedIds.size > 0);

  useEffect(() => {
    function updateColumns() {
      const w = window.innerWidth;
      if (w >= 1536) setColumnCount(5);
      else if (w >= 1280) setColumnCount(4);
      else if (w >= 768) setColumnCount(3);
      else setColumnCount(2);
    }
    updateColumns();
    window.addEventListener("resize", updateColumns);
    return () => window.removeEventListener("resize", updateColumns);
  }, []);

  const sortedMatches = useMemo(() => {
    const copy = [...matches];
    const dir = sortOrder === "asc" ? 1 : -1;
    copy.sort((a, b) => {
      if (sortBy === "similarity") {
        const diff = (a.similarity - b.similarity) * dir;
        return diff !== 0
          ? diff
          : toEpochMs(b.taken_at) - toEpochMs(a.taken_at);
      }
      const diff = (toEpochMs(a.taken_at) - toEpochMs(b.taken_at)) * dir;
      if (diff !== 0) return diff;
      return a.filename.localeCompare(b.filename) * dir;
    });
    return copy;
  }, [matches, sortBy, sortOrder]);

  // Distribute items left-to-right into balanced columns so visual order matches sort order
  const masonryColumns = useMemo(() => {
    const cols: SearchMatch[][] = Array.from({ length: columnCount }, () => []);
    const heights = new Array<number>(columnCount).fill(0);

    for (const item of sortedMatches) {
      let shortestIdx = 0;
      for (let i = 1; i < columnCount; i++) {
        if (heights[i] < heights[shortestIdx]) {
          shortestIdx = i;
        }
      }
      cols[shortestIdx].push(item);
      const aspect = item.width > 0 ? item.height / item.width : 1;
      heights[shortestIdx] += aspect;
    }
    return cols;
  }, [sortedMatches, columnCount]);

  function getDownloadFilename(filename: string) {
    return /\.(heic|heif|dng)$/i.test(filename)
      ? filename.replace(/\.(heic|heif|dng)$/i, ".jpg")
      : filename;
  }

  const orderLabel =
    sortBy === "date"
      ? sortOrder === "desc"
        ? "Newest ↓"
        : "Oldest ↑"
      : sortOrder === "desc"
        ? "High ↓"
        : "Low ↑";

  return (
    <section
      className={`flex flex-1 flex-col rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5 shadow-xl shadow-black/20 ${
        hasSearched || isSearching ? "min-h-[580px]" : ""
      }`}
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
        <div>
          <h2 className="text-base font-semibold text-zinc-100">
            Matching Photos
          </h2>
          <p className="text-xs text-zinc-400">
            {hasSearched
              ? `Searched ${totalIndexedFaces.toLocaleString()} faces${
                  searchMs !== null ? ` in ${searchMs.toFixed(1)} ms` : ""
                } · Sorted by ${sortBy} (${sortOrder})`
              : "Upload a reference portrait above to search"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${
              hasSearched
                ? "border-emerald-800/70 bg-emerald-950/60 text-emerald-300"
                : "border-white/[0.08] bg-zinc-950/80 text-zinc-400"
            }`}
          >
            {hasSearched
              ? `${sortedMatches.length} ${sortedMatches.length === 1 ? "photo" : "photos"} matched`
              : "0 photos"}
          </span>

          {/* Unified Sort, Layout & Face Boxes Toolbar */}
          <div className="inline-flex flex-wrap items-center rounded-xl border border-white/[0.08] bg-zinc-950/80 p-1">
            <button
              type="button"
              onClick={() => onSortChange("date", sortOrder)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                sortBy === "date"
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Date
            </button>
            <button
              type="button"
              onClick={() => onSortChange("similarity", sortOrder)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                sortBy === "similarity"
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Similarity
            </button>
            <button
              type="button"
              onClick={() =>
                onSortChange(sortBy, sortOrder === "desc" ? "asc" : "desc")
              }
              title={`Toggle sort direction (currently ${sortOrder.toUpperCase()})`}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-zinc-800"
            >
              {sortOrder === "desc" ? (
                <ArrowDownWideNarrow className="h-3.5 w-3.5" />
              ) : (
                <ArrowUpNarrowWide className="h-3.5 w-3.5" />
              )}
              <span>{orderLabel}</span>
            </button>

            <span className="mx-1 h-4 w-px bg-white/[0.08]" />

            <button
              type="button"
              onClick={() => setViewMode("timeline")}
              title="Google Photos Timeline View"
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                viewMode === "timeline"
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Rows3 className="h-3.5 w-3.5" />
              Timeline
            </button>
            <button
              type="button"
              onClick={() => setViewMode("masonry")}
              title="Pinterest Masonry View"
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                viewMode === "masonry"
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Columns3 className="h-3.5 w-3.5" />
              Masonry
            </button>
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              title="Uniform Grid View"
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                viewMode === "grid"
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Grid
            </button>

            <span className="mx-1 h-4 w-px bg-white/[0.08]" />

            <button
              type="button"
              onClick={() => setShowBoxes((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition hover:bg-zinc-800 ${
                showBoxes ? "text-zinc-200" : "text-zinc-400"
              }`}
            >
              {showBoxes ? (
                <Eye className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <EyeOff className="h-3.5 w-3.5 text-zinc-500" />
              )}
              <span>{showBoxes ? "Face Boxes" : "Boxes Hidden"}</span>
            </button>
          </div>
        </div>
      </div>

      {isSearching ? (
        viewMode === "timeline" ? (
          <div className="space-y-7">
            {[
              ["flex-[1.3]", "flex-[0.8]", "flex-[1.5]", "flex-[1.1]"],
              ["flex-[0.9]", "flex-[1.4]", "flex-[1.0]", "flex-[1.3]"],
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
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0 }}
                animate={{ opacity: [0.4, 0.75, 0.4] }}
                transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.06 }}
                className="aspect-[3/4] rounded-2xl border border-white/[0.05] bg-zinc-900/80"
              />
            ))}
          </div>
        )
      ) : !hasSearched ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-zinc-950/40 py-6 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-900 ring-1 ring-white/[0.08]">
            <ImageIcon className="h-6 w-6 text-zinc-500" />
          </div>
          <p className="text-sm font-medium text-zinc-300">
            Ready to find someone
          </p>
          <p className="mt-1 max-w-sm text-xs text-zinc-500">
            Drop a reference photo above and tune the similarity threshold to
            explore matching moments.
          </p>
        </div>
      ) : sortedMatches.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-zinc-950/40 py-20 text-center">
          <p className="text-sm font-medium text-zinc-300">
            No matches above this threshold
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Try switching to the Balanced (0.40) preset or lowering the slider.
          </p>
        </div>
      ) : viewMode === "timeline" ? (
        <PhotoTimelineView
          matches={sortedMatches}
          groupByDate={sortBy === "date"}
          showBoxes={showBoxes}
          isMultiFace={isMultiFace}
          showFavoriteToggle={showFavoriteToggle}
          onToggleFavorite={onToggleFavorite}
          selectable={selectable}
          selectedIds={selectedIds}
          onToggleSelect={onToggleSelect}
          onToggleSelectGroup={onToggleSelectGroup}
          onSelectMatch={(match) => onSelectMatch(match, sortedMatches)}
        />
      ) : viewMode === "masonry" ? (
        <div className="grid grid-cols-2 items-start gap-4 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {masonryColumns.map((colItems, colIdx) => (
            <div key={colIdx} className="flex flex-col gap-4">
              {colItems.map((match, idx) => {
                const isSelected = Boolean(
                  selectable && selectedIds?.has(match.photo_id)
                );
                const isFav = Boolean(match.is_favorite);
                const faceBoxes =
                  match.matched_faces && match.matched_faces.length > 0
                    ? match.matched_faces
                    : [
                        {
                          ref_index: 0,
                          bbox: match.bbox,
                          similarity: match.similarity,
                        },
                      ];

                return (
                  <motion.div
                    key={match.photo_id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.22,
                      delay: Math.min((colIdx + idx) * 0.015, 0.2),
                    }}
                    onClick={() => {
                      if (selectionActive && selectable && onToggleSelect) {
                        onToggleSelect(match.photo_id);
                      } else {
                        onSelectMatch(match, sortedMatches);
                      }
                    }}
                    className={`group relative cursor-pointer overflow-hidden rounded-2xl border bg-zinc-950 transition ${
                      isSelected
                        ? "border-[#A8C7FA]/80 ring-1 ring-[#A8C7FA]/60"
                        : "border-white/[0.06] hover:border-emerald-500/60"
                    }`}
                  >
                    <div className="relative w-full">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={thumbnailUrl(match.photo_id)}
                        alt={match.filename}
                        loading="lazy"
                        className="block h-auto w-full transition duration-300 group-hover:scale-[1.02]"
                      />

                      {selectable && onToggleSelect && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSelect(match.photo_id);
                          }}
                          aria-label={
                            isSelected ? "Deselect photo" : "Select photo"
                          }
                          className="absolute left-2 top-2 z-10 flex h-6 w-6 items-center justify-center"
                        >
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded-full transition ${
                              isSelected
                                ? "bg-[#A8C7FA] text-[#041E49] opacity-100 shadow-md"
                                : selectionActive
                                  ? "bg-black/50 text-white/80 opacity-100 ring-1 ring-white/55 hover:bg-black/75"
                                  : "bg-black/45 text-white/80 opacity-0 ring-1 ring-white/55 hover:bg-black/75 group-hover:opacity-100"
                            }`}
                          >
                            <Check className="h-2.5 w-2.5 stroke-[3]" />
                          </span>
                        </button>
                      )}

                      {showFavoriteToggle && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavorite?.(match.photo_id, !isFav);
                          }}
                          title={
                            isFav
                              ? "Remove from Favorites"
                              : "Mark as Favorite"
                          }
                          aria-label={
                            isFav
                              ? "Remove from Favorites"
                              : "Mark as Favorite"
                          }
                          className={`absolute right-2 top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full transition ${
                            isFav
                              ? "opacity-100 hover:scale-110"
                              : "opacity-0 hover:scale-110 group-hover:opacity-100"
                          }`}
                        >
                          <Star
                            className={`h-4 w-4 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] ${
                              isFav
                                ? "fill-white text-white"
                                : "text-white/90"
                            }`}
                          />
                        </button>
                      )}

                      {showBoxes &&
                        faceBoxes.map((mf, bIdx) => {
                          const [x1, y1, x2, y2] = mf.bbox;
                          const left = (x1 / match.width) * 100;
                          const top = (y1 / match.height) * 100;
                          const width = ((x2 - x1) / match.width) * 100;
                          const height = ((y2 - y1) / match.height) * 100;
                          const color = getFaceColor(mf.ref_index, isMultiFace);
                          return (
                            <div
                              key={bIdx}
                              className="pointer-events-none absolute rounded-md border-2 shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
                              style={{
                                left: `${left}%`,
                                top: `${top}%`,
                                width: `${width}%`,
                                height: `${height}%`,
                                borderColor: color.hex,
                              }}
                            />
                          );
                        })}

                      <span
                        className={`absolute top-2.5 rounded-full bg-zinc-950/80 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-300 ring-1 ring-white/10 backdrop-blur-md ${
                          showFavoriteToggle ? "right-9" : "right-2.5"
                        }`}
                      >
                        {(match.similarity * 100).toFixed(0)}%
                      </span>

                      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-3 pt-10 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-zinc-100">
                            {match.filename}
                          </p>
                          <p className="text-[10px] text-zinc-300">
                            {formatPhotoDate(match.taken_at)} · cos{" "}
                            {match.similarity.toFixed(3)}
                          </p>
                        </div>
                        <div
                          className="flex shrink-0 items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            title="Open in Finder"
                            onClick={() => revealInFinder(match.photo_id)}
                            className="rounded-lg bg-zinc-900/90 p-1.5 text-zinc-200 ring-1 ring-white/10 transition hover:bg-sky-500 hover:text-zinc-950"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                          </button>
                          <a
                            href={fullImageUrl(match.photo_id)}
                            download={getDownloadFilename(match.filename)}
                            title="Download Photo"
                            className="rounded-lg bg-zinc-900/90 p-1.5 text-zinc-200 ring-1 ring-white/10 transition hover:bg-emerald-500 hover:text-zinc-950"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {sortedMatches.map((match) => {
            const isSelected = Boolean(
              selectable && selectedIds?.has(match.photo_id)
            );
            const isFav = Boolean(match.is_favorite);
            const faceBoxes =
              match.matched_faces && match.matched_faces.length > 0
                ? match.matched_faces
                : [
                    {
                      ref_index: 0,
                      bbox: match.bbox,
                      similarity: match.similarity,
                    },
                  ];

            return (
              <div
                key={match.photo_id}
                onClick={() => {
                  if (selectionActive && selectable && onToggleSelect) {
                    onToggleSelect(match.photo_id);
                  } else {
                    onSelectMatch(match, sortedMatches);
                  }
                }}
                className={`group cursor-pointer overflow-hidden rounded-2xl border bg-zinc-950 text-left transition ${
                  isSelected
                    ? "border-[#A8C7FA]/80 ring-1 ring-[#A8C7FA]/60"
                    : "border-white/[0.06] hover:border-emerald-500/60"
                }`}
              >
                <div className="relative aspect-square w-full overflow-hidden bg-zinc-900">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={thumbnailUrl(match.photo_id)}
                    alt={match.filename}
                    loading="lazy"
                    className="h-full w-full object-contain transition duration-300 group-hover:scale-[1.03]"
                  />

                  {selectable && onToggleSelect && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSelect(match.photo_id);
                      }}
                      aria-label={
                        isSelected ? "Deselect photo" : "Select photo"
                      }
                      className="absolute left-2 top-2 z-10 flex h-6 w-6 items-center justify-center"
                    >
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded-full transition ${
                          isSelected
                            ? "bg-[#A8C7FA] text-[#041E49] opacity-100 shadow-md"
                            : selectionActive
                              ? "bg-black/50 text-white/80 opacity-100 ring-1 ring-white/55 hover:bg-black/75"
                              : "bg-black/45 text-white/80 opacity-0 ring-1 ring-white/55 hover:bg-black/75 group-hover:opacity-100"
                        }`}
                      >
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    </button>
                  )}

                  {showFavoriteToggle && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite?.(match.photo_id, !isFav);
                      }}
                      title={
                        isFav ? "Remove from Favorites" : "Mark as Favorite"
                      }
                      aria-label={
                        isFav ? "Remove from Favorites" : "Mark as Favorite"
                      }
                      className={`absolute right-2 top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full transition ${
                        isFav
                          ? "opacity-100 hover:scale-110"
                          : "opacity-0 hover:scale-110 group-hover:opacity-100"
                      }`}
                    >
                      <Star
                        className={`h-4 w-4 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] ${
                          isFav ? "fill-white text-white" : "text-white/90"
                        }`}
                      />
                    </button>
                  )}

                  {showBoxes &&
                    faceBoxes.map((mf, bIdx) => {
                      const [x1, y1, x2, y2] = mf.bbox;
                      const left = (x1 / match.width) * 100;
                      const top = (y1 / match.height) * 100;
                      const width = ((x2 - x1) / match.width) * 100;
                      const height = ((y2 - y1) / match.height) * 100;
                      const color = getFaceColor(mf.ref_index, isMultiFace);
                      return (
                        <div
                          key={bIdx}
                          className="pointer-events-none absolute rounded-md border-2 shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
                          style={{
                            left: `${left}%`,
                            top: `${top}%`,
                            width: `${width}%`,
                            height: `${height}%`,
                            borderColor: color.hex,
                          }}
                        />
                      );
                    })}
                  <span
                    className={`absolute top-2 rounded-full bg-zinc-950/80 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300 ring-1 ring-white/10 backdrop-blur-md ${
                      showFavoriteToggle ? "right-9" : "right-2"
                    }`}
                  >
                    {(match.similarity * 100).toFixed(0)}%
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 p-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-zinc-200">
                      {match.filename}
                    </p>
                    <p className="truncate text-[10px] text-zinc-400">
                      {formatPhotoDate(match.taken_at)} · cos{" "}
                      {match.similarity.toFixed(3)}
                    </p>
                  </div>
                  <div
                    className="flex shrink-0 items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      title="Open in Finder"
                      onClick={() => revealInFinder(match.photo_id)}
                      className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-sky-400"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                    </button>
                    <a
                      href={fullImageUrl(match.photo_id)}
                      download={getDownloadFilename(match.filename)}
                      title="Download Photo"
                      className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-emerald-400"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
