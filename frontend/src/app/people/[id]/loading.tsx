import type { JSX } from "react";

export default function PersonTimelineLoading(): JSX.Element {
  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100 lg:flex-row">
      <div className="hidden w-[252px] shrink-0 border-r border-white/[0.08] bg-[#111214] lg:block" />
      <main className="min-w-0 flex-1 space-y-6 p-5 sm:p-7 lg:p-8">
        <div className="h-5 w-36 animate-pulse rounded bg-zinc-900" />
        <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-5">
          <div className="flex items-center gap-4">
            <div className="h-16 w-16 animate-pulse rounded-2xl bg-zinc-800" />
            <div className="space-y-2">
              <div className="h-5 w-40 animate-pulse rounded bg-zinc-800" />
              <div className="h-3.5 w-28 animate-pulse rounded bg-zinc-800" />
            </div>
          </div>
        </div>
        <div className="space-y-6">
          {[
            ["flex-[1.4]", "flex-1", "flex-[1.2]", "flex-[0.8]"],
            ["flex-1", "flex-[1.5]", "flex-[0.9]", "flex-[1.1]"],
            ["flex-[1.3]", "flex-[0.9]", "flex-[1.4]", "flex-1"],
          ].map((widths, rIdx) => (
            <div key={rIdx} className="space-y-2">
              <div className="h-3.5 w-28 animate-pulse rounded bg-zinc-900" />
              <div className="flex gap-1">
                {widths.map((flexClass, cIdx) => (
                  <div
                    key={cIdx}
                    className={`h-48 ${flexClass} animate-pulse rounded bg-zinc-900/90`}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
