"use client";

import { useEffect, useMemo, useRef, useState, type JSX } from "react";
import {
  Images,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
} from "lucide-react";
import {
  DEFAULT_SLOT_TRANSFORM,
  computeCollageSlots,
  getCanvasDimensions,
  renderCollageCanvas,
} from "@/components/studio/collageRenderer";
import type {
  CollageLayout,
  CollageSlotTransform,
  InteractiveCollageStageProps,
} from "@/types/studio";

const LAYOUT_OPTIONS: { key: CollageLayout; label: string }[] = [
  { key: "grid", label: "Grid" },
  { key: "bento", label: "Bento" },
  { key: "split", label: "Split" },
  { key: "editorial", label: "Editorial" },
  { key: "polaroid", label: "Polaroid" },
  { key: "filmstrip", label: "Filmstrip" },
];

function LayoutWireframeIcon({ layout }: { layout: CollageLayout }): JSX.Element {
  switch (layout) {
    case "bento":
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6">
          <rect x="2" y="2" width="13" height="24" rx="2" fill="currentColor" opacity="0.85" />
          <rect x="17" y="2" width="9" height="11" rx="2" fill="currentColor" opacity="0.6" />
          <rect x="17" y="15" width="9" height="11" rx="2" fill="currentColor" opacity="0.6" />
        </svg>
      );
    case "split":
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6">
          <rect x="2" y="2" width="24" height="11" rx="2" fill="currentColor" opacity="0.8" />
          <rect x="2" y="15" width="24" height="11" rx="2" fill="currentColor" opacity="0.6" />
        </svg>
      );
    case "editorial":
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6">
          <rect x="2" y="2" width="24" height="13" rx="2" fill="currentColor" opacity="0.85" />
          <rect x="2" y="17" width="7" height="9" rx="1.5" fill="currentColor" opacity="0.6" />
          <rect x="10.5" y="17" width="7" height="9" rx="1.5" fill="currentColor" opacity="0.6" />
          <rect x="19" y="17" width="7" height="9" rx="1.5" fill="currentColor" opacity="0.6" />
        </svg>
      );
    case "polaroid":
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6">
          <rect x="3" y="4" width="11" height="13" rx="1.5" transform="rotate(-6 8 10)" fill="currentColor" opacity="0.85" />
          <rect x="14" y="9" width="11" height="13" rx="1.5" transform="rotate(6 19 15)" fill="currentColor" opacity="0.65" />
        </svg>
      );
    case "filmstrip":
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6">
          <rect x="2" y="3" width="7" height="22" rx="1.5" fill="currentColor" opacity="0.85" />
          <rect x="10.5" y="3" width="7" height="22" rx="1.5" fill="currentColor" opacity="0.7" />
          <rect x="19" y="3" width="7" height="22" rx="1.5" fill="currentColor" opacity="0.55" />
        </svg>
      );
    case "grid":
    default:
      return (
        <svg viewBox="0 0 28 28" className="h-6 w-6">
          <rect x="2" y="2" width="11" height="11" rx="2" fill="currentColor" opacity="0.85" />
          <rect x="15" y="2" width="11" height="11" rx="2" fill="currentColor" opacity="0.7" />
          <rect x="2" y="15" width="11" height="11" rx="2" fill="currentColor" opacity="0.7" />
          <rect x="15" y="15" width="11" height="11" rx="2" fill="currentColor" opacity="0.55" />
        </svg>
      );
  }
}

