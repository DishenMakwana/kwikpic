import type { JSX, ReactNode } from "react";

function SidebarShellSkeleton({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100 lg:flex-row">
      <div className="hidden w-[252px] shrink-0 border-r border-white/[0.08] bg-[#111214] lg:block" />
      <main className="flex min-w-0 flex-1 flex-col p-5 sm:p-7 lg:p-8">
        {children}
      </main>
    </div>
  );
}

export function FaceSearchSkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="space-y-6">
        <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-6">
          <div className="h-6 w-48 animate-pulse rounded bg-zinc-800" />
          <div className="mt-2 h-4 w-72 animate-pulse rounded bg-zinc-800/70" />
          <div className="mt-5 h-44 w-full animate-pulse rounded-2xl border border-dashed border-white/[0.08] bg-zinc-950/60" />
        </div>
        <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
          <div className="mb-4 h-5 w-40 animate-pulse rounded bg-zinc-800" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="aspect-square animate-pulse rounded-xl bg-zinc-950/60"
              />
            ))}
          </div>
        </div>
      </div>
    </SidebarShellSkeleton>
  );
}

export function GallerySkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="flex flex-1 flex-col rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
          <div className="space-y-1.5">
            <div className="h-5 w-32 animate-pulse rounded bg-zinc-800" />
            <div className="h-3.5 w-48 animate-pulse rounded bg-zinc-800/70" />
          </div>
          <div className="flex gap-2">
            <div className="h-8 w-24 animate-pulse rounded-xl bg-zinc-800" />
            <div className="h-8 w-28 animate-pulse rounded-xl bg-zinc-800" />
            <div className="h-8 w-24 animate-pulse rounded-xl bg-zinc-800" />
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
      </div>
    </SidebarShellSkeleton>
  );
}

export function PeopleDirectorySkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="space-y-6">
        {/* Saved People & Faces Section */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1.5">
              <div className="h-5 w-36 animate-pulse rounded bg-zinc-800" />
              <div className="h-3.5 w-72 animate-pulse rounded bg-zinc-800/70" />
            </div>
            <div className="flex gap-2">
              <div className="h-9 w-28 animate-pulse rounded-xl bg-zinc-800" />
              <div className="h-9 w-40 animate-pulse rounded-xl bg-zinc-800" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div
                key={idx}
                className="relative aspect-square overflow-hidden rounded-2xl border border-white/[0.08] bg-zinc-900/70"
              >
                <div className="absolute inset-0 animate-pulse bg-zinc-800/50" />
                {idx < 3 && (
                  <div className="absolute left-2.5 top-2.5 h-6 w-6 animate-pulse rounded-lg bg-zinc-700/70" />
                )}
                <div className="absolute inset-x-0 bottom-0 space-y-1.5 bg-gradient-to-t from-black/75 via-black/30 to-transparent p-3">
                  <div className="h-4 w-24 animate-pulse rounded bg-white/20" />
                  <div className="h-3 w-16 animate-pulse rounded bg-white/15" />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Suggested People Section */}
        <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1.5">
              <div className="h-4 w-36 animate-pulse rounded bg-zinc-800" />
              <div className="h-3 w-64 animate-pulse rounded bg-zinc-800/70" />
            </div>
            <div className="flex gap-2">
              <div className="h-8 w-52 animate-pulse rounded-xl bg-zinc-800" />
              <div className="h-8 w-20 animate-pulse rounded-xl bg-zinc-800" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-40 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-950/60"
              />
            ))}
          </div>
        </div>
      </div>
    </SidebarShellSkeleton>
  );
}

export function MemoriesListSkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="flex flex-1 flex-col rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
          <div className="space-y-1.5">
            <div className="h-5 w-28 animate-pulse rounded bg-zinc-800" />
            <div className="h-3.5 w-48 animate-pulse rounded bg-zinc-800/70" />
          </div>
          <div className="flex gap-2">
            <div className="h-8 w-44 animate-pulse rounded-xl bg-zinc-800" />
            <div className="h-8 w-24 animate-pulse rounded-xl bg-zinc-800" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <div
              key={idx}
              className="h-64 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-950/60"
            />
          ))}
        </div>
      </div>
    </SidebarShellSkeleton>
  );
}

export function MemoryDetailSkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="flex flex-1 flex-col rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <div className="mb-5 flex items-center justify-between border-b border-white/[0.06] pb-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 animate-pulse rounded-xl bg-zinc-800" />
            <div className="space-y-1.5">
              <div className="h-4 w-44 animate-pulse rounded bg-zinc-800" />
              <div className="h-3 w-32 animate-pulse rounded bg-zinc-800/70" />
            </div>
          </div>
          <div className="h-9 w-28 animate-pulse rounded-xl bg-zinc-800" />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <div
              key={idx}
              className="aspect-square animate-pulse rounded-xl bg-zinc-950/60"
            />
          ))}
        </div>
      </div>
    </SidebarShellSkeleton>
  );
}

