"use client";

import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FolderOpen,
  Loader2,
  MapPin,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  faceCropUrl,
  fetchPhotoFaces,
  fullImageUrl,
  previewImageUrl,
  revealInFinder,
  thumbnailUrl,
} from "@/lib/api";
import type { PhotoLightboxProps } from "@/types/components";
import type { PhotoFaceItem } from "@/types/face-search";

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;

export function PhotoLightbox({
  matches,
  activeIndex,
  onSelectIndex,
  showSimilarity = true,
}: PhotoLightboxProps): JSX.Element | null {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [openingFinder, setOpeningFinder] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [loadedPhotoId, setLoadedPhotoId] = useState<number | null>(null);
  const [photoFaces, setPhotoFaces] = useState<PhotoFaceItem[]>([]);
  const facesCacheRef = useRef<Map<number, PhotoFaceItem[]>>(new Map());

  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const dragStartRef = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
  } | null>(null);

  const match =
    activeIndex !== null && activeIndex >= 0 && activeIndex < matches.length
      ? matches[activeIndex]
      : null;

  const clampPan = useCallback((x: number, y: number, targetZoom: number) => {
    if (targetZoom <= 1) return { x: 0, y: 0 };
    const stage = stageRef.current;
    const img = imgRef.current;
    if (!stage || !img) return { x, y };

    const stageW = stage.clientWidth;
    const stageH = stage.clientHeight;
    const scaledW = img.offsetWidth * targetZoom;
    const scaledH = img.offsetHeight * targetZoom;

    const maxX = Math.max(0, (scaledW - stageW) / 2);
    const maxY = Math.max(0, (scaledH - stageH) / 2);

    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  }, []);

  const applyView = useCallback(
    (nextZoom: number, nextPan: { x: number; y: number }) => {
      zoomRef.current = nextZoom;
      panRef.current = nextPan;
      setZoom(nextZoom);
      setPan(nextPan);
    },
    []
  );

  const resetZoom = useCallback(() => {
    applyView(1, { x: 0, y: 0 });
  }, [applyView]);

  const zoomToPoint = useCallback(
    (targetZoom: number, clientX?: number, clientY?: number) => {
      const prevZoom = zoomRef.current;
      const prevPan = panRef.current;
      const nextZoom = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, Number(targetZoom.toFixed(2)))
      );

      if (nextZoom <= 1) {
        applyView(1, { x: 0, y: 0 });
        return;
      }

      const stage = stageRef.current;
      let mx = 0;
      let my = 0;
      if (stage && clientX !== undefined && clientY !== undefined) {
        const rect = stage.getBoundingClientRect();
        mx = clientX - (rect.left + rect.width / 2);
        my = clientY - (rect.top + rect.height / 2);
      }

      const s = nextZoom / prevZoom;
      const rawX = mx - (mx - prevPan.x) * s;
      const rawY = my - (my - prevPan.y) * s;
      const clamped = clampPan(rawX, rawY, nextZoom);
      applyView(nextZoom, clamped);
    },
    [applyView, clampPan]
  );

  const adjustZoom = useCallback(
    (delta: number) => {
      zoomToPoint(zoomRef.current + delta);
    },
    [zoomToPoint]
  );

  // Reset zoom/pan when switching photos & preload adjacent previews
  useEffect(() => {
    resetZoom();
    if (activeIndex === null) return;
    const neighbors = [matches[activeIndex - 1], matches[activeIndex + 1]];
    for (const neighbor of neighbors) {
      if (neighbor) {
        const preloader = new window.Image();
        preloader.src = previewImageUrl(neighbor.photo_id);
      }
    }
  }, [activeIndex, matches, resetZoom]);

  // Load detected faces (filtered for clarity on backend) for the current photo
  useEffect(() => {
    const pid = match?.photo_id;
    if (!pid) {
      setPhotoFaces([]);
      return;
    }
    const cached = facesCacheRef.current.get(pid);
    if (cached) {
      setPhotoFaces(cached);
      return;
    }
    let cancelled = false;
    setPhotoFaces([]);
    void fetchPhotoFaces(pid).then((faces) => {
      if (cancelled) return;
      facesCacheRef.current.set(pid, faces);
      setPhotoFaces(faces);
    });
    return () => {
      cancelled = true;
    };
  }, [match?.photo_id]);

  // Native non-passive wheel listener for smooth zoom-to-cursor & trackpad pinch
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || activeIndex === null) return;

    function onWheel(e: WheelEvent) {
      e.preventDefault();
      const prevZoom = zoomRef.current;
      let nextZoom: number;
      if (e.ctrlKey) {
        // Trackpad pinch-to-zoom
        nextZoom = prevZoom * Math.exp(-e.deltaY * 0.01);
      } else {
        // Mouse wheel step zoom
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        nextZoom = prevZoom * factor;
      }
      zoomToPoint(nextZoom, e.clientX, e.clientY);
    }

    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [activeIndex, zoomToPoint]);

  // Window-level drag listeners so fast drags or releasing outside never get stuck
  useEffect(() => {
    if (!isDragging) return;

    function onMouseMove(e: MouseEvent) {
      if (!dragStartRef.current) return;
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      const clamped = clampPan(
        dragStartRef.current.panX + dx,
        dragStartRef.current.panY + dy,
        zoomRef.current
      );
      panRef.current = clamped;
      setPan(clamped);
    }

    function onMouseUp() {
      setIsDragging(false);
      dragStartRef.current = null;
    }

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [isDragging, clampPan]);

  useEffect(() => {
    if (activeIndex === null) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onSelectIndex(null);
      } else if (
        e.key === "ArrowLeft" &&
        activeIndex !== null &&
        activeIndex > 0
      ) {
        onSelectIndex(activeIndex - 1);
      } else if (
        e.key === "ArrowRight" &&
        activeIndex !== null &&
        activeIndex < matches.length - 1
      ) {
        onSelectIndex(activeIndex + 1);
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        adjustZoom(ZOOM_STEP);
      } else if (e.key === "-") {
        e.preventDefault();
        adjustZoom(-ZOOM_STEP);
      } else if (e.key === "0") {
        e.preventDefault();
        resetZoom();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [activeIndex, matches.length, onSelectIndex, adjustZoom, resetZoom]);

  if (!match || activeIndex === null) return null;

  async function copyPath() {
    if (!match) return;
    await navigator.clipboard.writeText(match.path);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function handleOpenInFinder() {
    if (!match || openingFinder) return;
    setOpeningFinder(true);
    try {
      await revealInFinder(match.photo_id);
    } finally {
      setOpeningFinder(false);
    }
  }

  function handleDoubleClick(e: React.MouseEvent) {
    e.stopPropagation();
    if (zoomRef.current > 1) {
      resetZoom();
    } else {
      zoomToPoint(2, e.clientX, e.clientY);
    }
  }

  function handleMouseDown(e: React.MouseEvent) {
    if (e.button !== 0 || zoomRef.current <= 1) return;
    e.preventDefault();
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: panRef.current.x,
      panY: panRef.current.y,
    };
  }

  const downloadFilename = /\.(heic|heif|dng)$/i.test(match.filename)
    ? match.filename.replace(/\.(heic|heif|dng)$/i, ".jpg")
    : match.filename;

  const formattedDate = match.taken_at
    ? new Date(match.taken_at).toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  const formattedSize =
    match.file_size > 0
      ? `${(match.file_size / (1024 * 1024)).toFixed(2)} MB`
      : null;

  const exposureParts = [
    match.f_number ? `f/${match.f_number}` : null,
    match.exposure_time ? `${match.exposure_time}s` : null,
    match.iso ? `ISO ${match.iso}` : null,
    match.focal_length ? `${match.focal_length}mm` : null,
  ].filter(Boolean);

  const metaParts = [
    formattedDate,
    `${match.width} × ${match.height}`,
    formattedSize,
    match.camera_model,
    match.lens_model,
    exposureParts.length > 0 ? exposureParts.join(" · ") : null,
    match.color_space,
    match.software,
  ].filter(Boolean);

  const hasGps =
    typeof match.gps_latitude === "number" &&
    typeof match.gps_longitude === "number";

  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex < matches.length - 1;

  return (
    <div className="fixed inset-0 z-50 select-none touch-none overscroll-contain bg-black">
      {/* Full-bleed Photo Stage */}
      <div
        ref={stageRef}
        className={`flex h-full w-full items-center justify-center overflow-hidden ${
          zoom > 1
            ? isDragging
              ? "cursor-grabbing"
              : "cursor-grab"
            : "cursor-zoom-in"
        }`}
        onClick={() => {
          if (zoom === 1) onSelectIndex(null);
        }}
        onDoubleClick={handleDoubleClick}
        onMouseDown={handleMouseDown}
      >
        <div
          className="relative flex items-center justify-center"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transitionProperty: isDragging ? "none" : "transform",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Instant 0ms cached thumbnail base layer (hidden immediately once decoded preview is visible) */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={thumbnailUrl(match.photo_id)}
            alt={match.filename}
            draggable={false}
            className={`max-h-screen max-w-screen object-contain ${
              loadedPhotoId === match.photo_id ? "invisible" : "visible"
            }`}
            style={{
              width:
                match.width > 0 && match.height > 0
                  ? `min(100vw, calc(100vh * ${match.width / match.height}))`
                  : undefined,
              height:
                match.width > 0 && match.height > 0
                  ? `min(100vh, calc(100vw * ${match.height / match.width}))`
                  : undefined,
            }}
          />

          {/* High-res 2048px smart preview / full-res layer */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imgRef}
            key={match.photo_id}
            src={previewImageUrl(match.photo_id)}
            alt={match.filename}
            draggable={false}
            decoding="async"
            onLoad={(e) => {
              const el = e.currentTarget;
              const pid = match.photo_id;
              if (typeof el.decode === "function") {
                void el
                  .decode()
                  .catch(() => {})
                  .finally(() => setLoadedPhotoId(pid));
              } else {
                setLoadedPhotoId(pid);
              }
            }}
            className={`absolute inset-0 m-auto max-h-screen max-w-screen object-contain transition-opacity duration-150 ease-out ${
              loadedPhotoId === match.photo_id ? "opacity-100" : "opacity-0"
            }`}
          />

          {loadedPhotoId !== match.photo_id && (
            <div className="pointer-events-none absolute bottom-5 right-5 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/70 px-2.5 py-1 text-[11px] text-zinc-200 backdrop-blur-md">
              <Loader2 className="h-3 w-3 animate-spin text-emerald-400" />
              <span>Enhancing...</span>
            </div>
          )}
        </div>
      </div>

      {/* Top Gradient Bar */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-4 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-4 py-4 sm:px-6">
        <div className="pointer-events-auto flex items-center gap-3">
          <button
            type="button"
            onClick={() => onSelectIndex(null)}
            aria-label="Close preview"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-zinc-900/80 text-zinc-200 backdrop-blur-md transition hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <span className="pointer-events-auto absolute left-1/2 top-4 -translate-x-1/2 rounded-full bg-zinc-900/70 px-3 py-1 font-mono text-xs text-zinc-200 ring-1 ring-white/10 backdrop-blur-md">
          {activeIndex + 1} / {matches.length}
        </span>

        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2">
          {showSimilarity && (
            <span className="hidden rounded-full border border-emerald-500/35 bg-emerald-950/70 px-3 py-1.5 font-mono text-[11px] font-medium text-emerald-300 backdrop-blur-md sm:inline-flex">
              {(match.similarity * 100).toFixed(1)}% match ·{" "}
              {match.similarity.toFixed(3)}
            </span>
          )}
          <button
            type="button"
            onClick={handleOpenInFinder}
            disabled={openingFinder}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-zinc-900/80 px-3.5 py-1.5 text-xs font-medium text-zinc-200 backdrop-blur-md transition hover:bg-zinc-800 disabled:opacity-50"
          >
            <FolderOpen className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden sm:inline">
              {openingFinder ? "Opening..." : "Open in Finder"}
            </span>
          </button>
          <button
            type="button"
            onClick={copyPath}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-zinc-900/80 px-3.5 py-1.5 text-xs font-medium text-zinc-200 backdrop-blur-md transition hover:bg-zinc-800"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span className="hidden sm:inline">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-zinc-400" />
                <span className="hidden sm:inline">Copy Path</span>
              </>
            )}
          </button>
          <a
            href={fullImageUrl(match.photo_id)}
            download={downloadFilename}
            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 shadow-lg transition hover:bg-emerald-400"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Download</span>
          </a>
        </div>
      </div>

      {/* Left / Right Edge Navigation */}
      {hasPrev && (
        <button
          type="button"
          onClick={() => onSelectIndex(activeIndex - 1)}
          aria-label="Previous photo"
          className="fixed left-4 top-1/2 z-20 -translate-y-1/2 rounded-full border border-white/10 bg-zinc-900/80 p-3 text-zinc-200 backdrop-blur-md transition hover:bg-zinc-800 hover:text-white"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
      )}

      {hasNext && (
        <button
          type="button"
          onClick={() => onSelectIndex(activeIndex + 1)}
          aria-label="Next photo"
          className="fixed right-4 top-1/2 z-20 -translate-y-1/2 rounded-full border border-white/10 bg-zinc-900/80 p-3 text-zinc-200 backdrop-blur-md transition hover:bg-zinc-800 hover:text-white"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      )}

      {/* Bottom Info & Floating Zoom Pill */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col justify-end gap-3 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-4 pb-5 pt-16 sm:px-6">
        <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-end lg:gap-6">
          {/* Bottom-Left Info (constrained left of the centered zoom pill) */}
          <div className="pointer-events-auto min-w-0 space-y-1">
            <p className="truncate text-base font-semibold text-zinc-50 drop-shadow">
              {match.filename}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-300 drop-shadow">
              <span>{metaParts.join("  ·  ")}</span>
              {hasGps && (
                <a
                  href={`https://maps.google.com/?q=${match.gps_latitude},${match.gps_longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-sky-300 transition hover:bg-white/20"
                >
                  <MapPin className="h-3 w-3" />
                  {match.gps_latitude!.toFixed(4)},{" "}
                  {match.gps_longitude!.toFixed(4)}
                </a>
              )}
            </div>
            <p className="break-all font-mono text-[11px] text-zinc-400 drop-shadow">
              {match.path}
            </p>
          </div>

          {/* Bottom-Center Floating Zoom Pill */}
          <div className="pointer-events-auto flex items-center self-center justify-self-center rounded-full border border-white/10 bg-zinc-900/90 px-2 py-1.5 shadow-2xl backdrop-blur-md">
            <button
              type="button"
              onClick={() => adjustZoom(-ZOOM_STEP)}
              disabled={zoom <= MIN_ZOOM}
              aria-label="Zoom out"
              className="rounded-full p-2 text-zinc-300 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ZoomOut className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={resetZoom}
              title="Reset zoom to 100%"
              className="min-w-[54px] rounded-full px-2 py-1 text-center font-mono text-xs font-medium text-zinc-200 transition hover:bg-white/10"
            >
              {Math.round(zoom * 100)}%
            </button>

            <button
              type="button"
              onClick={() => adjustZoom(ZOOM_STEP)}
              disabled={zoom >= MAX_ZOOM}
              aria-label="Zoom in"
              className="rounded-full p-2 text-zinc-300 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ZoomIn className="h-4 w-4" />
            </button>

            <span className="mx-1.5 h-4 w-px bg-white/15" />

            <a
              href={fullImageUrl(match.photo_id)}
              download={downloadFilename}
              aria-label="Download photo"
              title="Download photo"
              className="rounded-full p-2 text-zinc-300 transition hover:bg-white/10 hover:text-emerald-400"
            >
              <Download className="h-4 w-4" />
            </a>
          </div>

          {/* Bottom-Right Faces Strip (Apple Photos style) */}
          <div className="flex min-w-0 justify-center lg:justify-end">
            {photoFaces.length > 0 && (
              <div className="pointer-events-auto flex max-w-[484px] snap-x snap-mandatory items-start gap-1 overflow-x-auto px-1 py-1 [scrollbar-width:thin]">
                {[...photoFaces]
                  .sort(
                    (a, b) =>
                      Number(Boolean(b.person?.name)) -
                      Number(Boolean(a.person?.name))
                  )
                  .map((face) => {
                    const matchedPerson = face.person;
                    const matchedName = matchedPerson?.name;
                    return (
                      <button
                        key={face.face_id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectIndex(null);
                          if (matchedPerson) {
                            router.push(`/people/${matchedPerson.id}`);
                          } else {
                            router.push(`/?face_id=${face.face_id}`);
                          }
                        }}
                        title={
                          matchedPerson
                            ? `${matchedPerson.name} — View person details`
                            : "Search this face & save person"
                        }
                        className="group/face flex w-11 shrink-0 snap-start flex-col items-center gap-1 text-center"
                      >
                        <div
                          className={`relative h-8 w-8 overflow-hidden rounded-full bg-zinc-900 shadow-md transition duration-150 group-hover/face:scale-105 ${
                            matchedName
                              ? "ring-1 ring-white/95 group-hover/face:ring-emerald-400"
                              : "ring-1 ring-white/75 group-hover/face:ring-sky-400"
                          }`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={faceCropUrl(face.face_id)}
                            alt={matchedName ?? "Detected face"}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover/face:opacity-100">
                            <Search className="h-3 w-3 text-white" />
                          </span>
                        </div>
                        {matchedName && (
                          <span className="w-full truncate text-[10px] font-medium text-zinc-100 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
                            {matchedName}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
