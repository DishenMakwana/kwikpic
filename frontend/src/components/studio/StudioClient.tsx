"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Clapperboard,
  Download,
  Loader2,
  Plus,
  RotateCcw,
  Shuffle,
  X,
} from "lucide-react";
import { PageTransition } from "@/components/PageTransition";
import { Sidebar } from "@/components/Sidebar";
import { InteractiveCollageStage } from "@/components/studio/InteractiveCollageStage";
import { InteractiveSlideshowStage } from "@/components/studio/InteractiveSlideshowStage";
import { StudioGalleryPickerModal } from "@/components/studio/StudioGalleryPickerModal";
import {
  ASPECT_RATIO_PRESETS,
  getCanvasDimensions,
  renderCollageCanvas,
} from "@/components/studio/collageRenderer";
import { exportSlideshowVideo } from "@/components/studio/slideshowRenderer";
import { fetchAlbums, fetchStats, fullImageUrl, thumbnailUrl } from "@/lib/api";
import { fetchStudioPhotos, getCachedStudioPhotos } from "@/lib/studioService";
import { toast } from "@/lib/toast";
import type { AlbumSummary, LibraryStats } from "@/types/face-search";
import type {
  AspectRatioPreset,
  CollageExportFormat,
  CollageLayout,
  CollageSlotTransform,
  SlideFitMode,
  SlideshowTransition,
  StudioClientProps,
  StudioMode,
  StudioPhotoItem,
  StudioTheme,
  VideoResolutionPreset,
} from "@/types/studio";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

