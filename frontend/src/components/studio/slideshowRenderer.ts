import {
  DEFAULT_SLOT_TRANSFORM,
  getCanvasDimensions,
} from "@/components/studio/collageRenderer";
import type {
  AspectRatioPreset,
  CollageSlotTransform,
  SlideFitMode,
  SlideshowTransition,
  StudioPhotoItem,
  VideoResolutionPreset,
} from "@/types/studio";

function drawTransformedImage(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  img: HTMLImageElement,
  progress: number,
  alpha: number,
  slideIdx: number,
  kenBurns: boolean,
  transform: CollageSlotTransform,
  defaultFitMode: SlideFitMode
): void {
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  const rotRad = (transform.rotationDeg * Math.PI) / 180;
  const swapped =
    Math.abs(transform.rotationDeg) === 90 ||
    Math.abs(transform.rotationDeg) === 270;
  const effW = swapped ? ih : iw;
  const effH = swapped ? iw : ih;

  const fitMode = transform.fitMode ?? defaultFitMode;
  const kbZoom = kenBurns ? 1.0 + 0.08 * progress : 1.0;
  const dir = slideIdx % 2 === 0 ? 1 : -1;
  const kbPanX = kenBurns ? dir * 18 * (progress - 0.5) : 0;

  const filterStr =
    transform.brightness !== 100 ||
    transform.contrast !== 100 ||
    transform.saturate !== 100
      ? `brightness(${transform.brightness}%) contrast(${transform.contrast}%) saturate(${transform.saturate}%)`
      : "none";

  ctx.save();
  ctx.globalAlpha = alpha;

  if (fitMode === "contain-blur") {
    const bgScale = Math.max(width / effW, height / effH) * 1.12;
    ctx.save();
    ctx.translate(width / 2, height / 2);
    if (rotRad !== 0) ctx.rotate(rotRad);
    ctx.filter = "blur(26px) brightness(0.45)";
    ctx.drawImage(
      img,
      (-iw * bgScale) / 2,
      (-ih * bgScale) / 2,
      iw * bgScale,
      ih * bgScale
    );
    ctx.restore();
  }

  const baseScale =
    fitMode === "cover"
      ? Math.max(width / effW, height / effH)
      : Math.min(width / effW, height / effH);
  const totalScale = baseScale * transform.zoom * kbZoom;
  const dw = iw * totalScale;
  const dh = ih * totalScale;
  const maxPanX = Math.max(width * 0.45, (effW * totalScale - width) / 2);
  const maxPanY = Math.max(height * 0.45, (effH * totalScale - height) / 2);
  const offsetX = transform.panX * maxPanX + kbPanX;
  const offsetY = transform.panY * maxPanY;

  ctx.translate(width / 2 + offsetX, height / 2 + offsetY);
  if (rotRad !== 0) ctx.rotate(rotRad);
  if (filterStr !== "none") ctx.filter = filterStr;
  ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}

