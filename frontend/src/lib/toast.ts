import type { ToastItem, ToastVariant } from "@/types/components";

type ToastListener = (item: ToastItem) => void;

const listeners = new Set<ToastListener>();
const recentToasts = new Map<string, number>();
const DEDUPE_MS = 1500;

function emitToast(message: string, variant: ToastVariant): void {
  const clean = message.trim() || "Something went wrong";
  const key = `${variant}:${clean}`;
  const now = Date.now();
  const prev = recentToasts.get(key);
  if (prev !== undefined && now - prev < DEDUPE_MS) {
    return;
  }
  recentToasts.set(key, now);
  if (recentToasts.size > 50) {
    for (const [k, ts] of recentToasts.entries()) {
      if (now - ts > DEDUPE_MS * 2) recentToasts.delete(k);
    }
  }
  const item: ToastItem = {
    id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
    message: clean,
    variant,
  };
  for (const listener of listeners) {
    listener(item);
  }
}

export function subscribeToasts(listener: ToastListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const toast = {
  success: (message: string) => emitToast(message, "success"),
  error: (message: string) => emitToast(message, "error"),
  info: (message: string) => emitToast(message, "info"),
};
