"use client";

import { useState, type JSX } from "react";
import { SlidersHorizontal } from "lucide-react";
import { formatNumber } from "@/components/insights/formatters";
import type {
  DistributionTab,
  ExposureHistogramsCardProps,
} from "@/types/insights";

const TABS: { key: DistributionTab; label: string; color: string }[] = [
  { key: "focal_length", label: "Focal Length", color: "bg-emerald-500" },
  { key: "aperture", label: "Aperture", color: "bg-amber-400" },
  { key: "iso", label: "ISO", color: "bg-violet-400" },
  { key: "resolution", label: "Megapixels", color: "bg-sky-400" },
];

export function ExposureHistogramsCard({
  distributions,
}: ExposureHistogramsCardProps): JSX.Element {
  const [activeTab, setActiveTab] = useState<DistributionTab>("focal_length");
  const activeSpec = TABS.find((t) => t.key === activeTab) ?? TABS[0];
  const buckets = distributions[activeTab] ?? [];
  const totalInDist = buckets.reduce((acc, b) => acc + b.count, 0);
  const maxBucket = Math.max(1, ...buckets.map((b) => b.count));

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#111214] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/10 text-violet-400">
            <SlidersHorizontal className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Exposure &amp; Optics
            </h2>
            <p className="text-xs text-zinc-400">
              Distribution across {formatNumber(totalInDist)} photos with EXIF
            </p>
          </div>
        </div>

        <div className="flex flex-wrap rounded-xl border border-white/[0.08] bg-zinc-950 p-0.5 text-xs">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                activeTab === t.key
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {totalInDist > 0 ? (
        <div className="grid grid-cols-5 items-end gap-3 pt-4">
          {buckets.map((bucket) => {
            const heightPct =
              bucket.count > 0
                ? Math.max((bucket.count / maxBucket) * 100, 8)
                : 3;
            return (
              <div
                key={bucket.label}
                className="flex flex-col items-center gap-2"
              >
                <span className="text-[11px] font-medium text-zinc-300">
                  {bucket.share_pct}%
                </span>
                <div className="flex h-36 w-full items-end justify-center rounded-xl bg-zinc-950/70 p-2">
                  <div
                    className={`w-full rounded-lg transition-all duration-300 ${
                      bucket.count > 0 ? activeSpec.color : "bg-zinc-800"
                    }`}
                    style={{ height: `${heightPct}%` }}
                    title={`${bucket.label}: ${formatNumber(bucket.count)} photos`}
                  />
                </div>
                <div className="text-center">
                  <div className="text-xs font-medium text-zinc-200">
                    {bucket.label}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {formatNumber(bucket.count)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-white/[0.06] text-xs text-zinc-500">
          No {activeSpec.label.toLowerCase()} EXIF data recorded in this scope.
        </div>
      )}
    </div>
  );
}