export function StudioClient({
  initialStats,
  initialAlbums,
  initialStudioData,
  initialAlbumId,
  initialIds,
  initialMode = "collage",
}: StudioClientProps): JSX.Element {
  const router = useRouter();
  const searchParams = useSearchParams();

  const cached =
    initialStudioData ?? getCachedStudioPhotos(initialIds, initialAlbumId);

  const [collapsed, setCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [albums, setAlbums] = useState<AlbumSummary[]>(initialAlbums);
  const [photos, setPhotos] = useState<StudioPhotoItem[]>(cached?.photos ?? []);
  const [title, setTitle] = useState<string>(cached?.title ?? "KwikPic Studio");
  const mode: StudioMode = initialMode;
  const [layout, setLayout] = useState<CollageLayout>("bento");
  const [aspectRatio, setAspectRatio] = useState<AspectRatioPreset>("1:1");
  const [theme, setTheme] = useState<StudioTheme>("midnight");
  const [gap, setGap] = useState<number>(14);
  const [radius, setRadius] = useState<number>(16);
  const [showFooter, setShowFooter] = useState<boolean>(true);
  const [showSafeZone, setShowSafeZone] = useState<boolean>(false);
  const [exportFormat, setExportFormat] = useState<CollageExportFormat>("png");
  const [slotCount, setSlotCount] = useState<number>(() =>
    Math.min(9, Math.max(1, (cached?.photos ?? []).length || 4))
  );
  const [slotTransforms, setSlotTransforms] = useState<
    Record<number, CollageSlotTransform>
  >({});
  const [pickerState, setPickerState] = useState<{
    open: boolean;
    mode: "pick" | "replace";
    replaceSlotIndex: number | null;
  }>({ open: false, mode: "pick", replaceSlotIndex: null });

  const [secondsPerSlide, setSecondsPerSlide] = useState<number>(3);
  const [transition, setTransition] =
    useState<SlideshowTransition>("crossfade");
  const [kenBurns, setKenBurns] = useState<boolean>(true);
  const [showCaptions, setShowCaptions] = useState<boolean>(true);
  const [playing, setPlaying] = useState<boolean>(true);
  const [defaultFitMode, setDefaultFitMode] = useState<SlideFitMode>("cover");
  const [videoResolution, setVideoResolution] =
    useState<VideoResolutionPreset>("1080p");

  const [loadingImages, setLoadingImages] = useState<boolean>(false);
  const [imagesById, setImagesById] = useState<Record<number, HTMLImageElement>>(
    {}
  );
  const [exporting, setExporting] = useState<boolean>(false);
  const [exportPct, setExportPct] = useState<number>(0);

  const imagesCacheRef = useRef<Record<number, HTMLImageElement>>({});

  const loadedImages = useMemo(
    () =>
      photos
        .slice(0, 25)
        .map((p) => imagesById[p.photo_id])
        .filter((x): x is HTMLImageElement => Boolean(x)),
    [photos, imagesById]
  );

  useEffect(() => {
    if (!stats || albums.length === 0) {
      Promise.all([
        stats ? Promise.resolve(stats) : fetchStats().catch(() => null),
        albums.length > 0
          ? Promise.resolve({ albums })
          : fetchAlbums().catch(() => ({ albums: [] })),
      ]).then(([stRes, albRes]) => {
        if (stRes) setStats(stRes);
        if (albRes.albums.length > 0) setAlbums(albRes.albums);
      });
    }
  }, [albums, stats]);

  const handleLoadAlbum = useCallback(
    async (albumId: number) => {
      try {
        const res = await fetchStudioPhotos({ albumId });
        setPhotos(res.photos);
        setTitle(res.title);
        setSlotCount(Math.min(9, Math.max(1, res.photos.length || 4)));
        setSlotTransforms({});
        const next = new URLSearchParams(searchParams.toString());
        next.set("album_id", String(albumId));
        next.delete("ids");
        const basePath = mode === "slideshow" ? "/slideshow" : "/collage";
        router.replace(`${basePath}?${next.toString()}`, { scroll: false });
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to load album in Studio"
        );
      }
    },
    [mode, router, searchParams]
  );

  // Preload HTMLImageElements for current studio photos
  useEffect(() => {
    let active = true;
    const targetPhotos = photos.slice(0, 25);
    if (targetPhotos.length === 0) {
      setLoadingImages(false);
      return;
    }

    const missing = targetPhotos.filter(
      (p) => !imagesCacheRef.current[p.photo_id]
    );
    if (missing.length === 0) {
      setImagesById({ ...imagesCacheRef.current });
      setLoadingImages(false);
      return;
    }

    setLoadingImages(true);
    Promise.all(
      missing.map(async (p) => {
        try {
          const img = await loadImage(fullImageUrl(p.photo_id));
          return { id: p.photo_id, img };
        } catch {
          return null;
        }
      })
    )
      .then((results) => {
        if (!active) return;
        for (const entry of results) {
          if (entry) {
            imagesCacheRef.current[entry.id] = entry.img;
          }
        }
        setImagesById({ ...imagesCacheRef.current });
      })
      .finally(() => {
        if (active) setLoadingImages(false);
      });
    return () => {
      active = false;
    };
  }, [photos]);

  const handleShuffle = () => {
    setPhotos((prev) => {
      const copy = [...prev];
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    });
    setSlotTransforms({});
  };

  const handleChangeSlotTransform = useCallback(
    (slotIndex: number, next: CollageSlotTransform) => {
      setSlotTransforms((prev) => ({ ...prev, [slotIndex]: next }));
    },
    []
  );

  const handleSwapSlots = useCallback((fromIndex: number, toIndex: number) => {
    setPhotos((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length
      ) {
        return prev;
      }
      const copy = [...prev];
      [copy[fromIndex], copy[toIndex]] = [copy[toIndex], copy[fromIndex]];
      return copy;
    });
    setSlotTransforms((prev) => {
      const next = { ...prev };
      const fromT = prev[fromIndex];
      const toT = prev[toIndex];
      if (toT) {
        next[fromIndex] = toT;
      } else {
        delete next[fromIndex];
      }
      if (fromT) {
        next[toIndex] = fromT;
      } else {
        delete next[toIndex];
      }
      return next;
    });
  }, []);

  const handleOpenGalleryPicker = useCallback(() => {
    setPickerState({ open: true, mode: "pick", replaceSlotIndex: null });
  }, []);

  const handleRequestReplaceSlot = useCallback((slotIndex: number) => {
    setPickerState({ open: true, mode: "replace", replaceSlotIndex: slotIndex });
  }, []);

  const handleConfirmPick = useCallback(
    (selected: StudioPhotoItem[]) => {
      if (selected.length === 0) return;
      setPhotos((prev) => {
        const existingIds = new Set(prev.map((p) => p.photo_id));
        const added = selected.filter((p) => !existingIds.has(p.photo_id));
        const next = prev.length === 0 ? selected : [...prev, ...added];
        setSlotCount((c) =>
          prev.length === 0
            ? Math.min(9, Math.max(1, next.length))
            : Math.min(9, Math.max(c, next.length))
        );
        return next;
      });
      toast.success(
        `Added ${selected.length} photo${selected.length === 1 ? "" : "s"} to Studio`
      );
    },
    []
  );

  const handleConfirmReplace = useCallback(
    (photo: StudioPhotoItem) => {
      const targetIdx = pickerState.replaceSlotIndex;
      if (targetIdx === null) return;
      setPhotos((prev) => {
        const copy = [...prev];
        if (targetIdx < copy.length) {
          copy[targetIdx] = photo;
        } else {
          copy.push(photo);
        }
        return copy;
      });
      setSlotTransforms((prev) => {
        const next = { ...prev };
        delete next[targetIdx];
        return next;
      });
      toast.success("Replaced slot photo");
    },
    [pickerState.replaceSlotIndex]
  );

  const handleRemovePhoto = useCallback((removeIdx: number) => {
    setPhotos((prev) => {
      const next = prev.filter((_, i) => i !== removeIdx);
      setSlotCount((c) => Math.max(1, Math.min(c, next.length || 1)));
      return next;
    });
    setSlotTransforms({});
  }, []);

  const handleExport = async () => {
    if (loadedImages.length === 0) {
      toast.error("Load at least 1 photo first.");
      return;
    }
    setExporting(true);
    setExportPct(0);
    try {
      if (mode === "collage") {
        const activeImages = photos
          .slice(0, slotCount)
          .map((p) => imagesById[p.photo_id])
          .filter((x): x is HTMLImageElement => Boolean(x));
        if (activeImages.length === 0) {
          throw new Error("Photos are still loading");
        }
        const exportCanvas = document.createElement("canvas");
        renderCollageCanvas(exportCanvas, activeImages, {
          layout,
          aspectRatio,
          theme,
          gap,
          radius,
          title,
          showFooter,
          longEdge: 2400,
          slotTransforms,
        });
        const mime =
          exportFormat === "jpeg"
            ? "image/jpeg"
            : exportFormat === "webp"
              ? "image/webp"
              : "image/png";
        const quality = exportFormat === "png" ? undefined : 0.92;
        const blob = await new Promise<Blob | null>((resolve) =>
          exportCanvas.toBlob(resolve, mime, quality)
        );
        if (!blob) throw new Error(`Failed to render collage ${exportFormat.toUpperCase()}`);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        const ext = exportFormat === "jpeg" ? "jpg" : exportFormat;
        a.download = `${title.trim().replace(/\s+/g, "-").toLowerCase() || "collage"}.${ext}`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success(
          `Downloaded 2400px collage (${exportFormat.toUpperCase()})!`
        );
      } else {
        const { blob, ext } = await exportSlideshowVideo(loadedImages, photos, {
          aspectRatio,
          secondsPerSlide,
          transition,
          kenBurns,
          showCaptions,
          title,
          slotTransforms,
          defaultFitMode,
          resolution: videoResolution,
          onProgress: setExportPct,
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${title.trim().replace(/\s+/g, "-").toLowerCase() || "slideshow"}.${ext}`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success(`Downloaded slideshow video (.${ext})!`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
      setExportPct(0);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100 lg:h-screen lg:overflow-hidden lg:flex-row">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((p) => !p)}
        stats={stats}
      />

      <main className="min-w-0 flex-1 p-3 sm:p-4 lg:flex lg:h-full lg:flex-col lg:overflow-hidden">
        <PageTransition className="flex w-full flex-col gap-3.5 lg:h-full lg:min-h-0">
          {/* Top Bar */}
          <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#111214] px-5 py-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                <Clapperboard className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-zinc-100">
                  {mode === "collage" ? "Collage Studio" : "Slideshow Video Studio"}
                </h1>
                <p className="text-xs text-zinc-400">
                  {photos.length > 0
                    ? `${photos.length} photos loaded · 100% local browser render`
                    : "Click Pick from Gallery to select photos or load an Album"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleOpenGalleryPicker}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20"
              >
                <Plus className="h-3.5 w-3.5" />
                Pick from Gallery
              </button>

              {photos.length > 1 && (
                <button
                  type="button"
                  onClick={handleShuffle}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950 px-3 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  Shuffle
                </button>
              )}

              <button
                type="button"
                disabled={exporting || loadedImages.length === 0}
                onClick={() => void handleExport()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {exporting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {mode === "slideshow"
                      ? `Rendering ${exportPct}%`
                      : "Exporting..."}
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    {mode === "collage"
                      ? `Download ${exportFormat.toUpperCase()}`
                      : "Export Video"}
                  </>
                )}
              </button>
            </div>
          </header>

          {/* Workspace */}
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
            {/* Live Canvas Preview */}
            <div className="flex h-full min-h-[420px] flex-col items-center justify-between rounded-2xl border border-white/[0.08] bg-[#111214] p-4 lg:min-h-0">
              {loadingImages && loadedImages.length === 0 ? (
                <div className="flex flex-1 items-center justify-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                  Loading high-res frames...
                </div>
              ) : mode === "collage" ? (
                <InteractiveCollageStage
                  photos={photos}
                  imagesById={imagesById}
                  slotCount={slotCount}
                  onChangeSlotCount={setSlotCount}
                  layout={layout}
                  onChangeLayout={setLayout}
                  aspectRatio={aspectRatio}
                  theme={theme}
                  gap={gap}
                  radius={radius}
                  title={title}
                  showFooter={showFooter}
                  showSafeZone={showSafeZone}
                  slotTransforms={slotTransforms}
                  onChangeSlotTransform={handleChangeSlotTransform}
                  onSwapSlots={handleSwapSlots}
                  onRequestReplaceSlot={handleRequestReplaceSlot}
                  onOpenGalleryPicker={handleOpenGalleryPicker}
                />
              ) : (
                <InteractiveSlideshowStage
                  photos={photos}
                  imagesById={imagesById}
                  aspectRatio={aspectRatio}
                  secondsPerSlide={secondsPerSlide}
                  transition={transition}
                  kenBurns={kenBurns}
                  showCaptions={showCaptions}
                  showSafeZone={showSafeZone}
                  title={title}
                  playing={playing}
                  onTogglePlaying={() => setPlaying((p) => !p)}
                  defaultFitMode={defaultFitMode}
                  slotTransforms={slotTransforms}
                  onChangeSlotTransform={handleChangeSlotTransform}
                  onSwapSlides={handleSwapSlots}
                  onRequestReplaceSlide={handleRequestReplaceSlot}
                  onOpenGalleryPicker={handleOpenGalleryPicker}
                />
              )}
            </div>

            {/* Right Controls */}
            <aside className="flex h-full min-h-0 flex-col gap-3.5 overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#111214] p-4 text-xs">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                  Title / Caption
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl border border-white/[0.08] bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/50 focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-[11px] font-medium text-zinc-400">
                    Aspect Ratio &amp; Platform
                  </label>
                  <span className="font-mono text-[10px] text-zinc-500">
                    {(() => {
                      const d = getCanvasDimensions(
                        aspectRatio,
                        mode === "collage"
                          ? 2400
                          : videoResolution === "1080p"
                            ? 1920
                            : 1280
                      );
                      return `${d.width}×${d.height}`;
                    })()}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {ASPECT_RATIO_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setAspectRatio(preset.id)}
                      title={preset.platformHint}
                      className={`flex flex-col items-center rounded-lg border px-1 py-1.5 leading-tight transition ${
                        aspectRatio === preset.id
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                          : "border-white/[0.08] bg-zinc-950 text-zinc-300 hover:border-white/20"
                      }`}
                    >
                      <span className="text-[11px] font-semibold">
                        {preset.label}
                      </span>
                      <span className="mt-0.5 text-[9px] text-zinc-400">
                        {preset.shortTag}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[10px] text-zinc-500">
                  {
                    ASPECT_RATIO_PRESETS.find((p) => p.id === aspectRatio)
                      ?.platformHint
                  }
                </p>
                {aspectRatio === "9:16" && (
                  <label className="mt-2 flex items-center justify-between rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-1.5 text-[11px]">
                    <span className="text-amber-200">
                      Story / WA Safe-Zone Guide
                    </span>
                    <input
                      type="checkbox"
                      checked={showSafeZone}
                      onChange={(e) => setShowSafeZone(e.target.checked)}
                      className="accent-amber-400"
                    />
                  </label>
                )}
              </div>

              {mode === "collage" ? (
                <>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="text-[11px] font-medium text-zinc-400">
                        Active Photos ({Math.min(slotCount, photos.length)}/{photos.length})
                      </label>
                      <div className="flex items-center gap-2">
                        {Object.keys(slotTransforms).length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSlotTransforms({})}
                            className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-300 hover:text-amber-200"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Reset Edits
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleOpenGalleryPicker}
                          className="inline-flex items-center gap-0.5 text-[10px] font-medium text-emerald-400 hover:text-emerald-300"
                        >
                          <Plus className="h-3 w-3" />
                          Add
                        </button>
                      </div>
                    </div>
                    {photos.length > 0 ? (
                      <div className="grid grid-cols-5 gap-1.5">
                        {photos.slice(0, 10).map((p, idx) => {
                          const inCollage = idx < slotCount;
                          return (
                            <div
                              key={`${p.photo_id}-${idx}`}
                              className={`group relative aspect-square overflow-hidden rounded-lg border ${
                                inCollage
                                  ? "border-emerald-500/40"
                                  : "border-white/[0.06] opacity-45"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleRequestReplaceSlot(idx)}
                                title={`Replace slot ${idx + 1}`}
                                className="h-full w-full"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={thumbnailUrl(p.photo_id)}
                                  alt={p.filename}
                                  className="h-full w-full object-cover"
                                />
                              </button>
                              <span className="pointer-events-none absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1 text-[9px] font-semibold text-zinc-200">
                                {idx + 1}
                              </span>
                              {photos.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemovePhoto(idx)}
                                  aria-label={`Remove photo ${idx + 1}`}
                                  className="absolute right-0.5 top-0.5 hidden h-4 w-4 items-center justify-center rounded-full bg-black/75 text-zinc-200 hover:bg-rose-500 group-hover:flex"
                                >
                                  <X className="h-2.5 w-2.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="rounded-xl border border-dashed border-white/[0.08] py-3 text-center text-[11px] text-zinc-500">
                        No photos selected yet
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-zinc-400">
                      Theme
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        ["midnight", "cream", "emerald", "white"] as StudioTheme[]
                      ).map((th) => (
                        <button
                          key={th}
                          type="button"
                          onClick={() => setTheme(th)}
                          className={`rounded-lg border py-1.5 capitalize transition ${
                            theme === th
                              ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                              : "border-white/[0.08] bg-zinc-950 text-zinc-300"
                          }`}
                        >
                          {th}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                      <span>Spacing</span>
                      <span>{gap}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={36}
                      value={gap}
                      onChange={(e) => setGap(Number(e.target.value))}
                      className="w-full accent-emerald-400"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                      <span>Corner Radius</span>
                      <span>{radius}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={36}
                      value={radius}
                      onChange={(e) => setRadius(Number(e.target.value))}
                      className="w-full accent-emerald-400"
                    />
                  </div>

                  <label className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-zinc-950/70 px-3 py-2">
                    <span className="text-zinc-300">Show Title Footer</span>
                    <input
                      type="checkbox"
                      checked={showFooter}
                      onChange={(e) => setShowFooter(e.target.checked)}
                      className="accent-emerald-400"
                    />
                  </label>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="text-[11px] font-medium text-zinc-400">
                        Export Format
                      </label>
                      <span className="text-[10px] text-zinc-500">
                        {exportFormat === "jpeg"
                          ? "Best for IG / WA / YT"
                          : exportFormat === "webp"
                            ? "Smallest file"
                            : "Lossless quality"}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "png", label: "PNG" },
                          { id: "jpeg", label: "JPEG" },
                          { id: "webp", label: "WebP" },
                        ] as { id: CollageExportFormat; label: string }[]
                      ).map((fmt) => (
                        <button
                          key={fmt.id}
                          type="button"
                          onClick={() => setExportFormat(fmt.id)}
                          className={`rounded-lg border py-1.5 font-medium transition ${
                            exportFormat === fmt.id
                              ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                              : "border-white/[0.08] bg-zinc-950 text-zinc-300 hover:border-white/20"
                          }`}
                        >
                          {fmt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                      <span>Slide Duration</span>
                      <span>{secondsPerSlide}s</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={6}
                      step={0.5}
                      value={secondsPerSlide}
                      onChange={(e) => setSecondsPerSlide(Number(e.target.value))}
                      className="w-full accent-emerald-400"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-zinc-400">
                      Transition
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(["crossfade", "cut"] as SlideshowTransition[]).map(
                        (tr) => (
                          <button
                            key={tr}
                            type="button"
                            onClick={() => setTransition(tr)}
                            className={`rounded-lg border py-1.5 capitalize transition ${
                              transition === tr
                                ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                                : "border-white/[0.08] bg-zinc-950 text-zinc-300"
                            }`}
                          >
                            {tr}
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-zinc-400">
                      Image Framing (Fit)
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { k: "cover", l: "Fill Frame" },
                          { k: "contain-blur", l: "Fit + Blur" },
                          { k: "contain-dark", l: "Fit Dark" },
                        ] as { k: SlideFitMode; l: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.k}
                          type="button"
                          onClick={() => setDefaultFitMode(opt.k)}
                          className={`rounded-lg border py-1.5 text-[11px] font-medium transition ${
                            defaultFitMode === opt.k
                              ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                              : "border-white/[0.08] bg-zinc-950 text-zinc-300 hover:border-white/20"
                          }`}
                        >
                          {opt.l}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-zinc-400">
                      Export Quality
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { k: "1080p", l: "1080p Full HD" },
                          { k: "720p", l: "720p Fast" },
                        ] as { k: VideoResolutionPreset; l: string }[]
                      ).map((res) => (
                        <button
                          key={res.k}
                          type="button"
                          onClick={() => setVideoResolution(res.k)}
                          className={`rounded-lg border py-1.5 text-[11px] font-medium transition ${
                            videoResolution === res.k
                              ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                              : "border-white/[0.08] bg-zinc-950 text-zinc-300 hover:border-white/20"
                          }`}
                        >
                          {res.l}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-zinc-950/70 px-3 py-2">
                    <span className="text-zinc-300">Ken Burns Zoom</span>
                    <input
                      type="checkbox"
                      checked={kenBurns}
                      onChange={(e) => setKenBurns(e.target.checked)}
                      className="accent-emerald-400"
                    />
                  </label>

                  <label className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-zinc-950/70 px-3 py-2">
                    <span className="text-zinc-300">Show Captions</span>
                    <input
                      type="checkbox"
                      checked={showCaptions}
                      onChange={(e) => setShowCaptions(e.target.checked)}
                      className="accent-emerald-400"
                    />
                  </label>
                </>
              )}
            </aside>
          </div>
        </PageTransition>
      </main>

      <StudioGalleryPickerModal
        open={pickerState.open}
        mode={pickerState.mode}
        maxSelect={9}
        existingIds={photos.map((p) => p.photo_id)}
        folders={stats?.synced_folders ?? []}
        albums={albums}
        onClose={() =>
          setPickerState({
            open: false,
            mode: "pick",
            replaceSlotIndex: null,
          })
        }
        onConfirmPick={handleConfirmPick}
        onConfirmReplace={handleConfirmReplace}
        onSelectAlbum={(albumId) => void handleLoadAlbum(albumId)}
      />
    </div>
  );
}
