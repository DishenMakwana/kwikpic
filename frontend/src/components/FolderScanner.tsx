"use client";

import { useEffect, useMemo, useRef, useState, type JSX } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Cpu,
  Folder,
  FolderOpen,
  FolderSearch,
  FolderTree,
  HardDrive,
  Images,
  Laptop,
  Loader2,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Users,
  WifiOff,
  X,
  XCircle,
  Database,
} from "lucide-react";
import { DeleteFolderModal } from "@/components/DeleteFolderModal";
import {
  cancelFolderScan,
  deleteSyncedFolder,
  fetchFolderTreePreview,
  fetchStats,
  generateMissingPreviews,
  renameSyncedFolder,
  revealFolderInFinder,
  startFolderScan,
} from "@/lib/api";
import type { FolderScannerProps } from "@/types/components";
import type {
  FolderTreeNode,
  FolderTreePreview,
  ScanProgress,
  SyncedFolder,
} from "@/types/face-search";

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

function sanitizeFolderPath(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(['"])([\s\S]*)\1$/);
  return match ? match[2].trim() : raw;
}

function formatStorageSize(bytes?: number, mb?: number): string {
  const totalBytes =
    typeof bytes === "number"
      ? bytes
      : typeof mb === "number"
        ? mb * 1024 * 1024
        : 0;
  const KB = 1024;
  const MB = KB * 1024;
  const GB = MB * 1024;
  const TB = GB * 1024;

  if (totalBytes >= TB) {
    return `${(totalBytes / TB).toLocaleString(undefined, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 2,
    })} TB`;
  }
  if (totalBytes >= GB) {
    return `${(totalBytes / GB).toLocaleString(undefined, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 2,
    })} GB`;
  }
  const mbVal = totalBytes / MB;
  return `${mbVal.toLocaleString(undefined, {
    minimumFractionDigits: mbVal > 0 && mbVal < 10 ? 1 : 0,
    maximumFractionDigits: 1,
  })} MB`;
}

function getFolderDisplayName(folder: SyncedFolder): string {
  const custom = folder.display_name?.trim();
  if (custom) return custom;
  const cleaned = folder.folder_path.replace(/[/\\]+$/, "");
  const parts = cleaned.split(/[/\\]/);
  return parts[parts.length - 1] || folder.folder_path;
}

export function FolderScanner({
  stats,
  onScanComplete,
}: FolderScannerProps): JSX.Element {
  const [folderPath, setFolderPath] = useState("");
  const [folderFilter, setFolderFilter] = useState("");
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
  const [treePreview, setTreePreview] = useState<FolderTreePreview | null>(
    null
  );
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const treeCacheRef = useRef<Map<string, FolderTreePreview>>(new Map());
  const lastPhotoCountRef = useRef<number | undefined>(stats?.photo_count);

  useEffect(() => {
    if (stats?.scan && stats.scan.source !== "google_photos") {
      setProgress(stats.scan);
    }
    if (
      lastPhotoCountRef.current !== undefined &&
      stats?.photo_count !== lastPhotoCountRef.current
    ) {
      treeCacheRef.current.clear();
    }
    lastPhotoCountRef.current = stats?.photo_count;
  }, [stats]);

  useEffect(() => {
    const trimmed = folderPath.trim();
    if (!trimmed) {
      setTreePreview(null);
      setTreeError(null);
      setTreeLoading(false);
      return;
    }

    const sessionCached = treeCacheRef.current.get(trimmed);
    if (sessionCached) {
      setTreePreview(sessionCached);
      setTreeError(null);
      setTreeLoading(false);
      const defaultExpanded = new Set<string>([sessionCached.tree.path]);
      for (const child of sessionCached.tree.children) {
        defaultExpanded.add(child.path);
      }
      setExpandedNodes(defaultExpanded);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setTreeLoading(true);
      setTreeError(null);
      try {
        const preview = await fetchFolderTreePreview(trimmed);
        if (cancelled) return;
        treeCacheRef.current.set(trimmed, preview);
        setTreePreview(preview);
        const defaultExpanded = new Set<string>([preview.tree.path]);
        for (const child of preview.tree.children) {
          defaultExpanded.add(child.path);
        }
        setExpandedNodes(defaultExpanded);
      } catch (err) {
        if (cancelled) return;
        setTreePreview(null);
        setTreeError(
          err instanceof Error ? err.message : "Unable to read folder structure"
        );
      } finally {
        if (!cancelled) setTreeLoading(false);
      }
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [folderPath, stats?.photo_count]);

  function toggleTreeNode(path: string) {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }

  function renderTreeNode(node: FolderTreeNode, depth = 0): JSX.Element {
    const hasChildren = node.children.length > 0;
    const isExpanded = expandedNodes.has(node.path);
    const allSynced =
      node.total_images > 0 && node.synced_total >= node.total_images;
    const partiallySynced =
      node.synced_total > 0 && node.synced_total < node.total_images;

    return (
      <div key={node.path}>
        <div
          style={{ paddingLeft: `${depth * 18 + 8}px` }}
          onClick={() => hasChildren && toggleTreeNode(node.path)}
          className={`flex items-center justify-between gap-2 rounded-lg py-1.5 pr-2.5 text-xs transition ${
            hasChildren
              ? "cursor-pointer hover:bg-white/[0.04]"
              : "hover:bg-white/[0.02]"
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {hasChildren ? (
              <span className="flex h-4 w-4 shrink-0 items-center justify-center text-zinc-400">
                <ChevronRight
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                    isExpanded ? "rotate-90" : ""
                  }`}
                />
              </span>
            ) : (
              <span className="h-4 w-4 shrink-0" />
            )}

            {isExpanded && hasChildren ? (
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <Folder className="h-3.5 w-3.5 shrink-0 text-emerald-400/80" />
            )}

            <span className="truncate font-medium text-zinc-200">
              {node.name}
            </span>

            {hasChildren && node.direct_images > 0 && (
              <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                ({node.direct_images} direct)
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.07] bg-zinc-900/90 px-2 py-0.5 font-mono text-[11px] text-zinc-400">
              {formatStorageSize(node.total_size_bytes, node.total_size_mb)}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.07] bg-zinc-900/90 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
              <Images className="h-3 w-3 text-zinc-400" />
              {node.total_images.toLocaleString()}
            </span>

            {node.total_images === 0 ? (
              <span className="rounded-md border border-zinc-800 bg-zinc-900/60 px-2 py-0.5 text-[10px] text-zinc-500">
                Empty
              </span>
            ) : allSynced ? (
              <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-medium text-[10px] text-emerald-300">
                Synced
              </span>
            ) : partiallySynced ? (
              <span className="rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                {node.synced_total.toLocaleString()}/
                {node.total_images.toLocaleString()} synced
              </span>
            ) : (
              <span className="rounded-md border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 font-medium text-[10px] text-sky-300">
                New
              </span>
            )}
          </div>
        </div>

        <AnimatePresence initial={false}>
          {hasChildren && isExpanded && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="ml-4 overflow-hidden border-l border-white/[0.06]"
            >
              {node.children.map((child) => renderTreeNode(child, depth + 1))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  async function handleCopyFolderPath(id: number, path: string) {
    await navigator.clipboard.writeText(path);
    setCopiedFolderId(id);
    setTimeout(() => {
      setCopiedFolderId((prev) => (prev === id ? null : prev));
    }, 1500);
  }

  function startEditingFolder(folder: SyncedFolder) {
    setEditingFolderId(folder.id);
    setEditingName(getFolderDisplayName(folder));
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

  async function handleGenerateMissingPreviews() {
    if (isRunning) return;
    setError(null);
    try {
      const initial = await generateMissingPreviews({ concurrency });
      setProgress(initial);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to start smart preview generation"
      );
    }
  }

  useEffect(() => {
    const es = new EventSource("/api/index/events");
    es.onmessage = (event) => {
      try {
        const data: ScanProgress = JSON.parse(event.data);
        if (data.source === "google_photos") return;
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
        if (fresh.scan.source === "google_photos") return;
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

  const syncedFolders = useMemo(
    () => stats?.synced_folders ?? [],
    [stats?.synced_folders]
  );

  const filteredFolders = useMemo(() => {
    const q = folderFilter.trim().toLowerCase();
    if (!q) return syncedFolders;
    return syncedFolders.filter(
      (f) =>
        getFolderDisplayName(f).toLowerCase().includes(q) ||
        f.folder_path.toLowerCase().includes(q)
    );
  }, [syncedFolders, folderFilter]);

  return (
    <div className="space-y-6">
      {/* Unified Sync Command Bar Card */}
      <section className="rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-5 shadow-xl shadow-black/20">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Sync Local Folder
            </h2>
            <p className="text-xs text-zinc-400">
              Enter a folder path to recursively index all nested subfolders
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-zinc-950/80 px-2.5 py-1 text-[11px] text-zinc-400">
            <Cpu className="h-3 w-3 text-emerald-400" />
            PostgreSQL · Local Indexer
          </span>
        </div>

        <form
          onSubmit={handleScan}
          className="flex flex-col gap-2.5 lg:flex-row lg:items-center"
        >
          <div className="relative min-w-0 flex-1">
            <FolderSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={folderPath}
              onChange={(e) =>
                setFolderPath(sanitizeFolderPath(e.target.value))
              }
              placeholder="/Users/you/Pictures"
              className="w-full rounded-xl border border-white/[0.08] bg-zinc-950/90 py-2.5 pl-10 pr-8 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
            />
            {folderPath && !isRunning && (
              <button
                type="button"
                onClick={() => setFolderPath("")}
                aria-label="Clear path"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/90 px-2.5 py-1.5 text-xs">
              <span className="pl-1 text-zinc-400">Workers</span>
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
                  className="w-7 bg-transparent text-center font-mono text-xs font-semibold text-zinc-100 [appearance:textfield] focus:outline-none disabled:opacity-50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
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
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 shadow-lg shadow-emerald-950/40 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-45"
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
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/25"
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
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-zinc-950/80 px-3.5 py-2.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45"
              >
                Force Re-sync
              </button>
            )}
          </div>
        </form>

        {error && (
          <p className="mt-3 rounded-xl border border-red-900/60 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-300">
            {error}
          </p>
        )}

        <AnimatePresence initial={false}>
          {folderPath.trim() && (treeLoading || treePreview || treeError) && (
            <motion.div
              key="folder-tree-preview"
              initial={{ opacity: 0, height: 0, y: -6 }}
              animate={{ opacity: 1, height: "auto", y: 0 }}
              exit={{ opacity: 0, height: 0, y: -6 }}
              transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="mt-3.5 rounded-xl border border-white/[0.07] bg-zinc-950/75 p-3.5">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
                  <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
                    <FolderTree className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Folder Structure Preview</span>
                    {treeLoading && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />
                    )}
                  </div>

                  {treePreview && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.98 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.2 }}
                      className="flex flex-wrap items-center gap-1.5 text-[11px]"
                    >
                      <span className="rounded-md border border-white/[0.08] bg-zinc-900 px-2 py-0.5 font-mono text-zinc-300">
                        {formatStorageSize(
                          treePreview.total_size_bytes,
                          treePreview.total_size_mb
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-zinc-900 px-2 py-0.5 font-mono text-zinc-200">
                        <Images className="h-3 w-3 text-emerald-400" />
                        {treePreview.total_images.toLocaleString()} total
                      </span>
                      <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-emerald-300">
                        {treePreview.synced_images.toLocaleString()} synced
                      </span>
                      {treePreview.pending_images > 0 && (
                        <span className="rounded-md border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 font-mono text-sky-300">
                          {treePreview.pending_images.toLocaleString()} new
                        </span>
                      )}
                      <span className="rounded-md border border-white/[0.08] bg-zinc-900 px-2 py-0.5 font-mono text-zinc-400">
                        {treePreview.total_subfolders}{" "}
                        {treePreview.total_subfolders === 1
                          ? "subfolder"
                          : "subfolders"}
                      </span>
                      {treePreview.storage_type === "external" ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-300">
                          <HardDrive className="h-3 w-3" />
                          External
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700/60 bg-zinc-800/70 px-2 py-0.5 font-medium text-zinc-300">
                          <Laptop className="h-3 w-3" />
                          Internal
                        </span>
                      )}
                    </motion.div>
                  )}
                </div>

                {treeError ? (
                  <motion.p
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="text-xs text-rose-300"
                  >
                    {treeError}
                  </motion.p>
                ) : treePreview ? (
                  <motion.div
                    key={treePreview.folder_path}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, ease: "easeOut" }}
                    className="max-h-72 overflow-y-auto pr-1"
                  >
                    {renderTreeNode(treePreview.tree)}
                    {treePreview.truncated && (
                      <p className="mt-2 px-2 text-[11px] text-amber-300/90">
                        Tree preview capped at 500 folders; full recursive scan
                        will still index all subfolders.
                      </p>
                    )}
                  </motion.div>
                ) : (
                  <p className="text-xs text-zinc-500">
                    Inspecting folder hierarchy...
                  </p>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {progress && progress.status !== "idle" && (
          <div className="mt-3.5 space-y-2 rounded-xl border border-white/[0.06] bg-zinc-950/70 p-3.5">
            <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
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
              <span className="shrink-0 font-mono text-[11px] text-zinc-300">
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
                        : "bg-emerald-400"
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Synced Folders Bento Grid */}
      <section className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5 shadow-xl shadow-black/20">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3.5">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold text-zinc-100">
              Synced Folders
            </h2>
            {stats !== null && (
              <span className="rounded-full border border-white/[0.08] bg-zinc-950/80 px-2.5 py-0.5 font-mono text-[11px] font-medium text-zinc-400">
                {syncedFolders.length}
              </span>
            )}
          </div>

          {syncedFolders.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {(stats?.missing_previews ?? 0) > 0 && (
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={handleGenerateMissingPreviews}
                  title="Generate 2048px WebP smart previews for already-synced photos without re-running face detection"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Images className="h-3.5 w-3.5 text-amber-300" />
                  <span>
                    Generate Smart Previews (
                    {stats?.missing_previews?.toLocaleString()})
                  </span>
                </button>
              )}
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={folderFilter}
                  onChange={(e) => setFolderFilter(e.target.value)}
                  placeholder="Filter folders..."
                  className="w-full rounded-xl border border-white/[0.08] bg-zinc-950/80 py-1.5 pl-8 pr-7 text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-emerald-500/50 focus:outline-none"
                />
                {folderFilter && (
                  <button
                    type="button"
                    onClick={() => setFolderFilter("")}
                    aria-label="Clear filter"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {stats === null ? (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 9 }).map((_, idx) => (
              <div
                key={idx}
                className="animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-950/60 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="h-9 w-9 rounded-xl bg-zinc-800/90" />
                    <div className="space-y-1.5">
                      <div className="h-4 w-32 rounded bg-zinc-800" />
                      <div className="h-2.5 w-44 rounded bg-zinc-800/60" />
                    </div>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-white/[0.05] pt-3">
                  <div className="flex gap-2">
                    <div className="h-5 w-16 rounded-md bg-zinc-800/80" />
                    <div className="h-5 w-16 rounded-md bg-zinc-800/80" />
                  </div>
                  <div className="h-4 w-20 rounded bg-zinc-800/60" />
                </div>
              </div>
            ))}
          </div>
        ) : syncedFolders.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-zinc-950/40 py-14 text-center">
            <Folder className="mb-2.5 h-8 w-8 text-zinc-600" />
            <p className="text-sm font-medium text-zinc-300">
              No folders synced yet
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Paste a macOS folder path above to start indexing your photos.
            </p>
          </div>
        ) : filteredFolders.length === 0 ? (
          <p className="py-10 text-center text-xs text-zinc-500">
            No synced folders match &ldquo;{folderFilter}&rdquo;.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            <AnimatePresence initial={false}>
              {filteredFolders.map((folder, idx) => {
                const displayName = getFolderDisplayName(folder);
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
                      delay: Math.min(idx * 0.02, 0.12),
                      ease: [0.22, 1, 0.36, 1],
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
                    className={`group flex cursor-pointer flex-col justify-between rounded-2xl border p-4 text-left transition ${
                      isSelected
                        ? "border-emerald-500/45 bg-emerald-500/[0.06] shadow-lg shadow-emerald-950/20"
                        : "border-white/[0.07] bg-zinc-950/60 hover:border-white/[0.15] hover:bg-zinc-900/70"
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div
                          className="flex min-w-0 flex-1 items-start gap-2.5"
                          onClick={(e) => isEditing && e.stopPropagation()}
                        >
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400">
                            <Folder className="h-4 w-4" />
                          </div>

                          {isEditing ? (
                            <div className="flex min-w-0 flex-1 items-center gap-1">
                              <input
                                type="text"
                                value={editingName}
                                autoFocus
                                onChange={(e) => setEditingName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    void saveFolderName(folder.id);
                                  } else if (e.key === "Escape") {
                                    setEditingFolderId(null);
                                  }
                                }}
                                className="min-w-0 flex-1 rounded-lg border border-emerald-500/50 bg-zinc-900 px-2 py-1 text-xs font-medium text-zinc-100 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={savingName || !editingName.trim()}
                                onClick={() => void saveFolderName(folder.id)}
                                title="Save name"
                                className="rounded-lg bg-emerald-500 p-1 text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingFolderId(null)}
                                title="Cancel"
                                className="rounded-lg border border-white/[0.1] bg-zinc-900 p-1 text-zinc-300 transition hover:bg-zinc-800"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex min-w-0 flex-1 items-start gap-1.5">
                              <h3
                                title={displayName}
                                className="min-w-0 break-all text-sm font-semibold leading-snug text-zinc-100"
                              >
                                {displayName}
                              </h3>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  startEditingFolder(folder);
                                }}
                                title="Rename folder label"
                                className="shrink-0 rounded-md p-0.5 text-zinc-500 opacity-0 transition hover:bg-zinc-800 hover:text-zinc-200 group-hover:opacity-100"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {!isEditing && (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              disabled={isRunning}
                              onClick={(e) => {
                                e.stopPropagation();
                                setFolderPath(folder.folder_path);
                                void triggerScan(folder.folder_path, false);
                              }}
                              title="Sync this folder"
                              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-emerald-300 disabled:opacity-40"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleCopyFolderPath(
                                  folder.id,
                                  folder.folder_path
                                );
                              }}
                              title="Copy folder path"
                              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
                            >
                              {isCopied ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={folder.is_connected === false}
                              onClick={async (e) => {
                                e.stopPropagation();
                                setError(null);
                                try {
                                  await revealFolderInFinder(folder.id);
                                } catch (err) {
                                  setError(
                                    err instanceof Error
                                      ? err.message
                                      : "Failed to open folder in Finder"
                                  );
                                }
                              }}
                              title={
                                folder.is_connected === false
                                  ? "Drive offline"
                                  : "Open folder in Finder"
                              }
                              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-sky-300 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              <FolderOpen className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isRunning}
                              onClick={(e) => {
                                e.stopPropagation();
                                setFolderToDelete(folder);
                              }}
                              title="Remove folder from database"
                              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-rose-950/60 hover:text-rose-300 disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <p
                        title={folder.folder_path}
                        className="mt-2.5 break-words [overflow-wrap:anywhere] font-mono text-[11px] leading-relaxed text-zinc-400"
                      >
                        {folder.folder_path}
                      </p>
                    </div>

                    <div className="mt-4 flex flex-col gap-2.5 border-t border-white/[0.06] pt-3 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 font-mono font-medium text-emerald-300">
                          <Database className="h-3 w-3" />
                          {folder.photo_count.toLocaleString()}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/20 bg-sky-500/10 px-2 py-0.5 font-mono font-medium text-sky-300">
                          <Users className="h-3 w-3" />
                          {folder.face_count.toLocaleString()}
                        </span>
                        {folder.storage_type === "external" ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-300">
                            <HardDrive className="h-3 w-3" />
                            External
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700/60 bg-zinc-800/70 px-2 py-0.5 font-medium text-zinc-300">
                            <Laptop className="h-3 w-3" />
                            Internal
                          </span>
                        )}
                        {folder.storage_type === "external" &&
                          (folder.is_connected === false ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 font-medium text-rose-300">
                              <WifiOff className="h-3 w-3" />
                              Offline
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-300">
                              Connected
                            </span>
                          ))}
                      </div>

                      <span className="inline-flex items-center gap-1 text-[10px] text-zinc-500">
                        <Clock className="h-3 w-3" />
                        {formatLastSynced(folder.last_synced_at)}
                      </span>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </section>

      <DeleteFolderModal
        folder={folderToDelete}
        isDeleting={isDeleting}
        onCancel={() => !isDeleting && setFolderToDelete(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