export function GooglePhotosSkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="space-y-5">
        <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
          <div className="h-6 w-48 animate-pulse rounded bg-zinc-800" />
          <div className="mt-2 h-4 w-80 animate-pulse rounded bg-zinc-800/70" />
          <div className="mt-5 h-24 w-full animate-pulse rounded-xl bg-zinc-950/60" />
        </div>
        <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
          <div className="h-5 w-40 animate-pulse rounded bg-zinc-800" />
          <div className="mt-4 h-48 w-full animate-pulse rounded-xl bg-zinc-950/60" />
        </div>
      </div>
    </SidebarShellSkeleton>
  );
}

export function LibrarySkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="space-y-5">
        <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
          <div className="h-6 w-44 animate-pulse rounded bg-zinc-800" />
          <div className="mt-2 h-4 w-72 animate-pulse rounded bg-zinc-800/70" />
          <div className="mt-4 flex gap-3">
            <div className="h-10 flex-1 animate-pulse rounded-xl bg-zinc-950/70" />
            <div className="h-10 w-32 animate-pulse rounded-xl bg-zinc-800" />
          </div>
        </div>
        <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
          <div className="mb-4 h-5 w-36 animate-pulse rounded bg-zinc-800" />
          <div className="space-y-3">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-16 animate-pulse rounded-xl bg-zinc-950/60"
              />
            ))}
          </div>
        </div>
      </div>
    </SidebarShellSkeleton>
  );
}

export function PlacesSkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="flex flex-1 flex-col space-y-5 rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <div className="h-8 w-48 animate-pulse rounded-lg bg-zinc-800" />
        <div className="h-[420px] w-full flex-1 animate-pulse rounded-2xl bg-zinc-950/70" />
      </div>
    </SidebarShellSkeleton>
  );
}

export function CullingSkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="flex flex-1 flex-col space-y-5 rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <div className="h-8 w-64 animate-pulse rounded-lg bg-zinc-800" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-64 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-950/60"
            />
          ))}
        </div>
      </div>
    </SidebarShellSkeleton>
  );
}

export function AlbumsListSkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="flex flex-1 flex-col rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
          <div className="space-y-1.5">
            <div className="h-5 w-32 animate-pulse rounded bg-zinc-800" />
            <div className="h-3.5 w-52 animate-pulse rounded bg-zinc-800/70" />
          </div>
          <div className="h-9 w-32 animate-pulse rounded-xl bg-zinc-800" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-2xl border border-white/[0.06] bg-zinc-950/60"
            >
              <div className="aspect-[4/3] animate-pulse bg-zinc-900/80" />
              <div className="space-y-1.5 p-3.5">
                <div className="h-4 w-32 animate-pulse rounded bg-zinc-800" />
                <div className="h-3 w-20 animate-pulse rounded bg-zinc-800/70" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </SidebarShellSkeleton>
  );
}

export function AlbumDetailSkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="flex flex-1 flex-col rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 animate-pulse rounded-xl bg-zinc-800" />
            <div className="space-y-1.5">
              <div className="h-5 w-44 animate-pulse rounded bg-zinc-800" />
              <div className="h-3 w-28 animate-pulse rounded bg-zinc-800/70" />
            </div>
          </div>
          <div className="flex gap-2">
            <div className="h-9 w-28 animate-pulse rounded-xl bg-zinc-800" />
            <div className="h-9 w-28 animate-pulse rounded-xl bg-zinc-800" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <div
              key={idx}
              className="aspect-square animate-pulse rounded-xl bg-zinc-950/60"
            />
          ))}
        </div>
      </div>
    </SidebarShellSkeleton>
  );
}

export function UtilitiesSkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="flex flex-1 flex-col space-y-5 rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-4">
          <div className="space-y-1.5">
            <div className="h-5 w-40 animate-pulse rounded bg-zinc-800" />
            <div className="h-3.5 w-64 animate-pulse rounded bg-zinc-800/70" />
          </div>
          <div className="h-9 w-32 animate-pulse rounded-xl bg-zinc-800" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-950/60"
            />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <div
              key={idx}
              className="aspect-square animate-pulse rounded-xl bg-zinc-950/60"
            />
          ))}
        </div>
      </div>
    </SidebarShellSkeleton>
  );
}

