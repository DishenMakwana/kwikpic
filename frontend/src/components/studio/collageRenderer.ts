import type {
  AspectRatioPreset,
  AspectRatioPresetMeta,
  CollageLayout,
  CollageSlotTransform,
  SlotRect,
  StudioTheme,
} from "@/types/studio";

export const ASPECT_RATIO_PRESETS: AspectRatioPresetMeta[] = [
  {
    id: "1:1",
    label: "1:1",
    shortTag: "Square",
    platformHint: "Instagram Square · WhatsApp DP · LinkedIn",
  },
  {
    id: "4:5",
    label: "4:5",
    shortTag: "IG Post",
    platformHint: "Instagram Portrait · Facebook · LinkedIn",
  },
  {
    id: "9:16",
    label: "9:16",
    shortTag: "Story / WA",
    platformHint: "IG Story · WhatsApp Status · Reels · Shorts",
  },
  {
    id: "3:4",
    label: "3:4",
    shortTag: "IG Grid",
    platformHint: "Instagram Profile Grid · Classic 3:4",
  },
  {
    id: "2:3",
    label: "2:3",
    shortTag: "Pinterest",
    platformHint: "Pinterest Pin · 4×6 Vertical Print",
  },
  {
    id: "16:9",
    label: "16:9",
    shortTag: "YouTube",
    platformHint: "YouTube · Widescreen TV · X Landscape",
  },
  {
    id: "3:2",
    label: "3:2",
    shortTag: "DSLR",
    platformHint: "Classic 35mm DSLR · 4×6 Print",
  },
  {
    id: "1.91:1",
    label: "1.91:1",
    shortTag: "Link Card",
    platformHint: "IG Landscape · LinkedIn/FB Share Card",
  },
];

export const DEFAULT_SLOT_TRANSFORM: CollageSlotTransform = {
  zoom: 1,
  panX: 0,
  panY: 0,
  rotationDeg: 0,
  brightness: 100,
  contrast: 100,
  saturate: 100,
};

const THEME_PALETTES: Record<
  StudioTheme,
  { bg: string; card: string; text: string; muted: string }
> = {
  midnight: {
    bg: "#09090b",
    card: "#141418",
    text: "#f4f4f5",
    muted: "#a1a1aa",
  },
  cream: {
    bg: "#f5f0e6",
    card: "#fffdf9",
    text: "#1c1917",
    muted: "#78716c",
  },
  emerald: {
    bg: "#041c15",
    card: "#082f24",
    text: "#ecfdf5",
    muted: "#6ee7b7",
  },
  white: {
    bg: "#ffffff",
    card: "#f4f4f5",
    text: "#09090b",
    muted: "#71717a",
  },
};

export function getCanvasDimensions(
  aspectRatio: AspectRatioPreset,
  longEdge = 1600
): { width: number; height: number } {
  switch (aspectRatio) {
    case "4:5":
      return { width: Math.round(longEdge * 0.8), height: longEdge };
    case "9:16":
      return { width: Math.round((longEdge * 9) / 16), height: longEdge };
    case "3:4":
      return { width: Math.round((longEdge * 3) / 4), height: longEdge };
    case "2:3":
      return { width: Math.round((longEdge * 2) / 3), height: longEdge };
    case "16:9":
      return { width: longEdge, height: Math.round((longEdge * 9) / 16) };
    case "3:2":
      return { width: longEdge, height: Math.round((longEdge * 2) / 3) };
    case "1.91:1":
      return { width: longEdge, height: Math.round(longEdge / 1.91) };
    case "1:1":
    default:
      return { width: longEdge, height: longEdge };
  }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius = 0,
  transform?: CollageSlotTransform
): void {
  const tr = transform ?? DEFAULT_SLOT_TRANSFORM;
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;

  ctx.save();
  if (radius > 0) {
    drawRoundedRectPath(ctx, x, y, w, h, radius);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }

  ctx.filter = `brightness(${tr.brightness}%) contrast(${tr.contrast}%) saturate(${tr.saturate}%)`;
  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.translate(cx, cy);
  if (tr.rotationDeg) {
    ctx.rotate((tr.rotationDeg * Math.PI) / 180);
  }
  const rotated90 = Math.abs(tr.rotationDeg % 180) === 90;
  const boxW = rotated90 ? h : w;
  const boxH = rotated90 ? w : h;

  const baseScale = Math.max(boxW / iw, boxH / ih) * Math.max(1, tr.zoom);
  const drawW = iw * baseScale;
  const drawH = ih * baseScale;
  const maxPanX = Math.max(0, (drawW - boxW) / 2);
  const maxPanY = Math.max(0, (drawH - boxH) / 2);
  const offsetX = tr.panX * maxPanX;
  const offsetY = tr.panY * maxPanY;

  ctx.drawImage(img, -drawW / 2 + offsetX, -drawH / 2 + offsetY, drawW, drawH);
  ctx.restore();
}

