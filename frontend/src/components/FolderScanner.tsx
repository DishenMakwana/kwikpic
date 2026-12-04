"use client";

import { useEffect, useState, type JSX } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Database,
  FolderCheck,
  FolderSearch,
  Loader2,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { DeleteFolderModal } from "@/components/DeleteFolderModal";
import {
  cancelFolderScan,
  deleteSyncedFolder,
  fetchStats,
  renameSyncedFolder,
  startFolderScan,
} from "@/lib/api";
import type { FolderScannerProps } from "@/types/components";
import type { ScanProgress, SyncedFolder } from "@/types/face-search";

function formatLastSynced(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "Unknown";
  return dt.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function FolderScanner({
  stats,
  onScanComplete,
}: FolderScannerProps): JSX.Element {
  const [folderPath, setFolderPath] = useState("");
  const [concurrency, setConcurrency] = useState(5);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedFolderId, setCopiedFolderId] = useState<number | null>(null);
  const [editingFolderId, setEditingFolderId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [folderToDelete, setFolderToDelete] = useState<SyncedFolder | null>(
    null
  );
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (stats?.scan) {
      setProgress(stats.scan);
    }
  }, [stats]);

  async function handleCopyFolderPath(id: number, path: string) {
    await navigator.clipboard.writeText(path);
    setCopiedFolderId(id);
    setTimeout(() => {
      setCopiedFolderId((prev) => (prev === id ? null : prev));
    }, 1500);
  }

  function startEditingFolder(folder: SyncedFolder, fallbackName: string) {
    setEditingFolderId(folder.id);
    setEditingName(folder.display_name || fallbackName);
  }

  async function saveFolderName(folderId: number) {
    const trimmed = editingName.trim();
    if (!trimmed || savingName) return;
    setSavingName(true);
    setError(null);
    try {
      await renameSyncedFolder(folderId, trimmed);
      setEditingFolderId(null);
      onScanComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rename folder");
    } finally {
      setSavingName(false);
    }
  }

  async function handleConfirmDelete() {
    if (!folderToDelete || isDeleting) return;
    setIsDeleting(true);
    setError(null);
    try {
      await deleteSyncedFolder(folderToDelete.id);
      if (folderPath === folderToDelete.folder_path) {
        setFolderPath("");
      }
      await onScanComplete();
      setFolderToDelete(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete folder record"
      );
    } finally {
      setIsDeleting(false);
    }
  }

  useEffect(() => {
    const es = new EventSource("/api/index/events");
    es.onmessage = (event) => {
      try {
        const data: ScanProgress = JSON.parse(event.data);
        setProgress(data);
        if (data.status === "completed" || data.status === "cancelled") {
          onScanComplete();
        }
      } catch {
        // ignore keepalive parse errors
      }
    };
    return () => es.close();
  }, [onScanComplete]);

  // Poll /api/stats while running in case SSE is buffered by the dev proxy
  useEffect(() => {
    if (progress?.status !== "running") return;
    const timer = setInterval(async () => {
      try {
        const fresh = await fetchStats();
        setProgress(fresh.scan);
        if (
          fresh.scan.status === "completed" ||
          fresh.scan.status === "cancelled" ||
          fresh.scan.status === "error"
        ) {
          onScanComplete();
        }
      } catch {
        // ignore transient network errors during scan
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [progress?.status, onScanComplete]);

  async function triggerScan(targetPath: string, force = false) {
    if (!targetPath.trim()) return;
    setError(null);
    try {
      const initial = await startFolderScan(
        targetPath.trim(),
        force,
        concurrency
      );
      setProgress(initial);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start scan");
    }
  }

  async function handleScan(e: React.FormEvent) {
    e.preventDefault();
    await triggerScan(folderPath, false);
  }

  async function handleCancel() {
    setError(null);
    try {
      const updated = await cancelFolderScan();
      setProgress(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to stop scan");
    }
  }

  const isRunning = progress?.status === "running";
  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.processed / progress.total) * 100))
      : 0;

  const syncedFolders = stats?.synced_folders ?? [];

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-zinc-900/70 p-4 shadow-xl shadow-black/20">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">
            Local Photo Library
          </h2>
          <p className="text-[11px] text-zinc-400">
            PostgreSQL · .jpg, .png, .webp, .heic
          </p>
        </div>
      </div>

      <form onSubmit={handleScan} className="space-y-2.5">
        <div className="relative">
          <FolderSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={folderPath}
            onChange={(e) => setFolderPath(e.target.value)}
            placeholder="/Users/you/Pictures"
            className="w-full rounded-xl border border-white/[0.08] bg-zinc-950/90 py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500/80 focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/90 px-2.5 py-1.5 text-xs">
            <span className="inline-flex items-center gap-1.5 pl-1 text-zinc-400">
              <Cpu className="h-3.5 w-3.5 text-emerald-400" />
              <span>Parallel</span>
            </span>
            <div className="flex items-center rounded-lg border border-white/[0.08] bg-zinc-900/90 p-0.5">
              <button
                type="button"
                disabled={isRunning || concurrency <= 1}
                onClick={() => setConcurrency((c) => Math.max(1, c - 1))}
                aria-label="Decrease parallel workers"
                className="rounded-md p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Minus className="h-3 w-3" />
              </button>
              <input
                type="number"
                min={1}
                max={16}
                value={concurrency}
                disabled={isRunning}
                onChange={(e) => {
                  const n = parseInt(e.target.value, 10);
                  if (!Number.isNaN(n)) {
                    setConcurrency(Math.max(1, Math.min(16, n)));
                  }
                }}
                aria-label="Parallel workers"
                className="w-8 bg-transparent text-center font-mono text-xs font-semibold text-zinc-100 [appearance:textfield] focus:outline-none disabled:opacity-50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <button
                type="button"
                disabled={isRunning || concurrency >= 16}
                onClick={() => setConcurrency((c) => Math.min(16, c + 1))}
                aria-label="Increase parallel workers"
                className="rounded-md p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          </div>
          <button
            type="submit"
            disabled={isRunning || !folderPath.trim()}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isRunning ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Scanning...
              </>
            ) : (
              <>
                <RefreshCw className="h-3.5 w-3.5" />
                Sync Folder
              </>
            )}
          </button>
          {isRunning ? (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/25"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              disabled={!folderPath.trim()}
              onClick={() => triggerScan(folderPath, true)}
              title="Re-scan all files and refresh EXIF metadata"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-zinc-950/70 px-4 py-2.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Force Re-sync
            </button>
          )}
        </div>
      </form>

      {error && (
        <p className="mt-2.5 rounded-lg border border-red-900/60 bg-red-950/40 px-3 py-2 text-[11px] text-red-300">
          {error}
        </p>
      )}

      {progress && progress.status !== "idle" && (
        <div className="mt-3 space-y-1.5 rounded-xl border border-white/[0.06] bg-zinc-950/60 p-3">
          <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              {progress.status === "completed" && (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              )}
              {progress.status === "cancelled" && (
                <XCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              )}
              <span
                className={`truncate ${
                  progress.status === "completed"
                    ? "font-medium text-emerald-300"
                    : progress.status === "cancelled"
                      ? "font-medium text-amber-300"
                      : ""
                }`}
              >
                {progress.current_file
                  ? `Processing: ${progress.current_file}`
                  : progress.status === "completed"
                    ? `Process completed — ${progress.message || "Sync finished."}`
                    : progress.message || "Ready"}
              </span>
            </span>
            <span className="shrink-0 font-mono text-zinc-300">
              {progress.processed}/{progress.total} ({pct}%)
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className={`h-full transition-all duration-300 ${
                progress.status === "error"
                  ? "bg-red-500"
                  : progress.status === "completed"
                    ? "bg-emerald-500"
                    : progress.status === "cancelled"
                      ? "bg-amber-500"
                      : "bg-sky-500"
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {stats === null ? (
        <div className="mt-3 border-t border-white/[0.06] pt-3">
          <div className="mb-2.5 h-3 w-28 animate-pulse rounded bg-zinc-800/80" />
          <div className="space-y-2.5">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="animate-pulse rounded-xl border border-white/[0.06] bg-zinc-950/60 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="h-4 w-4 rounded bg-zinc-800" />
                    <div className="h-4 w-40 rounded bg-zinc-800" />
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="h-5 w-16 rounded-full bg-zinc-800/80" />
                    <div className="h-5 w-16 rounded-full bg-zinc-800/80" />
                    <div className="h-5 w-24 rounded bg-zinc-800/60" />
                  </div>
                </div>
                <div className="mt-2 h-3 w-72 max-w-full rounded bg-zinc-800/50" />
              </div>
            ))}
          </div>
        </div>
      ) : syncedFolders.length > 0 && (
        <div className="mt-3 border-t border-white/[0.06] pt-3">
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Synced Folders
          </p>
          <div className="space-y-2.5">
            <AnimatePresence initial={false}>
              {syncedFolders.map((folder, idx) => {
                const fallbackName =
                  folder.folder_path.split("/").filter(Boolean).pop() ||
                  folder.folder_path;
                const displayName = folder.display_name || fallbackName;
                const isSelected = folderPath === folder.folder_path;
                const isCopied = copiedFolderId === folder.id;
                const isEditing = editingFolderId === folder.id;
                return (
                  <motion.div
                    key={folder.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.97 }}
                    transition={{
                      duration: 0.2,
                      delay: Math.min(idx * 0.04, 0.2),
                    }}
                    onClick={() =>
                      !isEditing && setFolderPath(folder.folder_path)
                    }
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (!isEditing && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        setFolderPath(folder.folder_path);
                      }
                    }}
                    className={`cursor-pointer rounded-xl border p-3.5 text-left transition ${
                      isSelected
                        ? "border-sky-500/40 bg-sky-500/10 text-zinc-100"
                        : "border-white/[0.06] bg-zinc-950/60 text-zinc-300 hover:border-white/[0.14] hover:bg-zinc-900/80"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div
                        className="flex min-w-0 items-center gap-2"
                        onClick={(e) => isEditing && e.stopPropagation()}
                      >
                        <FolderCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={editingName}
                              autoFocus
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  saveFolderName(folder.id);
                                } else if (e.key === "Escape") {
                                  setEditingFolderId(null);
                                }
                              }}
                              className="w-56 rounded-lg border border-sky-500/50 bg-zinc-900 px-2.5 py-1 text-sm font-medium text-zinc-100 focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={savingName || !editingName.trim()}
                              onClick={() => saveFolderName(folder.id)}
                              title="Save name"
                              className="rounded-lg bg-emerald-500 p-1.5 text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingFolderId(null)}
                              title="Cancel"
                              className="rounded-lg border border-white/[0.1] bg-zinc-900 p-1.5 text-zinc-300 transition hover:bg-zinc-800"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span className="truncate text-sm font-semibold text-zinc-100">
                              {displayName}
                            </span>
                            <button
                              type="button"
                              title="Edit folder name"
                              onClick={(e) => {
                                e.stopPropagation();
                                startEditingFolder(folder, fallbackName);
                              }}
                              className="rounded-md p-1 text-zinc-500 transition hover:bg-white/[0.08] hover:text-zinc-200"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-900/90 px-2.5 py-1 text-[11px] text-zinc-300">
                          <Database className="h-3 w-3 text-emerald-400" />
                          Indexed Photos:{" "}
                          <span className="font-mono font-semibold text-zinc-100">
                            {folder.photo_count}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-900/90 px-2.5 py-1 text-[11px] text-zinc-300">
                          <Users className="h-3 w-3 text-sky-400" />
                          Indexed Faces:{" "}
                          <span className="font-mono font-semibold text-zinc-100">
                            {folder.face_count}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-900/90 px-2.5 py-1 text-[11px] text-zinc-300">
                          <Clock className="h-3 w-3 text-amber-400" />
                          Last Synced:{" "}
                          <span className="font-medium text-zinc-100">
                            {formatLastSynced(folder.last_synced_at)}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyFolderPath(folder.id, folder.folder_path)
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-800"
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copy Path
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setFolderToDelete(folder)}
                          title="Delete record from database"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </button>
                      </div>
                    </div>

                    <p className="mt-2 break-all font-mono text-xs text-zinc-400">
                      {folder.folder_path}
                    </p>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        </div>
      )}

      <DeleteFolderModal
        folder={folderToDelete}
        isDeleting={isDeleting}
        onCancel={() => setFolderToDelete(null)}
        onConfirm={handleConfirmDelete}
      />
    </section>
  );
}
