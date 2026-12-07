"use client";

import type { JSX } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCheck, Download, Loader2, Star, Trash2, X } from "lucide-react";
import type { SelectionDockProps } from "@/types/components";

export function SelectionDock({
  selectedCount,
  allSelected = false,
  isFavoritesMode = false,
  downloadingZip,
  onToggleSelectAll,
  onBulkFavorite,
  onBulkDownloadZip,
  onRequestDelete,
  onClearSelection,
}: SelectionDockProps): JSX.Element {
  return (
    <AnimatePresence>
      {selectedCount > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.96 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-auto"
          >
            <div className="flex flex-wrap items-center justify-center gap-2 rounded-full border border-white/[0.12] bg-[#141417]/85 px-3 py-2 shadow-[0_20px_50px_rgba(0,0,0,0.75)] ring-1 ring-white/[0.06] backdrop-blur-2xl">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/25 bg-sky-500/15 px-3 py-1 text-xs font-semibold text-sky-300">
                <span className="font-mono">{selectedCount}</span>
                <span>selected</span>
              </div>

              {onToggleSelectAll && (
                <button
                  type="button"
                  onClick={onToggleSelectAll}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    allSelected
                      ? "bg-sky-500/15 text-sky-300 hover:bg-sky-500/25"
                      : "text-zinc-200 hover:bg-white/[0.08]"
                  }`}
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>{allSelected ? "Deselect All" : "Select All"}</span>
                </button>
              )}

              <span className="mx-0.5 h-5 w-px bg-white/[0.1]" />

              <button
                type="button"
                onClick={() => onBulkFavorite(!isFavoritesMode)}
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.08]"
              >
                <Star
                  className={`h-3.5 w-3.5 ${
                    isFavoritesMode
                      ? "text-zinc-400"
                      : "fill-amber-300 text-amber-300"
                  }`}
                />
                <span>{isFavoritesMode ? "Unfavorite" : "Favorite"}</span>
              </button>

              <button
                type="button"
                disabled={downloadingZip}
                onClick={onBulkDownloadZip}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 shadow-lg shadow-emerald-500/25 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {downloadingZip ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>
                  {downloadingZip ? "Preparing ZIP..." : "Download ZIP"}
                </span>
              </button>

              <button
                type="button"
                onClick={onRequestDelete}
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/15 hover:text-rose-200"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>

              <span className="mx-0.5 h-5 w-px bg-white/[0.1]" />

              <button
                type="button"
                onClick={onClearSelection}
                title="Clear selection"
                aria-label="Clear selection"
                className="rounded-full p-1.5 text-zinc-400 transition hover:bg-white/[0.1] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
