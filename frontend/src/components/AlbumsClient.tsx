"use client";

import { useCallback, useEffect, useState, type JSX } from "react";
import Link from "next/link";
import { FolderHeart, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import { PageTransition } from "@/components/PageTransition";
import { Sidebar } from "@/components/Sidebar";
import { SmartAlbumModal } from "@/components/SmartAlbumModal";
import {
  createAlbum,
  fetchAlbums,
  fetchStats,
  previewImageUrl,
} from "@/lib/api";
import type { AlbumsClientProps } from "@/types/components";
import type { AlbumSummary, LibraryStats } from "@/types/face-search";

export function AlbumsClient({
  initialStats = null,
  initialAlbums = null,
}: AlbumsClientProps): JSX.Element {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [albums, setAlbums] = useState<AlbumSummary[]>(initialAlbums ?? []);
  const [loading, setLoading] = useState(initialAlbums === null);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showSmartCreate, setShowSmartCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, albumsRes] = await Promise.all([
        fetchStats().catch(() => null),
        fetchAlbums(),
      ]);
      if (statsRes) setStats(statsRes);
      setAlbums(albumsRes.albums);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load albums");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialAlbums === null) {
      void loadData();
    }
  }, [initialAlbums, loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await createAlbum(newTitle.trim(), newDesc.trim());
      setAlbums((prev) => [res.album, ...prev]);
      setNewTitle("");
      setNewDesc("");
      setShowCreate(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create album");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100 lg:flex-row">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        stats={stats}
      />

      <main className="flex min-w-0 flex-1 flex-col p-5 sm:p-7 lg:p-8">
        <PageTransition className="flex w-full flex-1 flex-col space-y-6">
          <section className="flex flex-1 flex-col rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5 shadow-xl shadow-black/20">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
              <div>
                <h1 className="text-base font-semibold text-zinc-100">
                  Albums
                </h1>
                <p className="text-xs text-zinc-400">
                  {loading
                    ? "Loading your albums..."
                    : `${albums.length} custom album${albums.length === 1 ? "" : "s"}`}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadData()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                  />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setShowSmartCreate(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  New Smart Album
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreate(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Album
                </button>
              </div>
            </div>

            {error && (
              <p className="mb-4 rounded-xl border border-red-900/60 bg-red-950/40 px-4 py-3 text-xs text-red-300">
                {error}
              </p>
            )}

            {loading ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-60 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-950/60"
                  />
                ))}
              </div>
            ) : albums.length === 0 ? (
              <div className="flex min-h-[300px] flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-zinc-950/40 py-14 text-center">
                <FolderHeart className="mb-3 h-8 w-8 text-zinc-600" />
                <p className="text-sm font-medium text-zinc-300">
                  No custom albums yet
                </p>
                <p className="mt-1 max-w-sm text-xs text-zinc-500">
                  Create an album or select photos in Gallery to group your favorite shots together.
                </p>
                <button
                  type="button"
                  onClick={() => setShowCreate(true)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create First Album
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {albums.map((album) => (
                  <Link
                    key={album.id}
                    href={`/albums/${album.id}`}
                    className="group overflow-hidden rounded-2xl border border-white/[0.08] bg-zinc-950/70 transition hover:border-emerald-500/40"
                  >
                    <div className="relative aspect-[4/3] overflow-hidden bg-zinc-900">
                      {album.cover_photo_id ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={previewImageUrl(album.cover_photo_id)}
                          alt={album.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-600">
                          <FolderHeart className="h-9 w-9" />
                        </div>
                      )}
                      {album.is_smart && (
                        <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 backdrop-blur-md">
                          <Sparkles className="h-2.5 w-2.5" />
                          Smart
                        </span>
                      )}
                    </div>
                    <div className="p-3.5">
                      <h2 className="truncate text-sm font-semibold text-zinc-100">
                        {album.title}
                      </h2>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        {album.photo_count} photo{album.photo_count === 1 ? "" : "s"}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </PageTransition>
      </main>

      {showCreate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setShowCreate(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-zinc-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-zinc-100">
                Create New Album
              </h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Album title (e.g. Wedding Reception)"
                maxLength={120}
                required
                className="w-full rounded-xl border border-white/[0.1] bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/50 focus:outline-none"
              />
              <textarea
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Optional description..."
                rows={2}
                maxLength={500}
                className="w-full rounded-xl border border-white/[0.1] bg-zinc-950 px-3.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/50 focus:outline-none"
              />
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-xl border border-white/[0.08] px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !newTitle.trim()}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  {creating ? "Creating..." : "Create Album"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <SmartAlbumModal
        open={showSmartCreate}
        folders={stats?.synced_folders ?? []}
        onClose={() => setShowSmartCreate(false)}
        onSaved={(saved) => {
          setAlbums((prev) => [saved, ...prev]);
        }}
      />
    </div>
  );
}
