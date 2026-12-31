"use client";

import type { JSX } from "react";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Loader2,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { exportPhotosCopies, previewPhotosExport } from "@/lib/api";
import { toast } from "@/lib/toast";
import type {
  ExportCollisionPolicy,
  ExportCopiesModalProps,
  ExportFormat,
  ExportMetadataMode,
  ExportPreset,
  PhotoExportOptions,
  PhotoExportPreviewResponse,
} from "@/types/photo-export";

const PRESETS: Array<{
  id: ExportPreset;
  label: string;
  desc: string;
}> = [
  { id: "original", label: "Original", desc: "Unchanged bytes" },
  { id: "high", label: "High Quality", desc: "JPEG 92 · Full res" },
  { id: "balanced", label: "Balanced", desc: "JPEG 82 · 2048px" },
  { id: "small", label: "Small", desc: "WebP 75 · 1280px" },
  { id: "custom", label: "Custom", desc: "Format & size" },
];

const METADATA_MODES: Array<{
  id: ExportMetadataMode;
  label: string;
  desc: string;
}> = [
  {
    id: "preserve",
    label: "Preserve metadata",
    desc: "Keep EXIF, camera & GPS",
  },
  {
    id: "strip_location",
    label: "Remove location",
    desc: "Keep date & camera, strip GPS",
  },
  {
    id: "strip_all",
    label: "Remove all optional metadata",
    desc: "Clean pixels only",
  },
];

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function ExportCopiesModal({
  open,
  photoIds,
  title,
  singleFileMode = false,
  onClose,
}: ExportCopiesModalProps): JSX.Element | null {
  const [preset, setPreset] = useState<ExportPreset>("balanced");
  const [outputFormat, setOutputFormat] = useState<ExportFormat>("jpeg");
  const [quality, setQuality] = useState<number>(82);
  const [maxLongEdge, setMaxLongEdge] = useState<string>("2048");
  const [metadataMode, setMetadataMode] =
    useState<ExportMetadataMode>("preserve");
  const [keepOriginalName, setKeepOriginalName] = useState<boolean>(true);
  const [suffix, setSuffix] = useState<string>("");
  const [collisionPolicy, setCollisionPolicy] =
    useState<ExportCollisionPolicy>("rename");
  const [allowOfflinePreview, setAllowOfflinePreview] =
    useState<boolean>(false);

  const [preview, setPreview] = useState<PhotoExportPreviewResponse | null>(
    null
  );
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<boolean>(false);

  const parsedEdge = useMemo<number | null>(() => {
    const trimmed = maxLongEdge.trim();
    if (!trimmed) return null;
    const n = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(n)) return null;
    return n;
  }, [maxLongEdge]);

  const options = useMemo<PhotoExportOptions>(
    () => ({
      preset,
      output_format: outputFormat,
      quality,
      max_long_edge: parsedEdge,
      metadata_mode: metadataMode,
      keep_original_name: keepOriginalName,
      suffix,
      collision_policy: collisionPolicy,
      allow_offline_preview: allowOfflinePreview,
      single_file_if_one: singleFileMode && photoIds.length === 1,
    }),
    [
      allowOfflinePreview,
      collisionPolicy,
      keepOriginalName,
      metadataMode,
      outputFormat,
      parsedEdge,
      photoIds.length,
      preset,
      quality,
      singleFileMode,
      suffix,
    ]
  );

  useEffect(() => {
    if (!open || photoIds.length === 0) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setPreviewLoading(true);
      setPreviewError(null);
      try {
        const res = await previewPhotosExport(photoIds, options);
        if (!cancelled) setPreview(res);
      } catch (err) {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(
            err instanceof Error ? err.message : "Failed to preview export"
          );
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, photoIds, options]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !exporting) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, exporting, onClose]);

  const handleExport = async (): Promise<void> => {
    if (photoIds.length === 0 || exporting) return;
    setExporting(true);
    try {
      const summary = await exportPhotosCopies(photoIds, options);
      const parts: string[] = [
        `Exported ${summary.completed} photo${summary.completed === 1 ? "" : "s"} (${formatBytes(summary.total_bytes)})`,
      ];
      if (summary.offline_previews > 0) {
        parts.push(`${summary.offline_previews} from 2048px preview`);
      }
      if (summary.skipped > 0) {
        parts.push(`${summary.skipped} skipped`);
      }
      if (summary.failed > 0) {
        parts.push(`${summary.failed} failed`);
      }
      toast.success(parts.join(" · "));
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to export copies"
      );
    } finally {
      setExporting(false);
    }
  };

  if (!open) return null;

  const isOriginal = preset === "original";
  const canExport =
    !exporting &&
    !previewLoading &&
    !previewError &&
    (preview ? preview.eligible_count > 0 : photoIds.length > 0);

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        onClick={() => {
          if (!exporting) onClose();
        }}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-label="Export Copies"
          className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-[#121215] shadow-2xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
                <SlidersHorizontal className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  {title ||
                    `Export ${photoIds.length} Cop${photoIds.length === 1 ? "y" : "ies"}`}
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Originals on disk are never modified.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={exporting}
              onClick={onClose}
              aria-label="Close export modal"
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-xs">
            {/* Presets */}
            <div>
              <label className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Preset
              </label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {PRESETS.map((p) => {
                  const active = preset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPreset(p.id)}
                      className={`rounded-xl border px-3 py-2 text-left transition ${
                        active
                          ? "border-sky-400/60 bg-sky-500/15 text-sky-100"
                          : "border-white/[0.08] bg-zinc-900/60 text-zinc-300 hover:border-white/[0.16] hover:bg-zinc-900"
                      }`}
                    >
                      <div className="font-semibold">{p.label}</div>
                      <div className="mt-0.5 text-[10px] text-zinc-400">
                        {p.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Controls */}
            {preset === "custom" && (
              <div className="grid gap-3 rounded-xl border border-white/[0.08] bg-zinc-950/60 p-3.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                    Format
                  </label>
                  <div className="relative">
                    <select
                      value={outputFormat}
                      onChange={(e) =>
                        setOutputFormat(e.target.value as ExportFormat)
                      }
                      className="w-full appearance-none rounded-lg border border-white/[0.1] bg-zinc-900 py-1.5 pl-2.5 pr-8 text-xs text-zinc-100 transition hover:border-white/[0.2] focus:border-sky-400/70 focus:outline-none focus:ring-1 focus:ring-sky-400/30"
                    >
                      <option value="jpeg" className="bg-zinc-900 text-zinc-100">
                        JPEG (.jpg)
                      </option>
                      <option value="webp" className="bg-zinc-900 text-zinc-100">
                        WebP (.webp)
                      </option>
                      <option value="png" className="bg-zinc-900 text-zinc-100">
                        PNG (.png)
                      </option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                  </div>
                </div>

                <div>
                  <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-zinc-400">
                    <span>Quality</span>
                    <span className="font-mono text-zinc-200">
                      {outputFormat === "png" ? "Lossless" : quality}
                    </span>
                  </label>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    disabled={outputFormat === "png"}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                    className="mt-1.5 w-full accent-sky-400 disabled:opacity-40"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                    Max long edge (px)
                  </label>
                  <input
                    type="number"
                    min={64}
                    max={16384}
                    placeholder="Original size"
                    value={maxLongEdge}
                    onChange={(e) => setMaxLongEdge(e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-sky-400 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* Metadata Policy */}
            <div>
              <label className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Metadata Policy
              </label>
              <div className="grid gap-2 sm:grid-cols-3">
                {METADATA_MODES.map((m) => {
                  const active = metadataMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={isOriginal}
                      onClick={() => setMetadataMode(m.id)}
                      className={`rounded-xl border px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${
                        active
                          ? "border-sky-400/60 bg-sky-500/15 text-sky-100"
                          : "border-white/[0.08] bg-zinc-900/60 text-zinc-300 hover:border-white/[0.16]"
                      }`}
                    >
                      <div className="font-semibold">{m.label}</div>
                      <div className="mt-0.5 text-[10px] text-zinc-400">
                        {m.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
              {isOriginal && (
                <p className="mt-1.5 text-[11px] text-zinc-400">
                  Original mode copies bytes unchanged, including existing EXIF
                  and GPS.
                </p>
              )}
            </div>

            {/* Naming & Offline */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-zinc-950/60 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  File Naming
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
                  <input
                    type="checkbox"
                    checked={keepOriginalName}
                    onChange={(e) => setKeepOriginalName(e.target.checked)}
                    className="rounded border-white/20 bg-zinc-900 accent-sky-400"
                  />
                  <span>Keep original filename</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-zinc-400">
                      Suffix (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      placeholder="-share"
                      value={suffix}
                      onChange={(e) => setSuffix(e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-sky-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-zinc-400">
                      Duplicate names
                    </label>
                    <div className="relative">
                      <select
                        value={collisionPolicy}
                        onChange={(e) =>
                          setCollisionPolicy(
                            e.target.value as ExportCollisionPolicy
                          )
                        }
                        className="w-full appearance-none rounded-lg border border-white/[0.1] bg-zinc-900 py-1.5 pl-2.5 pr-8 text-xs text-zinc-100 transition hover:border-white/[0.2] focus:border-sky-400/70 focus:outline-none focus:ring-1 focus:ring-sky-400/30"
                      >
                        <option
                          value="rename"
                          className="bg-zinc-900 text-zinc-100"
                        >
                          Rename (_2, _3)
                        </option>
                        <option
                          value="skip"
                          className="bg-zinc-900 text-zinc-100"
                        >
                          Skip duplicate
                        </option>
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-zinc-950/60 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Source Coverage
                </div>
                <label className="flex cursor-pointer items-start gap-2 text-zinc-200">
                  <input
                    type="checkbox"
                    checked={allowOfflinePreview}
                    onChange={(e) => setAllowOfflinePreview(e.target.checked)}
                    className="mt-0.5 rounded border-white/20 bg-zinc-900 accent-sky-400"
                  />
                  <span>
                    Allow 2048px preview fallback
                    <span className="mt-0.5 block text-[10px] text-zinc-400">
                      Off by default. Uses cached WebP preview when original
                      drive is offline.
                    </span>
                  </span>
                </label>
              </div>
            </div>

            {/* Live Preview Summary */}
            <div className="rounded-xl border border-white/[0.08] bg-zinc-950/80 p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Export Summary
                </span>
                {previewLoading && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                )}
              </div>

              {previewError ? (
                <p className="text-xs text-rose-300">{previewError}</p>
              ) : preview ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-lg bg-white/[0.04] px-2.5 py-1.5">
                      <div className="text-[10px] text-zinc-400">Ready</div>
                      <div className="font-mono text-sm font-semibold text-emerald-300">
                        {preview.eligible_count}
                      </div>
                    </div>
                    <div className="rounded-lg bg-white/[0.04] px-2.5 py-1.5">
                      <div className="text-[10px] text-zinc-400">Originals</div>
                      <div className="font-mono text-sm font-semibold text-zinc-100">
                        {preview.original_count}
                      </div>
                    </div>
                    <div className="rounded-lg bg-white/[0.04] px-2.5 py-1.5">
                      <div className="text-[10px] text-zinc-400">
                        2048px Preview
                      </div>
                      <div className="font-mono text-sm font-semibold text-amber-300">
                        {preview.offline_preview_count}
                      </div>
                    </div>
                    <div className="rounded-lg bg-white/[0.04] px-2.5 py-1.5">
                      <div className="text-[10px] text-zinc-400">Est. Size</div>
                      <div className="font-mono text-sm font-semibold text-sky-300">
                        ~{formatBytes(preview.estimated_output_bytes)}
                      </div>
                    </div>
                  </div>

                  {preview.will_preserve_location && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                      <span>
                        Warning: {preview.gps_photo_count} photo
                        {preview.gps_photo_count === 1 ? "" : "s"} contain GPS
                        location data that will remain in the exported copies.
                      </span>
                    </div>
                  )}

                  {preview.warnings
                    .filter((w) => !w.includes("include GPS location metadata"))
                    .map((w, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-2 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11px] text-zinc-300"
                      >
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                        <span>{w}</span>
                      </div>
                    ))}

                  {preview.items.length > 0 && (
                    <div className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-white/[0.06] bg-black/30 p-2 font-mono text-[10px]">
                      {preview.items.slice(0, 8).map((item) => (
                        <div
                          key={`${item.photo_id}-${item.source_name}`}
                          className="flex items-center justify-between gap-2 text-zinc-300"
                        >
                          <span className="truncate">
                            {item.output_name ?? item.source_name}
                          </span>
                          <span
                            className={
                              item.status === "skipped"
                                ? "shrink-0 text-rose-300"
                                : item.source_kind === "preview_2048"
                                  ? "shrink-0 text-amber-300"
                                  : "shrink-0 text-emerald-300"
                            }
                          >
                            {item.status === "skipped"
                              ? item.reason || "skipped"
                              : item.source_kind === "preview_2048"
                                ? "2048px preview"
                                : "original"}
                          </span>
                        </div>
                      ))}
                      {preview.items.length > 8 && (
                        <div className="pt-0.5 text-zinc-500">
                          +{preview.items.length - 8} more photo(s)
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-zinc-500">
                  Preparing export preview…
                </p>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between gap-3 border-t border-white/[0.08] bg-zinc-950/60 px-5 py-3.5">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>
                {singleFileMode && photoIds.length === 1
                  ? "Exports single file"
                  : "Exports ZIP archive"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={exporting}
                onClick={onClose}
                className="rounded-xl border border-white/[0.1] px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.06] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!canExport}
                onClick={() => void handleExport()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {exporting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Exporting…
                  </>
                ) : (
                  <>
                    Export {preview?.eligible_count ?? photoIds.length}{" "}
                    {(preview?.eligible_count ?? photoIds.length) === 1
                      ? "Copy"
                      : "Copies"}
                  </>
                )}
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
