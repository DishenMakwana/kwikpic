"use client";

import { useEffect, useState, type JSX } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { subscribeToasts, toast } from "@/lib/toast";
import type { ToastItem } from "@/types/components";

const AUTO_DISMISS_MS = 5000;

export function ToastProvider(): JSX.Element {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const timers = new Map<string, number>();

    const unsubscribe = subscribeToasts((item) => {
      setItems((prev) => [...prev.slice(-4), item]);
      const timer = window.setTimeout(() => {
        setItems((prev) => prev.filter((t) => t.id !== item.id));
        timers.delete(item.id);
      }, AUTO_DISMISS_MS);
      timers.set(item.id, timer);
    });

    const handleRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        reason instanceof Error
          ? reason.message
          : typeof reason === "string"
            ? reason
            : "Unexpected async error";
      toast.error(msg);
    };

    window.addEventListener("unhandledrejection", handleRejection);
    return () => {
      unsubscribe();
      window.removeEventListener("unhandledrejection", handleRejection);
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  if (items.length === 0) return <></>;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-5 right-5 z-[100] flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
    >
      {items.map((item) => {
        const isError = item.variant === "error";
        const isSuccess = item.variant === "success";
        return (
          <div
            key={item.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs shadow-2xl backdrop-blur-xl ${
              isError
                ? "border-rose-500/40 bg-rose-950/90 text-rose-100"
                : isSuccess
                  ? "border-emerald-500/40 bg-emerald-950/90 text-emerald-100"
                  : "border-sky-500/40 bg-zinc-900/95 text-zinc-100"
            }`}
          >
            {isError ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            ) : isSuccess ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
            )}
            <p className="min-w-0 flex-1 leading-relaxed break-words">
              {item.message}
            </p>
            <button
              type="button"
              onClick={() =>
                setItems((prev) => prev.filter((t) => t.id !== item.id))
              }
              aria-label="Dismiss notification"
              className="shrink-0 rounded-md p-0.5 text-white/60 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