export function InsightsSkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="flex flex-1 flex-col space-y-5 rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
          <div className="space-y-1.5">
            <div className="h-5 w-40 animate-pulse rounded bg-zinc-800" />
            <div className="h-3.5 w-72 animate-pulse rounded bg-zinc-800/70" />
          </div>
          <div className="flex gap-2">
            <div className="h-9 w-36 animate-pulse rounded-xl bg-zinc-800" />
            <div className="h-9 w-28 animate-pulse rounded-xl bg-zinc-800" />
            <div className="h-9 w-9 animate-pulse rounded-xl bg-zinc-800" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-950/60"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-64 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-950/60"
            />
          ))}
        </div>
        <div className="h-56 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-950/60" />
        <div className="h-72 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-950/60" />
      </div>
    </SidebarShellSkeleton>
  );
}

export function ExploreListSkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="flex flex-1 flex-col space-y-5 rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
          <div className="space-y-1.5">
            <div className="h-5 w-48 animate-pulse rounded bg-zinc-800" />
            <div className="h-3.5 w-72 animate-pulse rounded bg-zinc-800/70" />
          </div>
          <div className="flex gap-2">
            <div className="h-9 w-36 animate-pulse rounded-xl bg-zinc-800" />
            <div className="h-9 w-24 animate-pulse rounded-xl bg-zinc-800" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-2xl border border-white/[0.06] bg-zinc-950/60"
            >
              <div className="aspect-[4/3] animate-pulse bg-zinc-800/60" />
              <div className="space-y-2 p-3.5">
                <div className="h-4 w-36 animate-pulse rounded bg-zinc-800" />
                <div className="h-3 w-48 animate-pulse rounded bg-zinc-800/60" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </SidebarShellSkeleton>
  );
}

export function ExploreDetailSkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="flex flex-1 flex-col space-y-5 rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 animate-pulse rounded-xl bg-zinc-800" />
            <div className="space-y-1.5">
              <div className="h-5 w-44 animate-pulse rounded bg-zinc-800" />
              <div className="h-3.5 w-64 animate-pulse rounded bg-zinc-800/70" />
            </div>
          </div>
          <div className="flex gap-2">
            <div className="h-9 w-40 animate-pulse rounded-xl bg-zinc-800" />
            <div className="h-9 w-32 animate-pulse rounded-xl bg-zinc-800" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((idx) => (
            <div
              key={idx}
              className="aspect-square animate-pulse rounded-xl bg-zinc-950/60"
            />
          ))}
        </div>
      </div>
    </SidebarShellSkeleton>
  );
}

export function BestShotsSkeleton(): JSX.Element {
  return (
    <SidebarShellSkeleton>
      <div className="flex flex-1 flex-col space-y-5 rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
          <div className="space-y-1.5">
            <div className="h-5 w-40 animate-pulse rounded bg-zinc-800" />
            <div className="h-3.5 w-64 animate-pulse rounded bg-zinc-800/70" />
          </div>
          <div className="flex gap-2">
            <div className="h-9 w-56 animate-pulse rounded-xl bg-zinc-800" />
            <div className="h-9 w-36 animate-pulse rounded-xl bg-zinc-800" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((idx) => (
            <div
              key={idx}
              className="aspect-square animate-pulse rounded-xl bg-zinc-950/60"
            />
          ))}
        </div>
      </div>
    </SidebarShellSkeleton>
  );
}

