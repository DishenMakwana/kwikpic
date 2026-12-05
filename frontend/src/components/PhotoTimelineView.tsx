"use client";

import {
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
} from "react";
import { Check, Download, FolderOpen, Star } from "lucide-react";
import { fullImageUrl, revealInFinder, thumbnailUrl } from "@/lib/api";
import { getFaceColor } from "@/lib/face-colors";
import type {
  DateGroup,
  JustifiedRow,
  PhotoTimelineViewProps,
} from "@/types/components";
import type { SearchMatch } from "@/types/face-search";

const GAP_PX = 4;

function formatDateHeading(iso: string | null): { key: string; label: string } {
  if (!iso) {
    return { key: "unknown", label: "Unknown Date" };
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return { key: "unknown", label: "Unknown Date" };
  }
  const year = date.getFullYear();
  const key = `${year}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
  const label = date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return { key, label };
}

function getDownloadFilename(filename: string): string {
  return /\.(heic|heif|dng)$/i.test(filename)
    ? filename.replace(/\.(heic|heif|dng)$/i, ".jpg")
    : filename;
}

function buildJustifiedRows(
  items: { match: SearchMatch; globalIndex: number }[],
  containerWidth: number,
  targetHeight: number
): JustifiedRow[] {
  if (items.length === 0) return [];
  const safeWidth = Math.max(containerWidth, 320);
  const rows: JustifiedRow[] = [];

  let current: { match: SearchMatch; globalIndex: number; ratio: number }[] =
    [];
  let ratioSum = 0;

  for (const item of items) {
    const rawRatio =
      item.match.width > 0 && item.match.height > 0
        ? item.match.width / item.match.height
        : 1;
    const ratio = Math.max(0.5, Math.min(rawRatio, 2.2));
    current.push({ ...item, ratio });
    ratioSum += ratio;

    const totalGap = Math.max(0, current.length - 1) * GAP_PX;
    const projectedWidth = ratioSum * targetHeight + totalGap;

    if (projectedWidth >= safeWidth) {
      const exactHeight = (safeWidth - totalGap) / ratioSum;
      rows.push({
        height: exactHeight,
        items: current.map((c) => ({
          match: c.match,
          globalIndex: c.globalIndex,
          width: exactHeight * c.ratio,
        })),
      });
      current = [];
      ratioSum = 0;
    }
  }

  if (current.length > 0) {
    const totalGap = Math.max(0, current.length - 1) * GAP_PX;
    const projectedWidth = ratioSum * targetHeight + totalGap;
    const fillRatio = projectedWidth / safeWidth;
    // If the final row is at least 72% full, justify it edge-to-edge; otherwise keep targetHeight
    const rowHeight =
      fillRatio >= 0.72 ? (safeWidth - totalGap) / ratioSum : targetHeight;
    rows.push({
      height: rowHeight,
      items: current.map((c) => ({
        match: c.match,
        globalIndex: c.globalIndex,
        width: rowHeight * c.ratio,
      })),
    });
  }

  return rows;
}

export function PhotoTimelineView({
  matches,
  groupByDate = true,
  showBoxes = false,
  isMultiFace = false,
  showSimilarity = true,
  showFavoriteToggle = false,
  onToggleFavorite,
  selectable = false,
  selectedIds,
  onToggleSelect,
  onToggleSelectGroup,
  onSelectMatch,
}: PhotoTimelineViewProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(1100);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (el.clientWidth > 0) {
      setContainerWidth(el.clientWidth);
    }

    let rafId = 0;
    const observer = new ResizeObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (el.clientWidth > 0) {
          startTransition(() => {
            setContainerWidth(el.clientWidth);
          });
        }
      });
    });
    observer.observe(el);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  const targetHeight = containerWidth < 640 ? 170 : 205;

  const groups = useMemo<DateGroup[]>(() => {
    if (!groupByDate) {
      return [
        {
          key: "all",
          label: "",
          items: matches.map((match, globalIndex) => ({ match, globalIndex })),
        },
      ];
    }

    const result: DateGroup[] = [];
    const byKey = new Map<string, DateGroup>();
    matches.forEach((match, idx) => {
      const { key, label } = formatDateHeading(match.taken_at);
      let group = byKey.get(key);
      if (!group) {
        group = { key, label, items: [] };
        byKey.set(key, group);
        result.push(group);
      }
      group.items.push({ match, globalIndex: idx });
    });
    return result;
  }, [matches, groupByDate]);

  const selectionActive = Boolean(selectable && selectedIds && selectedIds.size > 0);

  return (
    <div ref={containerRef} className="space-y-7">
      {groups.map((group) => {
        const rows = buildJustifiedRows(
          group.items,
          containerWidth,
          targetHeight
        );
        const groupPhotoIds = group.items.map((item) => item.match.photo_id);
        const allGroupSelected =
          selectable &&
          selectedIds &&
          groupPhotoIds.length > 0 &&
          groupPhotoIds.every((id) => selectedIds.has(id));

        return (
          <section key={group.key} className="group/date space-y-2.5">
            {groupByDate && (
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {selectable && onToggleSelectGroup && (
                    <button
                      type="button"
                      onClick={() => onToggleSelectGroup(groupPhotoIds)}
                      aria-label={
                        allGroupSelected
                          ? `Deselect all photos from ${group.label}`
                          : `Select all photos from ${group.label}`
                      }
                      title={
                        allGroupSelected
                          ? "Deselect date group"
                          : "Select all in date group"
                      }
                      className={`flex h-5 w-5 items-center justify-center rounded-full transition ${
                        allGroupSelected
                          ? "bg-[#A8C7FA] text-[#041E49] opacity-100 shadow-sm"
                          : selectionActive
                            ? "bg-zinc-700/80 text-zinc-300 opacity-100 hover:bg-zinc-600"
                            : "bg-zinc-800 text-zinc-400 opacity-0 hover:bg-zinc-700 hover:text-zinc-100 group-hover/date:opacity-100"
                      }`}
                    >
                      <Check className="h-3 w-3 stroke-[3]" />
                    </button>
                  )}
                  <h3 className="text-sm font-medium text-zinc-200">
                    {group.label}
                  </h3>
                </div>
                <span className="text-[11px] text-zinc-500">
                  {group.items.length}{" "}
                  {group.items.length === 1 ? "photo" : "photos"}
                </span>
              </div>
            )}

            <div className="flex flex-col gap-1">
              {rows.map((row, rIdx) => (
                <div key={rIdx} className="flex items-stretch gap-1">
                  {row.items.map(({ match, globalIndex, width }) => {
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
                          if (selectionActive && onToggleSelect) {
                            onToggleSelect(match.photo_id);
                          } else {
                            onSelectMatch(match, globalIndex);
                          }
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            if (selectionActive && onToggleSelect) {
                              onToggleSelect(match.photo_id);
                            } else {
                              onSelectMatch(match, globalIndex);
                            }
                          }
                        }}
                        style={{
                          width: `${width}px`,
                          height: `${row.height}px`,
                        }}
                        className={`group relative shrink-0 cursor-pointer overflow-hidden text-left transition-[width,height,padding,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] animate-[photoTileIn_260ms_cubic-bezier(0.22,1,0.36,1)] focus:outline-none ${
                          isSelected
                            ? "bg-zinc-900 p-1.5 ring-1 ring-inset ring-[#A8C7FA]/80"
                            : "bg-zinc-900"
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={thumbnailUrl(match.photo_id)}
                          alt={match.filename}
                          loading="lazy"
                          className={`h-full w-full object-cover transition duration-300 ${
                            isSelected
                              ? "rounded-sm"
                              : "group-hover:scale-[1.03]"
                          }`}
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
                            className={`absolute left-2 top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full transition ${
                              isSelected
                                ? "bg-[#A8C7FA] text-[#041E49] opacity-100 shadow-md"
                                : selectionActive
                                  ? "bg-black/50 text-white/80 opacity-100 ring-1 ring-white/55 hover:bg-black/75"
                                  : "bg-black/45 text-white/80 opacity-0 ring-1 ring-white/55 hover:bg-black/75 group-hover:opacity-100"
                            }`}
                          >
                            <Check className="h-3.5 w-3.5 stroke-[3]" />
                          </button>
                        )}

                        {showBoxes &&
                          match.width > 0 &&
                          match.height > 0 &&
                          faceBoxes.map((mf, bIdx) => {
                            const [x1, y1, x2, y2] = mf.bbox;
                            const left = (x1 / match.width) * 100;
                            const top = (y1 / match.height) * 100;
                            const boxWidth = ((x2 - x1) / match.width) * 100;
                            const boxHeight = ((y2 - y1) / match.height) * 100;
                            const color = getFaceColor(
                              mf.ref_index,
                              isMultiFace
                            );
                            return (
                              <div
                                key={bIdx}
                                className="pointer-events-none absolute rounded-sm border-2 shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
                                style={{
                                  left: `${left}%`,
                                  top: `${top}%`,
                                  width: `${boxWidth}%`,
                                  height: `${boxHeight}%`,
                                  borderColor: color.hex,
                                }}
                              />
                            );
                          })}

                        {showSimilarity && (
                          <span className="pointer-events-none absolute right-2.5 top-2 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-300 opacity-0 transition group-hover:opacity-100">
                            {Math.round(match.similarity * 100)}%
                          </span>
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

                        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-2.5 py-2 opacity-0 transition group-hover:opacity-100">
                          <span className="truncate text-[11px] font-medium text-white">
                            {match.filename}
                          </span>
                          <div className="pointer-events-auto flex shrink-0 items-center gap-1">
                            <a
                              href={fullImageUrl(match.photo_id)}
                              download={getDownloadFilename(match.filename)}
                              onClick={(e) => e.stopPropagation()}
                              title="Download"
                              className="rounded bg-black/60 p-1 text-zinc-200 transition hover:bg-black/85 hover:text-white"
                            >
                              <Download className="h-3 w-3" />
                            </a>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void revealInFinder(match.photo_id);
                              }}
                              title="Reveal in Finder"
                              className="rounded bg-black/60 p-1 text-zinc-200 transition hover:bg-black/85 hover:text-white"
                            >
                              <FolderOpen className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