export function InteractiveCollageStage({
  photos,
  imagesById,
  slotCount,
  onChangeSlotCount,
  layout,
  onChangeLayout,
  aspectRatio,
  theme,
  gap,
  radius,
  title,
  showFooter,
  showSafeZone = false,
  slotTransforms,
  onChangeSlotTransform,
  onSwapSlots,
  onRequestReplaceSlot,
  onOpenGalleryPicker,
}: InteractiveCollageStageProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({
    w: 520,
    h: 520,
  });
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const [editingSlot, setEditingSlot] = useState<boolean>(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const panStartRef = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
  } | null>(null);

  const activePhotos = useMemo(
    () => photos.slice(0, slotCount),
    [photos, slotCount]
  );

  const orderedImages = useMemo(
    () =>
      activePhotos
        .map((p) => imagesById[p.photo_id])
        .filter((img): img is HTMLImageElement => Boolean(img)),
    [activePhotos, imagesById]
  );

  const dims = useMemo(
    () => getCanvasDimensions(aspectRatio, 1200),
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

  const slots = useMemo(
    () =>
      computeCollageSlots(
        layout,
        Math.max(1, orderedImages.length),
        dims.width,
        dims.height,
        { gap, showFooter, title }
      ),
    [dims.height, dims.width, gap, layout, orderedImages.length, showFooter, title]
  );

  useEffect(() => {
    if (!canvasRef.current) return;
    renderCollageCanvas(canvasRef.current, orderedImages, {
      layout,
      aspectRatio,
      theme,
      gap,
      radius,
      title,
      showFooter,
      longEdge: 1200,
      slotTransforms,
    });
  }, [
    orderedImages,
    layout,
    aspectRatio,
    theme,
    gap,
    radius,
    title,
    showFooter,
    slotTransforms,
  ]);

  useEffect(() => {
    if (activeSlot !== null && activeSlot >= activePhotos.length) {
      setActiveSlot(null);
      setEditingSlot(false);
    }
  }, [activePhotos.length, activeSlot]);

  const currentTransform: CollageSlotTransform =
    activeSlot !== null
      ? (slotTransforms[activeSlot] ?? DEFAULT_SLOT_TRANSFORM)
      : DEFAULT_SLOT_TRANSFORM;

  const updateActiveTransform = (patch: Partial<CollageSlotTransform>) => {
    if (activeSlot === null) return;
    onChangeSlotTransform(activeSlot, { ...currentTransform, ...patch });
  };

  if (activePhotos.length === 0) {
    return (
      <div className="flex h-full min-h-[360px] w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/[0.1] p-8 text-center">
        <Images className="h-9 w-9 text-emerald-400" />
        <p className="text-sm font-semibold text-zinc-100">
          Start your Collage
        </p>
        <p className="max-w-sm text-xs text-zinc-400">
          Pick 2–9 photos directly from your Gallery or choose an Album on the
          right.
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
      {/* Canvas + 1:1 Interactive Slot Overlay */}
      <div
        ref={stageWrapRef}
        className="flex min-h-0 w-full flex-1 items-center justify-center"
      >
        <div
          className="relative select-none overflow-hidden rounded-xl border border-white/[0.06] shadow-2xl"
          style={{ width: stageSize.w, height: stageSize.h }}
        >
          <canvas ref={canvasRef} className="block h-full w-full" />

        {orderedImages.length > 0 && (
          <div className="absolute inset-0">
            {slots.map((slot, idx) => {
              const isSelected = activeSlot === idx;
              const isDimmed = activeSlot !== null && !isSelected;
              const isDropTarget = dragOver === idx && dragFrom !== idx;
              const leftPct = (slot.x / dims.width) * 100;
              const topPct = (slot.y / dims.height) * 100;
              const widthPct = (slot.w / dims.width) * 100;
              const heightPct = (slot.h / dims.height) * 100;

              return (
                <div
                  key={idx}
                  role="button"
                  tabIndex={0}
                  draggable={!editingSlot}
                  onDragStart={() => {
                    if (editingSlot) return;
                    setDragFrom(idx);
                  }}
                  onDragOver={(e) => {
                    if (editingSlot || dragFrom === null) return;
                    e.preventDefault();
                    setDragOver(idx);
                  }}
                  onDragLeave={() => {
                    if (dragOver === idx) setDragOver(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragFrom !== null && dragFrom !== idx) {
                      onSwapSlots(dragFrom, idx);
                      setActiveSlot(idx);
                    }
                    setDragFrom(null);
                    setDragOver(null);
                  }}
                  onDragEnd={() => {
                    setDragFrom(null);
                    setDragOver(null);
                  }}
                  onClick={() => {
                    if (activeSlot !== idx) {
                      setActiveSlot(idx);
                      setEditingSlot(false);
                    }
                  }}
                  onPointerDown={(e) => {
                    if (!editingSlot || !isSelected) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    panStartRef.current = {
                      x: e.clientX,
                      y: e.clientY,
                      panX: currentTransform.panX,
                      panY: currentTransform.panY,
                    };
                  }}
                  onPointerMove={(e) => {
                    if (!editingSlot || !isSelected || !panStartRef.current) {
                      return;
                    }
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
                    if (!editingSlot || !isSelected) return;
                    e.preventDefault();
                    const delta = e.deltaY < 0 ? 0.1 : -0.1;
                    updateActiveTransform({
                      zoom: Math.max(
                        1,
                        Math.min(3, Number((currentTransform.zoom + delta).toFixed(2)))
                      ),
                    });
                  }}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${widthPct}%`,
                    height: `${heightPct}%`,
                  }}
                  title={
                    editingSlot && isSelected
                      ? "Drag to pan, scroll to zoom"
                      : "Click to select, or drag onto another slot to swap"
                  }
                  className={`absolute transition ${
                    editingSlot && isSelected
                      ? "cursor-move ring-2 ring-emerald-400"
                      : isSelected
                        ? "cursor-pointer ring-2 ring-white"
                        : isDropTarget
                          ? "bg-emerald-500/25 ring-2 ring-emerald-400"
                          : isDimmed
                            ? "cursor-pointer bg-black/50 hover:bg-black/30"
                            : "cursor-grab hover:ring-1 hover:ring-white/60 active:cursor-grabbing"
                  }`}
                >
                  {isDropTarget && (
                    <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold text-emerald-200">
                      Drop to Swap
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
          {aspectRatio === "9:16" && showSafeZone && (
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
              <div className="flex h-[14%] items-end justify-center border-b border-dashed border-amber-400/70 bg-amber-500/10 pb-1">
                <span className="rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-medium text-amber-300">
                  Story / WA Header Zone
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

      {/* Google Photos-Style Bottom Controls */}
      {activeSlot !== null ? (
        <div className="flex w-full shrink-0 flex-col items-center gap-2.5">
          {editingSlot && (
            <div className="grid w-full max-w-xl grid-cols-2 gap-3 rounded-2xl border border-white/[0.08] bg-zinc-950/90 p-3.5 text-xs sm:grid-cols-4">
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
                    updateActiveTransform({ brightness: Number(e.target.value) })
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
                    updateActiveTransform({ contrast: Number(e.target.value) })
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
                    updateActiveTransform({ saturate: Number(e.target.value) })
                  }
                  className="w-full accent-emerald-400"
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setEditingSlot((v) => !v)}
              className={`flex flex-col items-center gap-1 rounded-2xl px-4 py-2 text-xs transition ${
                editingSlot
                  ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/50"
                  : "bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>Edit</span>
            </button>
            <button
              type="button"
              onClick={() => onRequestReplaceSlot(activeSlot)}
              className="flex flex-col items-center gap-1 rounded-2xl bg-zinc-900 px-4 py-2 text-xs text-zinc-200 transition hover:bg-zinc-800"
            >
              <Images className="h-4 w-4" />
              <span>Replace</span>
            </button>
            <button
              type="button"
              onClick={() =>
                updateActiveTransform({
                  rotationDeg: (currentTransform.rotationDeg + 90) % 360,
                })
              }
              className="flex flex-col items-center gap-1 rounded-2xl bg-zinc-900 px-4 py-2 text-xs text-zinc-200 transition hover:bg-zinc-800"
            >
              <RotateCw className="h-4 w-4" />
              <span>Rotate</span>
            </button>
            {editingSlot && (
              <button
                type="button"
                onClick={() =>
                  onChangeSlotTransform(activeSlot, { ...DEFAULT_SLOT_TRANSFORM })
                }
                className="flex flex-col items-center gap-1 rounded-2xl bg-zinc-900 px-4 py-2 text-xs text-zinc-300 transition hover:bg-zinc-800"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Reset</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActiveSlot(null);
                setEditingSlot(false);
              }}
              className="rounded-full border border-white/20 px-5 py-2 text-xs font-medium text-zinc-100 transition hover:bg-zinc-800"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="flex w-full shrink-0 flex-col items-center gap-2">
          {/* - N + Slot Stepper & Wireframe Layout Strip in a compact single row on wide screens */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <div className="inline-flex items-center gap-2.5 rounded-full border border-white/[0.08] bg-zinc-950 px-3 py-1.5 text-xs">
              <button
                type="button"
                disabled={slotCount <= 1}
                onClick={() => onChangeSlotCount(Math.max(1, slotCount - 1))}
                aria-label="Decrease photos in collage"
                className="rounded-full p-1 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[20px] text-center font-mono font-semibold text-zinc-100">
                {activePhotos.length}
              </span>
              <button
                type="button"
                disabled={slotCount >= Math.min(9, photos.length)}
                onClick={() =>
                  onChangeSlotCount(
                    Math.min(9, photos.length, slotCount + 1)
                  )
                }
                aria-label="Increase photos in collage"
                className="rounded-full p-1 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {LAYOUT_OPTIONS.map((opt) => {
                const active = layout === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onChangeLayout(opt.key)}
                    title={opt.label}
                    className={`flex flex-col items-center gap-0.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition ${
                      active
                        ? "border-sky-400/60 bg-sky-500/20 text-sky-300"
                        : "border-white/[0.08] bg-zinc-950 text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                    }`}
                  >
                    <LayoutWireframeIcon layout={opt.key} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <p className="text-[11px] text-zinc-500">
            Click a photo to Edit / Replace / Rotate, or drag to swap slots.
          </p>
        </div>
      )}
    </div>
  );
}
