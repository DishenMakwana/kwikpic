"use client";

import { useCallback, useEffect, useState, type JSX } from "react";
import { Cpu, FolderCheck, Image as ImageIcon, Users } from "lucide-react";
import { FolderScanner } from "@/components/FolderScanner";
import { PageTransition } from "@/components/PageTransition";
import { Sidebar } from "@/components/Sidebar";
import { fetchStats, getCachedStats } from "@/lib/api";
import type { LibraryClientProps } from "@/types/components";
import type { LibraryStats } from "@/types/face-search";

export function LibraryClient({
  initialStats = null,
}: LibraryClientProps): JSX.Element {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);

  const refreshStats = useCallback(async () => {
    if (!initialStats) {
      const cached = getCachedStats();
      if (cached) setStats(cached);
    }
    try {
      const data = await fetchStats();
      setStats(data);
    } catch {
      // Backend might still be booting
    }
  }, [initialStats]);

  useEffect(() => {
    void refreshStats();
  }, [refreshStats]);

  const kpis = [
    {
      label: "Indexed Photos",
      value: stats ? stats.photo_count.toLocaleString() : null,
      icon: ImageIcon,
      accent: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    },
    {
      label: "Indexed Faces",
      value: stats ? stats.face_count.toLocaleString() : null,
      icon: Users,
      accent: "text-sky-400 bg-sky-500/10 border-sky-500/20",
    },
    {
      label: "Synced Folders",
      value: stats ? stats.synced_folders.length.toLocaleString() : null,
      icon: FolderCheck,
      accent: "text-violet-400 bg-violet-500/10 border-violet-500/20",
    },
    {
      label: "Local Engine",
      value: "CoreML · RAW",
      sub: "JPG, PNG, WEBP, HEIC, DNG",
      icon: Cpu,
      accent: "text-amber-400 bg-amber-500/10 border-amber-500/20",
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100 lg:flex-row">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        stats={stats}
      />

      <main className="min-w-0 flex-1 p-5 sm:p-7 lg:p-8">
        <PageTransition className="w-full space-y-6">
          <div>
            <h1 className="text-lg font-semibold text-zinc-100">
              Photo Library &amp; Sync
            </h1>
            <p className="text-xs text-zinc-400">
              Manage local macOS photo folders, run incremental syncs, or force
              re-sync EXIF metadata.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
            {kpis.map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div
                  key={kpi.label}
                  className="flex items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-4 shadow-lg shadow-black/20"
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${kpi.accent}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-zinc-400">
                      {kpi.label}
                    </p>
                    {kpi.value !== null ? (
                      <p className="truncate text-lg font-semibold text-zinc-100">
                        {kpi.value}
                      </p>
                    ) : (
                      <div className="mt-1 h-5 w-16 animate-pulse rounded bg-zinc-800" />
                    )}
                    {kpi.sub && (
                      <p className="truncate text-[10px] text-zinc-500">
                        {kpi.sub}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <FolderScanner stats={stats} onScanComplete={refreshStats} />
        </PageTransition>
      </main>
    </div>
  );
}