function StudioShellSkeleton({
  mode,
}: {
  mode: "collage" | "slideshow";
}): JSX.Element {
  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100 lg:h-screen lg:overflow-hidden lg:flex-row">
      <div className="hidden w-[252px] shrink-0 border-r border-white/[0.08] bg-[#111214] lg:block" />
      <main className="min-w-0 flex-1 p-3 sm:p-4 lg:flex lg:h-full lg:flex-col lg:overflow-hidden">
        <div className="flex w-full flex-col gap-3.5 lg:h-full lg:min-h-0">
          {/* Top Header Skeleton */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#111214] px-5 py-3.5">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 animate-pulse rounded-2xl bg-emerald-500/15" />
              <div className="space-y-1.5">
                <div className="h-5 w-44 animate-pulse rounded bg-zinc-800" />
                <div className="h-3 w-56 animate-pulse rounded bg-zinc-800/70" />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-9 w-36 animate-pulse rounded-xl bg-emerald-500/15" />
              <div className="h-9 w-24 animate-pulse rounded-xl bg-zinc-900" />
              <div className="h-9 w-32 animate-pulse rounded-xl bg-emerald-500/30" />
            </div>
          </div>

          {/* 2-Column Studio Workspace Skeleton */}
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
            {/* Left Stage Card */}
            <div className="flex h-full min-h-[420px] flex-col items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#111214] p-4 lg:min-h-0">
              <div className="flex min-h-0 w-full flex-1 items-center justify-center">
                {mode === "collage" ? (
                  <div className="grid aspect-square h-full max-h-[500px] w-auto max-w-full grid-cols-2 gap-2.5 rounded-xl border border-white/[0.06] bg-zinc-950/70 p-3">
                    <div className="animate-pulse rounded-lg bg-zinc-800/70" />
                    <div className="grid grid-rows-3 gap-2.5">
                      <div className="animate-pulse rounded-lg bg-zinc-800/60" />
                      <div className="animate-pulse rounded-lg bg-zinc-800/50" />
                      <div className="animate-pulse rounded-lg bg-zinc-800/40" />
                    </div>
                  </div>
                ) : (
                  <div className="relative flex aspect-square h-full max-h-[500px] w-auto max-w-full flex-col justify-end rounded-xl border border-white/[0.06] bg-zinc-950/70 p-5">
                    <div className="space-y-1.5">
                      <div className="h-4 w-32 animate-pulse rounded bg-zinc-800" />
                      <div className="h-3 w-20 animate-pulse rounded bg-zinc-800/70" />
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom Stage Controls */}
              {mode === "collage" ? (
                <div className="flex shrink-0 flex-col items-center gap-2">
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <div className="h-8 w-24 animate-pulse rounded-full bg-zinc-950" />
                    <div className="flex gap-1.5">
                      {[0, 1, 2, 3, 4, 5].map((idx) => (
                        <div
                          key={idx}
                          className="h-12 w-14 animate-pulse rounded-xl bg-zinc-950"
                        />
                      ))}
                    </div>
                  </div>
                  <div className="h-3 w-72 animate-pulse rounded bg-zinc-800/50" />
                </div>
              ) : (
                <div className="flex shrink-0 flex-col items-center gap-2">
                  <div className="flex items-center gap-2">
                    <div className="h-9 w-20 animate-pulse rounded-xl bg-zinc-950" />
                    <div className="flex gap-1.5">
                      {[0, 1, 2, 3, 4, 5].map((idx) => (
                        <div
                          key={idx}
                          className="h-11 w-11 animate-pulse rounded-lg bg-zinc-950"
                        />
                      ))}
                    </div>
                  </div>
                  <div className="h-3 w-64 animate-pulse rounded bg-zinc-800/50" />
                </div>
              )}
            </div>

            {/* Right Controls Panel */}
            <div className="flex h-full min-h-0 flex-col gap-3.5 rounded-2xl border border-white/[0.08] bg-[#111214] p-4">
              <div className="space-y-1.5">
                <div className="h-3 w-24 animate-pulse rounded bg-zinc-800/70" />
                <div className="h-9 w-full animate-pulse rounded-xl bg-zinc-950" />
              </div>

              <div className="space-y-1.5">
                <div className="h-3 w-32 animate-pulse rounded bg-zinc-800/70" />
                <div className="grid grid-cols-4 gap-1.5">
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                    <div
                      key={idx}
                      className="h-11 animate-pulse rounded-lg bg-zinc-950"
                    />
                  ))}
                </div>
              </div>

              {mode === "collage" ? (
                <>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[0, 1, 2, 3, 4].map((idx) => (
                      <div
                        key={idx}
                        className="aspect-square animate-pulse rounded-lg bg-zinc-950"
                      />
                    ))}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[0, 1, 2, 3].map((idx) => (
                      <div
                        key={idx}
                        className="h-8 animate-pulse rounded-lg bg-zinc-950"
                      />
                    ))}
                  </div>
                  <div className="h-10 w-full animate-pulse rounded-xl bg-zinc-950/70" />
                  <div className="h-10 w-full animate-pulse rounded-xl bg-zinc-950/70" />
                  <div className="grid grid-cols-3 gap-1.5">
                    {[0, 1, 2].map((idx) => (
                      <div
                        key={idx}
                        className="h-8 animate-pulse rounded-lg bg-zinc-950"
                      />
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <div className="h-10 w-full animate-pulse rounded-xl bg-zinc-950/70" />
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="h-8 animate-pulse rounded-lg bg-zinc-950" />
                    <div className="h-8 animate-pulse rounded-lg bg-zinc-950" />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[0, 1, 2].map((idx) => (
                      <div
                        key={idx}
                        className="h-8 animate-pulse rounded-lg bg-zinc-950"
                      />
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="h-8 animate-pulse rounded-lg bg-zinc-950" />
                    <div className="h-8 animate-pulse rounded-lg bg-zinc-950" />
                  </div>
                  <div className="h-10 w-full animate-pulse rounded-xl bg-zinc-950/70" />
                  <div className="h-10 w-full animate-pulse rounded-xl bg-zinc-950/70" />
                </>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export function CollageSkeleton(): JSX.Element {
  return <StudioShellSkeleton mode="collage" />;
}

export function SlideshowSkeleton(): JSX.Element {
  return <StudioShellSkeleton mode="slideshow" />;
}

export function StudioSkeleton(): JSX.Element {
  return <StudioShellSkeleton mode="collage" />;
}
