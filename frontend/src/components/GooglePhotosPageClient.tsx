"use client";

import { useCallback, useEffect, useState, type JSX } from "react";
import { GooglePhotosSyncCard } from "@/components/GooglePhotosSyncCard";
import { PageTransition } from "@/components/PageTransition";
import { Sidebar } from "@/components/Sidebar";
import { fetchStats, getCachedStats } from "@/lib/api";
import type { GooglePhotosPageClientProps } from "@/types/components";
import type { LibraryStats } from "@/types/face-search";

export function GooglePhotosPageClient({
  initialStats = null,
  initialAccounts = null,
}: GooglePhotosPageClientProps): JSX.Element {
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

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100 lg:flex-row">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        stats={stats}
      />

      <main className="flex min-w-0 flex-1 flex-col p-5 sm:p-7 lg:p-8">
        <PageTransition className="w-full space-y-6">
          <div>
            <h1 className="text-lg font-semibold text-zinc-100">
              Google Photos Sync
            </h1>
            <p className="text-xs text-zinc-400">
              Import archives from multiple Google accounts via Google Takeout
              or sync selected albums using the Google Photos Picker API.
            </p>
          </div>

          <GooglePhotosSyncCard
            initialAccounts={initialAccounts}
            onImportComplete={refreshStats}
          />
        </PageTransition>
      </main>
    </div>
  );
}
