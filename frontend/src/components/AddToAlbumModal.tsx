"use client";

import { useEffect, useState, type JSX } from "react";
import { FolderHeart, Loader2, Plus, X } from "lucide-react";
import {
  addPhotosToAlbum,
  createAlbum,
  fetchAlbums,
  thumbnailUrl,
} from "@/lib/api";
import type { AddToAlbumModalProps } from "@/types/components";
import type { AlbumSummary } from "@/types/face-search";

export function AddToAlbumModal({
  open,
  photoIds,
  onClose,
  onAdded,
}: AddToAlbumModalProps): JSX.Element | null {
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetchAlbums()
      .then((res) => {
        if (active) setAlbums(res.albums.filter((a) => !a.is_smart));
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load albums");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const handleSelectAlbum = async (album: AlbumSummary) => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await addPhotosToAlbum(album.id, photoIds);
      onAdded?.(album.title, res.added);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add to album");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await createAlbum(title, "", photoIds);
      setNewTitle("");
      onAdded?.(res.album.title, photoIds.length);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create album");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-zinc-900 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Add to Album
            </h2>
            <p className="text-xs text-zinc-400">
              {photoIds.length} photo{photoIds.length === 1 ? "" : "s"} selected
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleCreateAndAdd} className="mb-4 flex gap-2">
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="New album name..."
            maxLength={120}
            className="min-w-0 flex-1 rounded-xl border border-white/[0.1] bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/50 focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting || !newTitle.trim()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Create &amp; Add
          </button>
        </form>

        {error && (
          <p className="mb-3 rounded-xl border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">
            {error}
          </p>
        )}

        <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
          {loading ? (
            <div className="flex items-center justify-center py-8 text-xs text-zinc-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading albums...
            </div>
          ) : albums.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500">
              No existing albums yet. Create one above.
            </p>
          ) : (
            albums.map((album) => (
              <button
                key={album.id}
                type="button"
                disabled={submitting}
                onClick={() => void handleSelectAlbum(album)}
                className="flex w-full items-center gap-3 rounded-xl border border-white/[0.06] bg-zinc-950/60 p-2.5 text-left transition hover:border-emerald-500/40 hover:bg-zinc-900 disabled:opacity-50"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-800">
                  {album.cover_photo_id ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbnailUrl(album.cover_photo_id)}
                      alt={album.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <FolderHeart className="h-5 w-5 text-zinc-500" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-100">
                    {album.title}
                  </p>
                  <p className="text-xs text-zinc-400">
                    {album.photo_count} photo{album.photo_count === 1 ? "" : "s"}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
