import type { JSX } from "react";

export function MemoryPreviewSkeleton(): JSX.Element {
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#131314] select-none">
      {/* Top Control Bar Skeleton */}
      <div className="grid grid-cols-[auto_1fr] items-center gap-4 px-5 py-3.5 md:grid-cols-[minmax(0,1fr)_minmax(0,56rem)_minmax(0,1fr)]">
        {/* Left: Close X + Title */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="h-8 w-8 shrink-0 animate-pulse rounded-full bg-white/10" />
          <div className="hidden h-4 w-40 animate-pulse rounded-md bg-white/15 sm:block" />
        </div>

        {/* Center: Play/Pause + 20 Segmented Progress Bars + Counter */}
        <div className="mx-auto flex w-full max-w-2xl items-center gap-3">
          <div className="h-7 w-7 shrink-0 animate-pulse rounded-full bg-white/15" />
          <div className="flex flex-1 items-center gap-1">
            {Array.from({ length: 20 }).map((_, i) => (
              <div
                key={i}
                className={`h-[3px] flex-1 animate-pulse rounded-full ${
                  i === 0 ? "bg-white/40" : "bg-white/15"
                }`}
              />
            ))}
          </div>
          <div className="h-3.5 w-11 shrink-0 animate-pulse rounded bg-white/15" />
        </div>

        <div className="hidden md:block" />
      </div>

      {/* Center Stage + Symmetric Left/Right Memory Previews Skeleton */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden px-4 pb-12 pt-2 xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,56rem)_minmax(0,1fr)] xl:items-center">
        {/* Left "PREVIOUS" Peek Card Skeleton */}
        <div className="hidden xl:flex xl:justify-end xl:pr-6">
          <div className="relative flex h-[52vh] w-44 shrink-0 flex-col justify-end overflow-hidden rounded-2xl bg-zinc-900/80">
            <div className="absolute inset-0 animate-pulse bg-zinc-800/40" />
            <div className="relative z-10 space-y-1.5 p-3.5">
              <div className="h-2.5 w-14 animate-pulse rounded bg-white/20" />
              <div className="h-3.5 w-28 animate-pulse rounded bg-white/25" />
              <div className="h-3.5 w-12 animate-pulse rounded bg-white/20" />
            </div>
          </div>
        </div>

        {/* Main Black Framed Card Skeleton */}
        <div className="relative mx-auto flex h-[74vh] w-full max-w-4xl items-center justify-center overflow-hidden rounded-2xl bg-black shadow-2xl">
          {/* Top-left Date Skeleton */}
          <div className="absolute left-5 top-4 z-20 h-3.5 w-28 animate-pulse rounded bg-white/20" />

          {/* Top-right Star + Download Icons Skeleton */}
          <div className="absolute right-4 top-3.5 z-20 flex items-center gap-1">
            <div className="h-8 w-8 animate-pulse rounded-full bg-white/10" />
            <div className="h-8 w-8 animate-pulse rounded-full bg-white/10" />
          </div>

          {/* Left Nav Arrow Skeleton */}
          <div className="absolute left-3 z-20 h-9 w-9 animate-pulse rounded-full bg-white/10" />

          {/* Center Photo Placeholder inside Black Frame */}
          <div className="h-full w-[58%] max-w-md animate-pulse bg-zinc-900/75 sm:w-[48%]" />

          {/* Right Nav Arrow Skeleton */}
          <div className="absolute right-3 z-20 h-9 w-9 animate-pulse rounded-full bg-white/10" />
        </div>

        {/* Right "UP NEXT" Peek Card Skeleton */}
        <div className="hidden xl:flex xl:justify-start xl:pl-6">
          <div className="relative flex h-[52vh] w-44 shrink-0 flex-col justify-end overflow-hidden rounded-2xl bg-zinc-900/80">
            <div className="absolute inset-0 animate-pulse bg-zinc-800/40" />
            <div className="relative z-10 space-y-1.5 p-3.5">
              <div className="h-2.5 w-14 animate-pulse rounded bg-white/20" />
              <div className="h-3.5 w-28 animate-pulse rounded bg-white/25" />
              <div className="h-3.5 w-12 animate-pulse rounded bg-white/20" />
            </div>
          </div>
        </div>

        {/* Bottom Center Grid Pill Skeleton */}
        <div className="absolute bottom-3 left-1/2 h-9 w-9 -translate-x-1/2 animate-pulse rounded-full bg-white/30" />
      </div>
    </div>
  );
}