export function computeCollageSlots(
  layout: CollageLayout,
  count: number,
  width: number,
  height: number,
  opts: { gap: number; showFooter: boolean; title: string }
): SlotRect[] {
  const scale = width / 1200;
  const pad = Math.round(36 * scale);
  const footerH =
    opts.showFooter && opts.title.trim() ? Math.round(64 * scale) : 0;
  const gap = Math.round(opts.gap * scale);
  const x0 = pad;
  const y0 = pad;
  const areaW = width - pad * 2;
  const areaH = height - pad * 2 - footerH;
  const n = Math.max(1, Math.min(count, 9));

  if (layout === "bento" && n >= 3) {
    const slots: SlotRect[] = [];
    const leftW = areaW * 0.56 - gap / 2;
    const rightX = x0 + leftW + gap;
    const rightW = areaW - leftW - gap;
    slots.push({ x: x0, y: y0, w: leftW, h: areaH });

    const rightCount = Math.min(n - 1, 4);
    const cellH = (areaH - gap * (rightCount - 1)) / rightCount;
    for (let i = 0; i < rightCount; i += 1) {
      slots.push({
        x: rightX,
        y: y0 + i * (cellH + gap),
        w: rightW,
        h: cellH,
      });
    }
    return slots;
  }

  if (layout === "split") {
    const slots: SlotRect[] = [];
    const rows = Math.min(n, 4);
    const cellH = (areaH - gap * (rows - 1)) / rows;
    for (let i = 0; i < rows; i += 1) {
      slots.push({ x: x0, y: y0 + i * (cellH + gap), w: areaW, h: cellH });
    }
    return slots;
  }

  if (layout === "filmstrip") {
    const slots: SlotRect[] = [];
    const cols = Math.min(n, 4);
    const cellW = (areaW - gap * (cols - 1)) / cols;
    for (let i = 0; i < cols; i += 1) {
      slots.push({ x: x0 + i * (cellW + gap), y: y0, w: cellW, h: areaH });
    }
    return slots;
  }

  if (layout === "editorial" && n >= 2) {
    const slots: SlotRect[] = [];
    const topH = areaH * 0.58 - gap / 2;
    const botY = y0 + topH + gap;
    const botH = areaH - topH - gap;
    slots.push({ x: x0, y: y0, w: areaW, h: topH });
    const botCount = Math.min(n - 1, 4);
    const cellW = (areaW - gap * (botCount - 1)) / botCount;
    for (let i = 0; i < botCount; i += 1) {
      slots.push({
        x: x0 + i * (cellW + gap),
        y: botY,
        w: cellW,
        h: botH,
      });
    }
    return slots;
  }

  // Classic grid / polaroid
  const cols = n === 1 ? 1 : n <= 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const cellW = (areaW - gap * (cols - 1)) / cols;
  const cellH = (areaH - gap * (rows - 1)) / rows;
  const tilts = [-2.2, 1.8, -1.4, 2.1, -1.7, 1.3, -2.0, 1.5, -1.1];

  const slots: SlotRect[] = [];
  for (let i = 0; i < n; i += 1) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    slots.push({
      x: x0 + c * (cellW + gap),
      y: y0 + r * (cellH + gap),
      w: cellW,
      h: cellH,
      tiltDeg: layout === "polaroid" ? tilts[i % tilts.length] : 0,
    });
  }
  return slots;
}

export function renderCollageCanvas(
  canvas: HTMLCanvasElement,
  images: HTMLImageElement[],
  opts: {
    layout: CollageLayout;
    aspectRatio: AspectRatioPreset;
    theme: StudioTheme;
    gap: number;
    radius: number;
    title: string;
    showFooter: boolean;
    longEdge?: number;
    slotTransforms?: Record<number, CollageSlotTransform>;
  }
): void {
  const { width, height } = getCanvasDimensions(
    opts.aspectRatio,
    opts.longEdge ?? 1200
  );
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const palette = THEME_PALETTES[opts.theme];
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  const scale = width / 1200;
  const pad = Math.round(36 * scale);
  const footerH =
    opts.showFooter && opts.title.trim() ? Math.round(64 * scale) : 0;
  const radius = Math.round(opts.radius * scale);

  if (images.length === 0) {
    ctx.fillStyle = palette.muted;
    ctx.font = `500 ${Math.round(24 * scale)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(
      "Click + Pick from Gallery or choose an Album",
      width / 2,
      height / 2
    );
    return;
  }

  const slots = computeCollageSlots(opts.layout, images.length, width, height, {
    gap: opts.gap,
    showFooter: opts.showFooter,
    title: opts.title,
  });

  slots.forEach((slot, idx) => {
    const img = images[idx % images.length];
    const transform = opts.slotTransforms?.[idx];
    if (opts.layout === "polaroid") {
      const cx = slot.x + slot.w / 2;
      const cy = slot.y + slot.h / 2;
      const framePad = Math.round(12 * scale);
      const bottomPad = Math.round(34 * scale);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(((slot.tiltDeg ?? 0) * Math.PI) / 180);
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = Math.round(18 * scale);
      ctx.shadowOffsetY = Math.round(8 * scale);
      ctx.fillStyle =
        opts.theme === "cream" || opts.theme === "white"
          ? "#ffffff"
          : "#f4f4f5";
      drawRoundedRectPath(
        ctx,
        -slot.w / 2,
        -slot.h / 2,
        slot.w,
        slot.h,
        Math.max(4, radius / 2)
      );
      ctx.fill();
      ctx.shadowColor = "transparent";
      drawImageCover(
        ctx,
        img,
        -slot.w / 2 + framePad,
        -slot.h / 2 + framePad,
        slot.w - framePad * 2,
        slot.h - framePad - bottomPad,
        Math.max(2, radius / 3),
        transform
      );
      ctx.restore();
    } else {
      drawImageCover(
        ctx,
        img,
        slot.x,
        slot.y,
        slot.w,
        slot.h,
        radius,
        transform
      );
    }
  });

  if (footerH > 0) {
    ctx.fillStyle = palette.text;
    ctx.font = `600 ${Math.round(24 * scale)}px system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(opts.title.trim(), pad, height - pad - footerH / 2 + 6);

    ctx.fillStyle = palette.muted;
    ctx.font = `500 ${Math.round(16 * scale)}px system-ui, sans-serif`;
    ctx.textAlign = "right";
    ctx.fillText(
      `KwikPic Studio · ${images.length} photos`,
      width - pad,
      height - pad - footerH / 2 + 6
    );
  }
}
