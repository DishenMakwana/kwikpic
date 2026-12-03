"use client";

import { useEffect, type JSX } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Loader2, Sparkles, Trash2, X } from "lucide-react";
import type { ConfirmDeleteModalProps } from "@/types/components";

export function ConfirmDeleteModal({
  open,
  title,
  description,
  warning,
  confirmLabel = "Delete",
  isDeleting,
  onCancel,
  onConfirm,
}: ConfirmDeleteModalProps): JSX.Element {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key === "Escape" && !isDeleting) {
        onCancel();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, isDeleting, onCancel]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => !isDeleting && onCancel()}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="relative w-full max-w-md overflow-hidden rounded-3xl border border-white/[0.1] bg-[#141416] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-rose-500/15 to-transparent" />

            <button
              type="button"
              disabled={isDeleting}
              onClick={onCancel}
              aria-label="Close modal"
              className="absolute right-4 top-4 rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-zinc-100 disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="relative mx-auto mb-5 flex h-16 w-16 items-center justify-center">
              <Sparkles className="absolute -left-2 -top-1 h-3.5 w-3.5 text-rose-400/50" />
              <Sparkles className="absolute -right-2 top-0 h-3 w-3 text-rose-400/40" />
              <Sparkles className="absolute -bottom-1 -left-1 h-2.5 w-2.5 text-rose-400/40" />
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-500/35 bg-rose-500/15 text-rose-500 shadow-[0_0_24px_rgba(244,63,94,0.25)]">
                <Trash2 className="h-6 w-6" />
              </div>
            </div>

            <h3 className="text-center text-xl font-bold text-zinc-50">
              {title}
            </h3>
            <p className="mt-2 text-center text-sm leading-relaxed text-zinc-400">
              {description}
            </p>

            <div className="mt-5 flex items-start gap-3 rounded-2xl border border-rose-500/25 bg-rose-950/30 p-3.5 text-xs leading-relaxed text-rose-200/90">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{warning}</span>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isDeleting}
                onClick={onCancel}
                className="rounded-full border border-rose-500/30 bg-transparent px-4 py-2.5 text-sm font-semibold text-rose-400 transition hover:bg-rose-500/10 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={onConfirm}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-rose-500 to-red-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-rose-950/50 transition hover:from-rose-400 hover:to-red-500 disabled:opacity-50"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  confirmLabel
                )}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
