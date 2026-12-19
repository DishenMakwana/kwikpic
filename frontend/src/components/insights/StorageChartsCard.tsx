"use client";

import { useMemo, type JSX } from "react";
import Link from "next/link";
import { FolderOpen, HardDrive, Sparkles } from "lucide-react";
import { formatBytes, formatNumber } from "@/components/insights/formatters";
import type { StorageChartsCardProps } from "@/types/insights";

const FORMAT_STROKE_COLORS = [
  "#10b981", // emerald-500
  "#0ea5e9", // sky-500
  "#fbbf24", // amber-400
  "#a78bfa", // violet-400
  "#fb7185", // rose-400
  "#71717a", // zinc-500
];

const FORMAT_DOT_CLASSES = [
  "bg-emerald-500",
  "bg-sky-500",
  "bg-amber-400",
  "bg-violet-400",
  "bg-rose-400",
  "bg-zinc-500",
];

export function StorageChartsCard({
  storageSplit,
  folders,
  formats,
  utilities,
  totalBytes,
}: StorageChartsCardProps): JSX.Element {
  const donutSegments = useMemo(() => {
    const radius = 38;
    const circumference = 2 * Math.PI * radius;
    const topFormats = formats.slice(0, 5);
    const sumTop = topFormats.reduce((acc, f) => acc + f.total_bytes, 0);
    const denom = totalBytes > 0 ? totalBytes : Math.max(1, sumTop);

    return topFormats.reduce<
      {
        format: string;
        color: string;
        dasharray: string;
        dashoffset: number;
      }[]
    >((acc, fmt, idx) => {
      const ratio = Math.max(0, fmt.total_bytes / denom);
      const length = ratio * circumference;
      const prevOffset =
        acc.length > 0
          ? -acc[acc.length - 1].dashoffset +
            Number(acc[acc.length - 1].dasharray.split(" ")[0])
          : 0;
      acc.push({
        format: fmt.format,
        color: FORMAT_STROKE_COLORS[idx % FORMAT_STROKE_COLORS.length],
        dasharray: `${length} ${circumference}`,
        dashoffset: -prevOffset,
      });
      return acc;
    }, []);
  }, [formats, totalBytes]);

  const cleanupTotalBytes = useMemo(
    () => utilities.reduce((acc, u) => acc + u.total_bytes, 0),
    [utilities]
  );

  return (
    <div className="flex h-full flex-col justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#111214] p-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
            <HardDrive className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Storage &amp; Formats
            </h2>
            <p className="text-xs text-zinc-400">
              Disk footprint across sources, folders, and file types
            </p>
          </div>
        </div>
        <span className="rounded-xl border border-white/[0.08] bg-zinc-950 px-2.5 py-1 text-xs font-semibold text-zinc-200">
          {formatBytes(totalBytes)}
        </span>
      </div>

      {/* Hero: Donut Ring + Storage Sources & 2x2 Format Grid */}
      <div className="grid grid-cols-1 items-center gap-4 rounded-xl border border-white/[0.05] bg-zinc-950/60 p-3.5 sm:grid-cols-[auto_1fr]">
        <div className="relative mx-auto flex h-24 w-24 shrink-0 items-center justify-center">
          <svg
            viewBox="0 0 96 96"
            className="h-24 w-24 -rotate-90"
            aria-label="Storage format distribution"
          >
            <circle
              cx="48"
              cy="48"
              r="38"
              fill="none"
              stroke="rgba(255,255,255,0.06)"
              strokeWidth="10"
            />
            {donutSegments.map((seg) => (
              <circle
                key={seg.format}
                cx="48"
                cy="48"
                r="38"
                fill="none"
                stroke={seg.color}
                strokeWidth="10"
                strokeDasharray={seg.dasharray}
                strokeDashoffset={seg.dashoffset}
                strokeLinecap="butt"
              />
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-xs font-bold text-zinc-100">
              {formatBytes(totalBytes)}
            </span>
            <span className="text-[10px] text-zinc-500">Total</span>
          </div>
        </div>

        <div className="min-w-0 space-y-2.5">
          {storageSplit.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-zinc-900">
                {storageSplit.map((item, idx) => {
                  const pct =
                    totalBytes > 0 ? (item.total_bytes / totalBytes) * 100 : 0;
                  return (
                    <div
                      key={item.storage_type}
                      style={{ width: `${Math.max(pct, 2)}%` }}
                      className={idx === 0 ? "bg-emerald-500" : "bg-sky-500"}
                      title={`${item.storage_type}: ${formatBytes(item.total_bytes)}`}
                    />
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-400">
                {storageSplit.map((item, idx) => (
                  <div
                    key={item.storage_type}
                    className="flex items-center gap-1.5"
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        idx === 0 ? "bg-emerald-500" : "bg-sky-500"
                      }`}
                    />
                    <span className="capitalize text-zinc-200">
                      {item.storage_type === "google_photos"
                        ? "Google Photos"
                        : item.storage_type}
                    </span>
                    <span className="text-zinc-500">
                      {formatNumber(item.count)} ·{" "}
                      {formatBytes(item.total_bytes)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            {formats.slice(0, 4).map((fmt, idx) => (
              <div
                key={fmt.format}
                className="flex items-center justify-between gap-1.5 rounded-lg border border-white/[0.05] bg-zinc-900/70 px-2 py-1 text-[11px]"
              >
                <span className="flex min-w-0 items-center gap-1.5 font-semibold text-zinc-200">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      FORMAT_DOT_CLASSES[idx % FORMAT_DOT_CLASSES.length]
                    }`}
                  />
                  <span className="truncate">{fmt.format}</span>
                </span>
                <span className="shrink-0 font-mono text-[10px] text-zinc-400">
                  {formatBytes(fmt.total_bytes)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Top Folders */}
      <div className="flex flex-1 flex-col gap-2">
        <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
          <span>Top Folders by Size</span>
          <span>Share</span>
        </div>
        <div className="space-y-2">
          {folders.slice(0, 5).map((folder) => {
            const href =
              folder.folder_id !== null
                ? `/photos?folder=${folder.folder_id}`
                : "/photos";
            return (
              <Link
                key={`${folder.folder_id ?? "none"}-${folder.name}`}
                href={href}
                className="group block rounded-xl border border-white/[0.04] bg-zinc-950/60 px-3 py-2 transition hover:border-emerald-500/30 hover:bg-zinc-900/80"
              >
                <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                  <span className="flex min-w-0 items-center gap-1.5 font-medium text-zinc-200 group-hover:text-emerald-300">
                    <FolderOpen className="h-3.5 w-3.5 shrink-0 text-zinc-500 group-hover:text-emerald-400" />
                    <span className="truncate">{folder.name}</span>
                  </span>
                  <span className="shrink-0 text-zinc-400">
                    {formatBytes(folder.total_bytes)} ({folder.share_pct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                  <div
                    className="h-full rounded-full bg-emerald-500/80 transition-all"
                    style={{ width: `${Math.max(folder.share_pct, 2)}%` }}
                  />
                </div>
              </Link>
            );
          })}
          {folders.length === 0 && (
            <p className="text-xs text-zinc-500">No synced folders found.</p>
          )}
        </div>
      </div>

      {/* Pinned Single-Line Footer */}
      <div className="mt-auto flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-zinc-950/70 px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2 text-zinc-300">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          {utilities.length > 0 ? (
            <span className="truncate">
              <span className="font-medium text-zinc-200">
                {utilities.length} cleanup categories
              </span>{" "}
              <span className="text-zinc-400">
                · {formatBytes(cleanupTotalBytes)}
              </span>
            </span>
          ) : (
            <span className="truncate text-zinc-400">
              {formats.length} file formats indexed
            </span>
          )}
        </div>
        <Link
          href="/utilities"
          className="shrink-0 font-medium text-emerald-400 hover:text-emerald-300"
        >
          Review in Utilities →
        </Link>
      </div>
    </div>
  );
}
