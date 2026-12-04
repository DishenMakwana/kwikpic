"use client";

import { useCallback, useEffect, useState, type JSX } from "react";
import { FolderScanner } from "@/components/FolderScanner";
import { PageTransition } from "@/components/PageTransition";
import { Sidebar } from "@/components/Sidebar";
import { fetchStats } from "@/lib/api";
import type { LibraryStats } from "@/types/face-search";

export default function LibraryPage(): JSX.Element {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(null);

  const refreshStats = useCallback(async () => {
    try {
      const [data] = await Promise.all([
        fetchStats(),
        new Promise((resolve) => setTimeout(resolve, 350)),
      ]);
      setStats(data);
    } catch {
      // Backend might still be booting
    }
  }, []);

  useEffect(() => {
    refreshStats();
  }, [refreshStats]);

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

          <FolderScanner stats={stats} onScanComplete={refreshStats} />
        </PageTransition>
      </main>
    </div>
  );
}
