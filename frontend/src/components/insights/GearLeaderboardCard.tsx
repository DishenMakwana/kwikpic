"use client";

import { useState, type JSX } from "react";
import { Aperture, Camera, Sparkles } from "lucide-react";
import { formatBytes, formatNumber } from "@/components/insights/formatters";
import type { GearLeaderboardCardProps } from "@/types/insights";

function getRankBadgeClass(idx: number): string {
  if (idx === 0) {
    return "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";
  }
  if (idx === 1) {
    return "border-sky-500/40 bg-sky-500/15 text-sky-300";
  }
  if (idx === 2) {
    return "border-amber-500/40 bg-amber-500/15 text-amber-300";
  }
  return "border-white/[0.08] bg-zinc-900 text-zinc-400";
}

export function GearLeaderboardCard({
  cameras,
  lenses,
  uniqueCameras,
  uniqueLenses,
  exifPhotosCount,
  totalPhotos,
}: GearLeaderboardCardProps): JSX.Element {
  const [tab, setTab] = useState<"cameras" | "lenses">("cameras");
  const [metric, setMetric] = useState<"count" | "bytes">("count");

  const items = tab === "cameras" ? cameras : lenses;
  const topItem = items[0] ?? null;
  const maxVal = Math.max(
    1,
    ...items.map((item) => (metric === "count" ? item.count : item.total_bytes))
  );
  const exifCoveragePct =
    totalPhotos > 0 ? Math.round((exifPhotosCount / totalPhotos) * 100) : 0;

  return (
    <div className="flex h-full flex-col justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#111214] p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/10 text-sky-400">
            {tab === "cameras" ? (
              <Camera className="h-4 w-4" />
            ) : (
              <Aperture className="h-4 w-4" />
            )}
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Camera &amp; Lens Gear
            </h2>
            <p className="text-xs text-zinc-400">
              Top hardware extracted from EXIF metadata
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex rounded-xl border border-white/[0.08] bg-zinc-950 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTab("cameras")}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                tab === "cameras"
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Cameras
            </button>
            <button
              type="button"
              onClick={() => setTab("lenses")}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                tab === "lenses"
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Lenses
            </button>
          </div>
          <div className="flex rounded-xl border border-white/[0.08] bg-zinc-950 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMetric("count")}
              className={`rounded-lg px-2 py-1 font-medium transition ${
                metric === "count"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Photos
            </button>
            <button
              type="button"
              onClick={() => setMetric("bytes")}
              className={`rounded-lg px-2 py-1 font-medium transition ${
                metric === "bytes"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Size
            </button>
          </div>
        </div>
      </div>

      {/* Hero Spotlight Strip */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="rounded-xl border border-white/[0.05] bg-zinc-950/60 p-3">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Top {tab === "cameras" ? "Camera" : "Lens"}</span>
            {topItem && (
              <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                {topItem.share_pct}%
              </span>
            )}
          </div>
          <div className="mt-1 truncate text-xs font-semibold text-zinc-100">
            {topItem ? topItem.name : "—"}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            {topItem
              ? `${formatNumber(topItem.count)} photos · ${formatBytes(topItem.total_bytes)}`
              : "No EXIF hardware"}
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.05] bg-zinc-950/60 p-3">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>EXIF Coverage</span>
            <span className="rounded-md bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
              {exifCoveragePct}%
            </span>
          </div>
          <div className="mt-1 text-xs font-semibold text-zinc-100">
            {formatNumber(uniqueCameras)} cameras ·{" "}
            {formatNumber(uniqueLenses)} lenses
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            {formatNumber(exifPhotosCount)} of {formatNumber(totalPhotos)}{" "}
            photos tagged
          </div>
        </div>
      </div>

      {/* Ranked Leaderboard Rows */}
      <div className="flex flex-1 flex-col gap-2">
        <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
          <span>Top {tab === "cameras" ? "Bodies" : "Optics"}</span>
          <span>{metric === "count" ? "Photos · Share" : "Size · Photos"}</span>
        </div>
        <div className="space-y-2">
          {items.slice(0, 6).map((item, idx) => {
            const val = metric === "count" ? item.count : item.total_bytes;
            const widthPct = Math.max((val / maxVal) * 100, 3);
            return (
              <div
                key={item.name}
                className="rounded-xl border border-white/[0.04] bg-zinc-950/60 px-3 py-2"
              >
                <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                  <span className="flex min-w-0 items-center gap-2 font-medium text-zinc-200">
                    <span
                      className={`inline-flex h-4 w-5 shrink-0 items-center justify-center rounded border font-mono text-[10px] font-semibold ${getRankBadgeClass(idx)}`}
                    >
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="truncate">{item.name}</span>
                  </span>
                  <span className="shrink-0 text-zinc-400">
                    {metric === "count"
                      ? `${formatNumber(item.count)} (${item.share_pct}%)`
                      : `${formatBytes(item.total_bytes)} · ${formatNumber(item.count)}`}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-300"
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </div>
            );
          })}
          {items.length === 0 && (
            <p className="py-8 text-center text-xs text-zinc-500">
              No EXIF {tab} metadata available for this scope.
            </p>
          )}
        </div>
      </div>

      {/* Pinned Single-Line Footer */}
      <div className="mt-auto flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-zinc-950/70 px-3 py-2 text-xs">
        <span className="flex items-center gap-2 text-zinc-300">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          <span>
            Showing top {Math.min(items.length, 6)} of{" "}
            {formatNumber(tab === "cameras" ? uniqueCameras : uniqueLenses)}{" "}
            {tab}
          </span>
        </span>
        <span className="text-zinc-500">
          {metric === "count" ? "Sorted by shots" : "Sorted by disk size"}
        </span>
      </div>
    </div>
  );
}
