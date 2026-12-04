"use client";

import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Camera, FlipHorizontal2, Loader2, RefreshCw, X } from "lucide-react";
import type { CameraCaptureModalProps } from "@/types/components";

export function CameraCaptureModal({
  open,
  onClose,
  onCapture,
}: CameraCaptureModalProps): JSX.Element {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [mirrored, setMirrored] = useState(true);
  const [isStarting, setIsStarting] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsReady(false);
  }, []);

  const startCamera = useCallback(
    async (deviceId?: string | null) => {
      stopStream();
      setError(null);
      setIsStarting(true);

      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setIsStarting(false);
        setError(
          "Camera access is not supported in this browser context. Use localhost or HTTPS."
        );
        return;
      }

      try {
        const videoConstraints: MediaTrackConstraints = deviceId
          ? {
              deviceId: { exact: deviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : {
              facingMode: "user",
              width: { ideal: 1280 },
              height: { ideal: 720 },
            };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });

        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        const allDevices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = allDevices.filter((d) => d.kind === "videoinput");
        setDevices(videoInputs);

        const activeTrack = stream.getVideoTracks()[0];
        const activeId = activeTrack?.getSettings().deviceId ?? null;
        if (activeId) {
          setSelectedDeviceId(activeId);
        }
        setIsReady(true);
      } catch (err) {
        const message =
          err instanceof DOMException && err.name === "NotAllowedError"
            ? "Camera permission was denied. Please allow camera access in your browser."
            : err instanceof DOMException && err.name === "NotFoundError"
              ? "No camera device found on this computer."
              : err instanceof Error
                ? err.message
                : "Could not start camera.";
        setError(message);
      } finally {
        setIsStarting(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      return;
    }
    void startCamera(selectedDeviceId);
    return () => {
      stopStream();
    };
    // Only re-run when `open` changes; device switching calls startCamera directly.
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  function handleSwitchCamera() {
    if (devices.length < 2) return;
    const currentIdx = devices.findIndex(
      (d) => d.deviceId === selectedDeviceId
    );
    const nextDevice = devices[(currentIdx + 1) % devices.length];
    if (nextDevice) {
      setSelectedDeviceId(nextDevice.deviceId);
      void startCamera(nextDevice.deviceId);
    }
  }

  function handleCapture() {
    const video = videoRef.current;
    if (!video || !isReady) return;

    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (mirrored) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, width, height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `camera-${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        stopStream();
        onCapture(file);
        onClose();
      },
      "image/jpeg",
      0.92
    );
  }

  if (!mounted) {
    return <></>;
  }

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="relative max-h-[calc(100vh-2rem)] w-full max-w-lg overflow-y-auto rounded-3xl border border-white/[0.1] bg-[#141416] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                  <Camera className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Capture Reference Face
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Center your face in the frame and capture
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close camera"
                className="rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-zinc-950">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`h-full w-full object-cover ${
                  mirrored ? "-scale-x-100" : ""
                }`}
              />

              {/* Subtle portrait framing guide */}
              {isReady && !error && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="h-48 w-36 rounded-full border border-dashed border-white/25 shadow-[0_0_0_9999px_rgba(0,0,0,0.22)] sm:h-56 sm:w-44" />
                </div>
              )}

              {isStarting && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/80 text-xs text-zinc-300">
                  <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                  <span>Starting camera...</span>
                </div>
              )}

              {error && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950/90 p-6 text-center">
                  <p className="text-xs leading-relaxed text-red-300">
                    {error}
                  </p>
                  <button
                    type="button"
                    onClick={() => void startCamera(selectedDeviceId)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry
                  </button>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMirrored((v) => !v)}
                  title="Toggle mirror preview"
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    mirrored
                      ? "border-sky-500/40 bg-sky-500/10 text-sky-300"
                      : "border-white/[0.08] bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" />
                  Mirror
                </button>

                {devices.length > 1 && (
                  <button
                    type="button"
                    onClick={handleSwitchCamera}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Switch Camera
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-white/[0.08] bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!isReady || Boolean(error)}
                  onClick={handleCapture}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 shadow-lg shadow-emerald-950/40 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Capture Photo
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
