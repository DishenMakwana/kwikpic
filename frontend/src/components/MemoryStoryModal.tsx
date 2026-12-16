"use client";

import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import {
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Pause,
  Play,
  Star,
  X,
} from "lucide-react";
import { fullImageUrl, previewImageUrl, thumbnailUrl } from "@/lib/api";
import type { MemoryStoryModalProps } from "@/types/components";

const SLIDE_DURATION_MS = 5000;
const TICK_MS = 50;

export function MemoryStoryModal({
  memory,
  prevMemory = null,
  nextMemory = null,
  onSelectMemory,
  onViewGrid,
  onClose,
  onToggleFavorite,
  onToggleSaved,
}: MemoryStoryModalProps): JSX.Element | null {
  const [index, setIndex] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [useThumbFallback, setUseThumbFallback] = useState(false);
  const elapsedRef = useRef(0);

  const photos = memory?.photos ?? [];
  const current = photos[index] ?? null;

  useEffect(() => {
    elapsedRef.current = 0;
    setIndex(0);
    setElapsedMs(0);
    setPlaying(true);
    setUseThumbFallback(false);
  }, [memory?.id]);

  const goNext = useCallback(() => {
    if (photos.length === 0) return;
    setUseThumbFallback(false);
    elapsedRef.current = 0;
    setElapsedMs(0);
    if (index + 1 >= photos.length) {
      if (nextMemory && nextMemory.id !== memory?.id && onSelectMemory) {
        onSelectMemory(nextMemory);
      } else {
        setIndex(0);
      }
      return;
    }
    setIndex(index + 1);
  }, [photos.length, index, nextMemory, memory?.id, onSelectMemory]);

  const goPrev = useCallback(() => {
    if (photos.length === 0) return;
    setUseThumbFallback(false);
    elapsedRef.current = 0;
    setElapsedMs(0);
    setIndex((prev) => (prev - 1 < 0 ? photos.length - 1 : prev - 1));
  }, [photos.length]);

  const goNextRef = useRef(goNext);
  useEffect(() => {
    goNextRef.current = goNext;
  }, [goNext]);

  useEffect(() => {
    if (!memory || !playing || photos.length === 0) return;
    const timer = window.setInterval(() => {
      const next = elapsedRef.current + TICK_MS;
      if (next >= SLIDE_DURATION_MS) {
        elapsedRef.current = 0;
        goNextRef.current();
      } else {
        elapsedRef.current = next;
        setElapsedMs(next);
      }
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [memory, playing, photos.length]);

  useEffect(() => {
    if (!memory) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") goNext();
      else if (e.key === "ArrowLeft") goPrev();
      else if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [memory, onClose, goNext, goPrev]);

  if (!memory || !current) return null;

  const formattedDate = current.taken_at
    ? new Date(current.taken_at).toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : current.filename;

  const currentProgressPct = Math.min(
    100,
    Math.round((elapsedMs / SLIDE_DURATION_MS) * 100)
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#131314] select-none">
      {/* Google Photos Top Control Bar */}
      <div className="grid grid-cols-[auto_1fr] items-center gap-4 px-5 py-3.5 md:grid-cols-[minmax(0,1fr)_minmax(0,56rem)_minmax(0,1fr)]">
        {/* Left: Close + Title */}
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close story"
            className="shrink-0 rounded-full p-1.5 text-zinc-200 transition hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
          <p className="hidden truncate text-sm font-medium text-zinc-100 sm:block">
            {memory.title}
          </p>
        </div>

        {/* Center: Play/Pause + Segmented Progress Bars + Counter centered over Main Photo */}
        <div className="mx-auto flex w-full max-w-2xl items-center gap-3">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? "Pause slideshow" : "Play slideshow"}
            className="shrink-0 rounded-full p-1.5 text-zinc-200 transition hover:bg-white/10"
          >
            {playing ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="h-4 w-4 fill-current" />
            )}
          </button>

          <div className="flex flex-1 items-center gap-1">
            {photos.map((p, i) => {
              const fillPct =
                i < index ? 100 : i === index ? currentProgressPct : 0;
              return (
                <button
                  key={p.photo_id}
                  type="button"
                  onClick={() => {
                    setUseThumbFallback(false);
                    elapsedRef.current = 0;
                    setElapsedMs(0);
                    setIndex(i);
                  }}
                  aria-label={`Jump to photo ${i + 1}`}
                  className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/25"
                >
                  <div
                    className="h-full rounded-full bg-white transition-[width] duration-75 ease-linear"
                    style={{ width: `${fillPct}%` }}
                  />
                </button>
              );
            })}
          </div>

          <div className="shrink-0 text-xs font-mono tabular-nums text-zinc-300">
            {index + 1} / {photos.length}
          </div>
        </div>

        {/* Right: Save Memory Bookmark */}
        <div className="hidden items-center justify-end md:flex">
          {onToggleSaved && (
            <button
              type="button"
              onClick={() => onToggleSaved(memory.id, !memory.saved)}
              aria-label={memory.saved ? "Remove from saved" : "Save memory"}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10"
            >
              <Bookmark
                className={`h-3.5 w-3.5 ${
                  memory.saved
                    ? "fill-emerald-400 text-emerald-400"
                    : "text-zinc-300"
                }`}
              />
              <span>{memory.saved ? "Saved" : "Save"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Center Stage + Symmetric Left/Right Memory Previews */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden px-4 pb-12 pt-2 xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,56rem)_minmax(0,1fr)] xl:items-center">
        {/* Left Edge "Previous" Memory Peek Card */}
        <div className="hidden xl:flex xl:justify-end xl:pr-6">
          {prevMemory && prevMemory.id !== memory.id && onSelectMemory && (
            <button
              type="button"
              onClick={() => onSelectMemory(prevMemory)}
              className="group relative flex h-[52vh] w-44 shrink-0 flex-col justify-end overflow-hidden rounded-2xl bg-zinc-900 text-left opacity-75 transition hover:opacity-100"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewImageUrl(prevMemory.cover_photo_id)}
                alt={prevMemory.title}
                className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/25" />
              <div className="relative z-10 p-3.5">
                <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-300">
                  Previous
                </p>
                <p className="mt-0.5 line-clamp-2 text-sm font-semibold text-white">
                  {prevMemory.title}
                </p>
              </div>
            </button>
          )}
        </div>

        {/* Main Black Framed Card (Always Dead Center) */}
        <div className="group relative mx-auto flex h-[74vh] w-full max-w-4xl items-center justify-center overflow-hidden rounded-2xl bg-black shadow-2xl">
          {/* Top-left Date Overlay */}
          <div className="pointer-events-none absolute left-5 top-4 z-20 text-xs font-medium text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
            {formattedDate}
          </div>

          {/* Top-right Action Icons */}
          <div className="absolute right-4 top-3.5 z-20 flex items-center gap-1">
            {onToggleFavorite && (
              <button
                type="button"
                onClick={() =>
                  onToggleFavorite(current.photo_id, !current.is_favorite)
                }
                aria-label={
                  current.is_favorite ? "Unfavorite photo" : "Favorite photo"
                }
                className="rounded-full p-2 text-white/90 drop-shadow transition hover:bg-white/15"
              >
                <Star
                  className={`h-4 w-4 ${
                    current.is_favorite
                      ? "fill-amber-400 text-amber-400"
                      : "text-white"
                  }`}
                />
              </button>
            )}
            <a
              href={fullImageUrl(current.photo_id)}
              download={current.filename}
              aria-label="Download photo"
              className="rounded-full p-2 text-white/90 drop-shadow transition hover:bg-white/15"
            >
              <Download className="h-4 w-4" />
            </a>
          </div>

          {/* Left / Right Nav Controls */}
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous photo"
            className="absolute left-3 z-20 rounded-full bg-black/45 p-2 text-white opacity-0 backdrop-blur-sm transition hover:bg-black/75 group-hover:opacity-100"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={
              useThumbFallback
                ? thumbnailUrl(current.photo_id)
                : previewImageUrl(current.photo_id)
            }
            onError={() => {
              if (!useThumbFallback) setUseThumbFallback(true);
            }}
            alt={current.filename}
            className="h-full w-full object-contain"
          />

          <button
            type="button"
            onClick={goNext}
            aria-label="Next photo"
            className="absolute right-3 z-20 rounded-full bg-black/45 p-2 text-white opacity-0 backdrop-blur-sm transition hover:bg-black/75 group-hover:opacity-100"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        {/* Right Edge "Up next" Memory Peek Card */}
        <div className="hidden xl:flex xl:justify-start xl:pl-6">
          {nextMemory && nextMemory.id !== memory.id && onSelectMemory && (
            <button
              type="button"
              onClick={() => onSelectMemory(nextMemory)}
              className="group relative flex h-[52vh] w-44 shrink-0 flex-col justify-end overflow-hidden rounded-2xl bg-zinc-900 text-left opacity-75 transition hover:opacity-100"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewImageUrl(nextMemory.cover_photo_id)}
                alt={nextMemory.title}
                className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/25" />
              <div className="relative z-10 p-3.5">
                <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-300">
                  Up next
                </p>
                <p className="mt-0.5 line-clamp-2 text-sm font-semibold text-white">
                  {nextMemory.title}
                </p>
              </div>
            </button>
          )}
        </div>

        {/* Bottom Center Grid / Details Pill */}
        {onViewGrid && (
          <button
            type="button"
            onClick={() => onViewGrid(memory)}
            aria-label="View all photos in this memory"
            title="View all photos in this memory"
            className="absolute bottom-3 left-1/2 flex h-9 w-9 -translate-x-1/2 items-center justify-center rounded-full bg-white text-zinc-900 shadow-lg transition hover:scale-105"
          >
            <ChevronDown className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>
  );
}
