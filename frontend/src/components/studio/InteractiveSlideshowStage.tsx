"use client";

import { useEffect, useMemo, useRef, useState, type JSX } from "react";
import {
  Images,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
} from "lucide-react";
import {
  DEFAULT_SLOT_TRANSFORM,
  getCanvasDimensions,
} from "@/components/studio/collageRenderer";
import { drawSlideshowFrame } from "@/components/studio/slideshowRenderer";
import { thumbnailUrl } from "@/lib/api";
import type {
  CollageSlotTransform,
  InteractiveSlideshowStageProps,
  SlideFitMode,
} from "@/types/studio";

export function InteractiveSlideshowStage({
  photos,
  imagesById,
  aspectRatio,
  secondsPerSlide,
  transition,
  kenBurns,
  showCaptions,
  showSafeZone = false,
  title,
  playing,
  onTogglePlaying,
  defaultFitMode,
  slotTransforms,
  onChangeSlotTransform,
  onSwapSlides,
  onRequestReplaceSlide,
  onOpenGalleryPicker,
}: InteractiveSlideshowStageProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const playStartRef = useRef<number>(0);
  const panStartRef = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
  } | null>(null);

  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({
    w: 520,
    h: 520,
  });
  const [selectedSlide, setSelectedSlide] = useState<number | null>(null);
  const [editingSlide, setEditingSlide] = useState<boolean>(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  const orderedImages = useMemo(
    () =>
      photos
        .slice(0, 25)
        .map((p) => imagesById[p.photo_id])
        .filter((img): img is HTMLImageElement => Boolean(img)),
    [photos, imagesById]
  );

  const dims = useMemo(
    () => getCanvasDimensions(aspectRatio, 960),
    [aspectRatio]
  );

  useEffect(() => {
    const el = stageWrapRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const scale = Math.min(rect.width / dims.width, rect.height / dims.height);
      setStageSize({
        w: Math.max(120, Math.floor(dims.width * scale)),
        h: Math.max(120, Math.floor(dims.height * scale)),
      });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [dims.height, dims.width]);

  useEffect(() => {
    if (selectedSlide !== null && selectedSlide >= photos.length) {
      setSelectedSlide(null);
      setEditingSlide(false);
    }
  }, [photos.length, selectedSlide]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    playStartRef.current = performance.now();
    let rafId = 0;
    const isPlayingPreview = playing && selectedSlide === null;

    const tick = (now: number) => {
      const elapsed = isPlayingPreview
        ? (now - playStartRef.current) / 1000
        : 0;
      drawSlideshowFrame(
        ctx,
        dims.width,
        dims.height,
        orderedImages,
        photos,
        elapsed,
        {
          secondsPerSlide,
          transition,
          kenBurns,
          showCaptions,
          title,
          slotTransforms,
          defaultFitMode,
          activeSlideIndex: selectedSlide,
        }
      );
      if (isPlayingPreview) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    dims.height,
    dims.width,
    orderedImages,
    photos,
    secondsPerSlide,
    transition,
    kenBurns,
    showCaptions,
    title,
    playing,
    selectedSlide,
    slotTransforms,
    defaultFitMode,
  ]);

  const currentTransform: CollageSlotTransform =
    selectedSlide !== null
      ? (slotTransforms[selectedSlide] ?? DEFAULT_SLOT_TRANSFORM)
      : DEFAULT_SLOT_TRANSFORM;

  const updateActiveTransform = (patch: Partial<CollageSlotTransform>) => {
    if (selectedSlide === null) return;
    onChangeSlotTransform(selectedSlide, { ...currentTransform, ...patch });
  };

  if (photos.length === 0) {
    return (
      <div className="flex h-full min-h-[360px] w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/[0.1] p-8 text-center">
        <Images className="h-9 w-9 text-emerald-400" />
        <p className="text-sm font-semibold text-zinc-100">
          Start your Slideshow Video
        </p>
        <p className="max-w-sm text-xs text-zinc-400">
          Pick photos directly from your Gallery or load an Album to create a
          Full HD slideshow video.
        </p>
        <button
          type="button"
          onClick={onOpenGalleryPicker}
          className="mt-1 inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
        >
          <Plus className="h-4 w-4" />
          Pick from Gallery
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col items-center justify-between gap-3">
      {/* Slideshow Canvas Stage */}
      <div
        ref={stageWrapRef}
        className="flex min-h-0 w-full flex-1 items-center justify-center"
      >
        <div
          className={`relative select-none overflow-hidden rounded-xl border shadow-2xl ${
            editingSlide && selectedSlide !== null
              ? "cursor-move border-emerald-400 ring-2 ring-emerald-400/50"
              : selectedSlide !== null
                ? "border-white/50 ring-1 ring-white/30"
                : "border-white/[0.06]"
          }`}
          style={{ width: stageSize.w, height: stageSize.h }}
          onPointerDown={(e) => {
            if (!editingSlide || selectedSlide === null) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            panStartRef.current = {
              x: e.clientX,
              y: e.clientY,
              panX: currentTransform.panX,
              panY: currentTransform.panY,
            };
          }}
          onPointerMove={(e) => {
            if (!editingSlide || selectedSlide === null || !panStartRef.current)
              return;
            const dx = (e.clientX - panStartRef.current.x) / 100;
            const dy = (e.clientY - panStartRef.current.y) / 100;
            updateActiveTransform({
              panX: Math.max(-1, Math.min(1, panStartRef.current.panX + dx)),
              panY: Math.max(-1, Math.min(1, panStartRef.current.panY + dy)),
            });
          }}
          onPointerUp={() => {
            panStartRef.current = null;
          }}
          onWheel={(e) => {
            if (!editingSlide || selectedSlide === null) return;
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.1 : -0.1;
            updateActiveTransform({
              zoom: Math.max(
                1,
                Math.min(3, Number((currentTransform.zoom + delta).toFixed(2)))
              ),
            });
          }}
          title={
            editingSlide && selectedSlide !== null
              ? "Drag to pan slide, scroll to zoom"
              : "Select any slide below to edit"
          }
        >
          <canvas ref={canvasRef} className="block h-full w-full" />

          {aspectRatio === "9:16" && showSafeZone && (
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
              <div className="flex h-[14%] items-end justify-center border-b border-dashed border-amber-400/70 bg-amber-500/10 pb-1">
                <span className="rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-medium text-amber-300">
                  Story / Reels / WA Header Zone
                </span>
              </div>
              <div className="flex h-[18%] items-start justify-center border-t border-dashed border-amber-400/70 bg-amber-500/10 pt-1">
                <span className="rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-medium text-amber-300">
                  Reply / Caption Safe Zone
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Controls: Slide Editor OR Filmstrip + Play/Pause */}
      {selectedSlide !== null ? (
        <div className="flex w-full shrink-0 flex-col items-center gap-2.5">
          {editingSlide && (
            <div className="flex w-full max-w-2xl flex-col gap-2.5 rounded-2xl border border-white/[0.08] bg-zinc-950/90 p-3 text-xs">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                    <span>Zoom</span>
                    <span>{currentTransform.zoom.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.1}
                    value={currentTransform.zoom}
                    onChange={(e) =>
                      updateActiveTransform({ zoom: Number(e.target.value) })
                    }
                    className="w-full accent-emerald-400"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                    <span>Brightness</span>
                    <span>{currentTransform.brightness}%</span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={150}
                    value={currentTransform.brightness}
                    onChange={(e) =>
                      updateActiveTransform({
                        brightness: Number(e.target.value),
                      })
                    }
                    className="w-full accent-emerald-400"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                    <span>Contrast</span>
                    <span>{currentTransform.contrast}%</span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={150}
                    value={currentTransform.contrast}
                    onChange={(e) =>
                      updateActiveTransform({
                        contrast: Number(e.target.value),
                      })
                    }
                    className="w-full accent-emerald-400"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                    <span>Saturation</span>
                    <span>{currentTransform.saturate}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={180}
                    value={currentTransform.saturate}
                    onChange={(e) =>
                      updateActiveTransform({
                        saturate: Number(e.target.value),
                      })
                    }
                    className="w-full accent-emerald-400"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
                <span className="text-[11px] text-zinc-400">
                  Slide {selectedSlide + 1} Framing:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { k: undefined, l: "Default" },
                      { k: "cover", l: "Fill Frame" },
                      { k: "contain-blur", l: "Fit + Blur" },
                      { k: "contain-dark", l: "Fit Dark" },
                    ] as { k: SlideFitMode | undefined; l: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.l}
                      type="button"
                      onClick={() => updateActiveTransform({ fitMode: opt.k })}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                        currentTransform.fitMode === opt.k
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                          : "border-white/[0.08] bg-zinc-900 text-zinc-300 hover:border-white/20"
                      }`}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <span className="rounded-full bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-zinc-400">
              Slide {selectedSlide + 1} / {photos.length}
            </span>
            <button
              type="button"
              onClick={() => setEditingSlide((v) => !v)}
              className={`flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs transition ${
                editingSlide
                  ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/50"
                  : "bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Edit</span>
            </button>
            <button
              type="button"
              onClick={() => onRequestReplaceSlide(selectedSlide)}
              className="flex items-center gap-1.5 rounded-2xl bg-zinc-900 px-4 py-2 text-xs text-zinc-200 transition hover:bg-zinc-800"
            >
              <Images className="h-3.5 w-3.5" />
              <span>Replace</span>
            </button>
            <button
              type="button"
              onClick={() =>
                updateActiveTransform({
                  rotationDeg: (currentTransform.rotationDeg + 90) % 360,
                })
              }
              className="flex items-center gap-1.5 rounded-2xl bg-zinc-900 px-4 py-2 text-xs text-zinc-200 transition hover:bg-zinc-800"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>Rotate</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeSlotTransform(selectedSlide, {
                  ...DEFAULT_SLOT_TRANSFORM,
                })
              }
              className="flex items-center gap-1.5 rounded-2xl bg-zinc-900 px-4 py-2 text-xs text-zinc-300 transition hover:bg-zinc-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedSlide(null);
                setEditingSlide(false);
              }}
              className="rounded-full border border-white/20 px-5 py-2 text-xs font-medium text-zinc-100 transition hover:bg-zinc-800"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="flex w-full shrink-0 flex-col items-center gap-2">
          <div className="flex max-w-full items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={onTogglePlaying}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              {playing ? (
                <>
                  <Pause className="h-3.5 w-3.5" /> Pause
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" /> Play
                </>
              )}
            </button>

            <div className="flex items-center gap-1.5">
              {photos.slice(0, 25).map((p, idx) => {
                const isDropTarget = dragOver === idx && dragFrom !== idx;
                return (
                  <button
                    key={`${p.photo_id}-${idx}`}
                    type="button"
                    draggable
                    onDragStart={() => setDragFrom(idx)}
                    onDragOver={(e) => {
                      if (dragFrom === null) return;
                      e.preventDefault();
                      setDragOver(idx);
                    }}
                    onDragLeave={() => {
                      if (dragOver === idx) setDragOver(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragFrom !== null && dragFrom !== idx) {
                        onSwapSlides(dragFrom, idx);
                      }
                      setDragFrom(null);
                      setDragOver(null);
                    }}
                    onDragEnd={() => {
                      setDragFrom(null);
                      setDragOver(null);
                    }}
                    onClick={() => {
                      setSelectedSlide(idx);
                      setEditingSlide(true);
                    }}
                    title={`Click to edit slide ${idx + 1}, or drag to reorder`}
                    className={`relative h-11 w-11 shrink-0 overflow-hidden rounded-lg border transition ${
                      isDropTarget
                        ? "border-emerald-400 ring-2 ring-emerald-400"
                        : "border-white/[0.1] hover:border-emerald-400/60"
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={thumbnailUrl(p.photo_id)}
                      alt={p.filename}
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute bottom-0.5 left-0.5 rounded bg-black/75 px-1 text-[9px] font-semibold text-zinc-200">
                      {idx + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <p className="text-[11px] text-zinc-500">
            {photos.length} slides · {(photos.length * secondsPerSlide).toFixed(0)}s total · Click any slide to Edit / Rotate / Replace, or drag to reorder.
          </p>
        </div>
      )}
    </div>
  );
}