export function drawSlideshowFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  images: HTMLImageElement[],
  photos: StudioPhotoItem[],
  elapsedSec: number,
  opts: {
    secondsPerSlide: number;
    transition: SlideshowTransition;
    kenBurns: boolean;
    showCaptions: boolean;
    title: string;
    slotTransforms?: Record<number, CollageSlotTransform>;
    defaultFitMode?: SlideFitMode;
    activeSlideIndex?: number | null;
  }
): void {
  ctx.fillStyle = "#09090b";
  ctx.fillRect(0, 0, width, height);
  if (images.length === 0) return;

  const defaultFit = opts.defaultFitMode ?? "cover";
  const transforms = opts.slotTransforms ?? {};

  let idx: number;
  let slideProgress: number;
  let fadeRatio = 0;

  if (
    opts.activeSlideIndex !== undefined &&
    opts.activeSlideIndex !== null
  ) {
    idx = Math.max(0, Math.min(images.length - 1, opts.activeSlideIndex));
    slideProgress = 0.5;
  } else {
    const dur = Math.max(1.5, opts.secondsPerSlide);
    const totalSec = dur * images.length;
    const t = ((elapsedSec % totalSec) + totalSec) % totalSec;
    idx = Math.floor(t / dur) % images.length;
    slideProgress = (t % dur) / dur;
    const fadeSec =
      opts.transition === "crossfade" ? Math.min(0.6, dur * 0.25) : 0;
    fadeRatio = fadeSec / dur;
  }

  if (fadeRatio > 0 && slideProgress > 1 - fadeRatio && images.length > 1) {
    const nextIdx = (idx + 1) % images.length;
    const blend = (slideProgress - (1 - fadeRatio)) / fadeRatio;
    drawTransformedImage(
      ctx,
      width,
      height,
      images[idx],
      slideProgress,
      1 - blend,
      idx,
      opts.kenBurns,
      transforms[idx] ?? DEFAULT_SLOT_TRANSFORM,
      defaultFit
    );
    drawTransformedImage(
      ctx,
      width,
      height,
      images[nextIdx],
      blend * fadeRatio,
      blend,
      nextIdx,
      opts.kenBurns,
      transforms[nextIdx] ?? DEFAULT_SLOT_TRANSFORM,
      defaultFit
    );
  } else {
    drawTransformedImage(
      ctx,
      width,
      height,
      images[idx],
      slideProgress,
      1,
      idx,
      opts.kenBurns,
      transforms[idx] ?? DEFAULT_SLOT_TRANSFORM,
      defaultFit
    );
  }

  if (opts.showCaptions) {
    const photo = photos[idx];
    const grad = ctx.createLinearGradient(0, height * 0.72, 0, height);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, "rgba(0,0,0,0.72)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, height * 0.72, width, height * 0.28);

    const scale = width / 1280;
    const pad = Math.round(40 * scale);
    ctx.fillStyle = "#f4f4f5";
    ctx.font = `600 ${Math.round(28 * scale)}px system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.fillText(
      opts.title || photo?.folder_name || "KwikPic",
      pad,
      height - pad - 24 * scale
    );

    if (photo?.taken_at) {
      const d = new Date(photo.taken_at);
      if (!Number.isNaN(d.getTime())) {
        ctx.fillStyle = "#a1a1aa";
        ctx.font = `500 ${Math.round(18 * scale)}px system-ui, sans-serif`;
        ctx.fillText(
          d.toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
          pad,
          height - pad + 6 * scale
        );
      }
    }
  }
}

export async function exportSlideshowVideo(
  images: HTMLImageElement[],
  photos: StudioPhotoItem[],
  opts: {
    aspectRatio: AspectRatioPreset;
    secondsPerSlide: number;
    transition: SlideshowTransition;
    kenBurns: boolean;
    showCaptions: boolean;
    title: string;
    slotTransforms?: Record<number, CollageSlotTransform>;
    defaultFitMode?: SlideFitMode;
    resolution?: VideoResolutionPreset;
    onProgress: (pct: number) => void;
  }
): Promise<{ blob: Blob; ext: string }> {
  const longEdge = opts.resolution === "1080p" ? 1920 : 1280;
  const { width, height } = getCanvasDimensions(opts.aspectRatio, longEdge);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
    ? "video/webm;codecs=vp9"
    : MediaRecorder.isTypeSupported("video/webm")
      ? "video/webm"
      : "video/mp4";

  const stream = canvas.captureStream(30);
  const recorder = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: opts.resolution === "1080p" ? 8_000_000 : 5_000_000,
  });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const totalDurationMs =
    Math.max(1.5, opts.secondsPerSlide) * images.length * 1000;
  const donePromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mime }));
    };
  });

  recorder.start(250);
  const start = performance.now();

  await new Promise<void>((resolve) => {
    const step = (now: number) => {
      const elapsedMs = now - start;
      const pct = Math.min(
        100,
        Math.round((elapsedMs / totalDurationMs) * 100)
      );
      opts.onProgress(pct);

      drawSlideshowFrame(ctx, width, height, images, photos, elapsedMs / 1000, {
        secondsPerSlide: opts.secondsPerSlide,
        transition: opts.transition,
        kenBurns: opts.kenBurns,
        showCaptions: opts.showCaptions,
        title: opts.title,
        slotTransforms: opts.slotTransforms,
        defaultFitMode: opts.defaultFitMode,
      });

      if (elapsedMs >= totalDurationMs) {
        resolve();
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });

  recorder.stop();
  const blob = await donePromise;
  const ext = mime.includes("mp4") ? "mp4" : "webm";
  return { blob, ext };
}
