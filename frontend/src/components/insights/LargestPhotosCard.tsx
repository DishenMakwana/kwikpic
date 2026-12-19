"use client";

import type { JSX } from "react";
import Link from "next/link";
import { ArrowUpRight, FileImage } from "lucide-react";
import { thumbnailUrl } from "@/lib/api";
import { formatBytes, formatShortDate } from "@/components/insights/formatters";
import type { LargestPhotosCardProps } from "@/types/insights";

export function LargestPhotosCard({
  photos,
  onSelectPhoto,
}: LargestPhotosCardProps): JSX.Element {
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#111214] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400">
            <FileImage className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Largest Files
            </h2>
            <p className="text-xs text-zinc-400">
              Top 10 heaviest photos in your visible library
            </p>
          </div>
        </div>

        <Link
          href="/photos?sort=size&order=desc"
          className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-emerald-500/40 hover:text-emerald-300"
        >
          View all largest in Gallery
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {photos.length > 0 ? (
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {photos.map((photo, idx) => (
            <button
              key={photo.id}
              type="button"
              onClick={() => onSelectPhoto(idx)}
              className="group flex items-center gap-3 rounded-xl border border-white/[0.05] bg-zinc-950/60 p-2.5 text-left transition hover:border-emerald-500/30 hover:bg-zinc-900/80"
            >
              <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={thumbnailUrl(photo.id)}
                  alt={photo.filename}
                  loading="lazy"
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                />
                <span className="absolute left-1 top-1 rounded bg-black/70 px-1 text-[10px] font-semibold text-zinc-200">
                  #{idx + 1}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-zinc-100 group-hover:text-emerald-300">
                    {photo.filename}
                  </span>
                  <span className="shrink-0 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                    {formatBytes(photo.file_size)}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400">
                  <span>
                    {photo.width}×{photo.height}
                  </span>
                  {photo.format && (
                    <span className="uppercase text-zinc-300">
                      {photo.format}
                    </span>
                  )}
                  {photo.camera_model && (
                    <span className="truncate">{photo.camera_model}</span>
                  )}
                </div>
                <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-500">
                  <span className="truncate">
                    {photo.folder_name ?? "Library"}
                  </span>
                  <span>·</span>
                  <span>{formatShortDate(photo.taken_at)}</span>
                </div>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <p className="py-8 text-center text-xs text-zinc-500">
          No photos available in this scope.
        </p>
      )}
    </div>
  );
}
