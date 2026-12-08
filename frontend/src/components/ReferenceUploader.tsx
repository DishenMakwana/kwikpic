"use client";

import { useEffect, useRef, useState, type JSX } from "react";
import Link from "next/link";
import {
  Camera,
  Check,
  ImagePlus,
  Loader2,
  RefreshCw,
  ScanFace,
  Search,
  SlidersHorizontal,
  Sparkles,
  UserPlus,
  X,
} from "lucide-react";
import { CameraCaptureModal } from "@/components/CameraCaptureModal";
import { convertToBrowserImage, createPerson, faceCropUrl } from "@/lib/api";
import { getFaceColor } from "@/lib/face-colors";
import type { ReferenceUploaderProps } from "@/types/components";
import type { Person } from "@/types/face-search";

const THRESHOLD_PRESETS = [
  { label: "Balanced", value: 0.4 },
  { label: "Strict", value: 0.55 },
];

export function ReferenceUploader({
  threshold,
  onThresholdChange,
  selectedFaceIndices,
  onSelectFaceIndices,
  detectedFaces,
  refDimensions,
  isSearching,
  onSearch,
  onClear,
  initialFaceId = null,
}: ReferenceUploaderProps): JSX.Element {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isConverting, setIsConverting] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [personName, setPersonName] = useState("");
  const [isSavingPerson, setIsSavingPerson] = useState(false);
  const [savedPerson, setSavedPerson] = useState<Person | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [activeFaceId, setActiveFaceId] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const loadedFaceIdRef = useRef<number | null>(null);
  const onSearchRef = useRef(onSearch);
  const onSelectFaceIndicesRef = useRef(onSelectFaceIndices);
  const thresholdRef = useRef(threshold);

  useEffect(() => {
    onSearchRef.current = onSearch;
    onSelectFaceIndicesRef.current = onSelectFaceIndices;
    thresholdRef.current = threshold;
  }, [onSearch, onSelectFaceIndices, threshold]);

  useEffect(() => {
    if (!initialFaceId || loadedFaceIdRef.current === initialFaceId) return;
    let cancelled = false;

    async function loadFaceFromLightbox(faceId: number) {
      try {
        const res = await fetch(faceCropUrl(faceId), { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const blob = await res.blob();
        if (cancelled) return;
        loadedFaceIdRef.current = faceId;
        const cropFile = new File([blob], `face_${faceId}.jpg`, {
          type: "image/jpeg",
        });
        setSavedPerson(null);
        setSaveError(null);
        setConvertError(null);
        setActiveFaceId(faceId);
        setFile(cropFile);
        onSelectFaceIndicesRef.current([0]);
        onSearchRef.current(cropFile, [0], thresholdRef.current, faceId);
      } catch {
        // ignore fetch errors
      }
    }

    void loadFaceFromLightbox(initialFaceId);
    return () => {
      cancelled = true;
    };
  }, [initialFaceId]);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function handleFileChange(nextFile: File | null): Promise<void> {
    if (!nextFile) return;
    setSavedPerson(null);
    setSaveError(null);
    setConvertError(null);

    let workingFile = nextFile;
    if (/\.(dng|heic|heif)$/i.test(nextFile.name)) {
      setIsConverting(true);
      try {
        workingFile = await convertToBrowserImage(nextFile);
      } catch (err) {
        setConvertError(
          err instanceof Error ? err.message : "Failed to convert image"
        );
        setIsConverting(false);
        return;
      } finally {
        setIsConverting(false);
      }
    }

    setActiveFaceId(null);
    setFile(workingFile);
    onSelectFaceIndices([0]);
    onSearch(workingFile, [0], threshold);
  }

  function handleRemovePhoto(): void {
    loadedFaceIdRef.current = null;
    setActiveFaceId(null);
    setFile(null);
    setConvertError(null);
    setPersonName("");
    setSavedPerson(null);
    setSaveError(null);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
    onClear?.();
  }

  async function handleSavePerson(): Promise<void> {
    const clean = personName.trim();
    if (!file || !clean || isSavingPerson) return;
    setIsSavingPerson(true);
    setSaveError(null);
    try {
      const targetIndex = selectedFaceIndices[0] ?? 0;
      const created = await createPerson(
        file,
        clean,
        targetIndex,
        threshold,
        activeFaceId
      );
      setSavedPerson(created);
      setPersonName("");
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Failed to save person"
      );
    } finally {
      setIsSavingPerson(false);
    }
  }

  function handleFaceClick(index: number) {
    const next = [index];
    onSelectFaceIndices(next);
    if (file) {
      onSearch(file, next, threshold, activeFaceId);
    }
  }

  function handleSelectAllFaces() {
    const allIndices = detectedFaces.map((f) => f.index);
    onSelectFaceIndices(allIndices);
    if (file) {
      onSearch(file, allIndices, threshold, activeFaceId);
    }
  }

  function handlePresetClick(val: number) {
    onThresholdChange(val);
    if (file) {
      onSearch(file, selectedFaceIndices, val, activeFaceId);
    }
  }

  const sliderPercent = Math.min(
    100,
    Math.max(0, ((threshold - 0.2) / (0.8 - 0.2)) * 100)
  );

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-5 shadow-xl shadow-black/25 backdrop-blur-sm">
      <div className="grid gap-5 md:grid-cols-[204px_1fr] md:items-stretch">
        {/* Left: Portrait Dropzone / Preview */}
        <div
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const dropped = e.dataTransfer.files?.[0] ?? null;
            handleFileChange(dropped);
          }}
          className={`group relative flex h-[204px] w-full cursor-pointer items-center justify-center overflow-hidden rounded-xl transition-all md:h-full md:min-h-[204px] ${
            previewUrl
              ? "border border-white/[0.12] bg-zinc-950 shadow-inner"
              : isDragging
                ? "border border-dashed border-emerald-400 bg-emerald-950/20"
                : "border border-dashed border-zinc-700/80 bg-zinc-950/80 hover:border-emerald-500/50 hover:bg-zinc-950"
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/*,.heic,.heif,.dng"
            className="hidden"
            onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
          />

          {isConverting ? (
            <div className="flex flex-col items-center gap-2 px-4 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
              <p className="text-xs font-medium text-zinc-300">
                Converting to JPEG...
              </p>
            </div>
          ) : previewUrl ? (
            <div className="relative flex h-full w-full items-center justify-center p-1.5">
              <div
                className="relative max-h-full max-w-full"
                style={
                  refDimensions
                    ? refDimensions.width >= refDimensions.height
                      ? {
                          width: "100%",
                          aspectRatio: `${refDimensions.width} / ${refDimensions.height}`,
                        }
                      : {
                          height: "100%",
                          aspectRatio: `${refDimensions.width} / ${refDimensions.height}`,
                        }
                    : { width: "100%", height: "100%" }
                }
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt="Reference preview"
                  className="h-full w-full rounded-lg object-contain"
                />
                {refDimensions &&
                  detectedFaces.map((face) => {
                    const [x1, y1, x2, y2] = face.bbox;
                    const left = (x1 / refDimensions.width) * 100;
                    const top = (y1 / refDimensions.height) * 100;
                    const width = ((x2 - x1) / refDimensions.width) * 100;
                    const height = ((y2 - y1) / refDimensions.height) * 100;
                    const active = selectedFaceIndices.includes(face.index);
                    const color = getFaceColor(
                      face.index,
                      detectedFaces.length > 1
                    );
                    return (
                      <button
                        key={face.index}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleFaceClick(face.index);
                        }}
                        title={`Face #${face.index + 1} (${Math.round(face.det_score * 100)}%)`}
                        className="absolute rounded-md border-2 transition"
                        style={{
                          left: `${left}%`,
                          top: `${top}%`,
                          width: `${width}%`,
                          height: `${height}%`,
                          borderColor: active
                            ? color.hex
                            : "rgba(255,255,255,0.45)",
                          backgroundColor: active
                            ? `${color.hex}22`
                            : "transparent",
                          boxShadow: active
                            ? "0 0 0 1px rgba(0,0,0,0.45)"
                            : "none",
                        }}
                      />
                    );
                  })}
              </div>

              {detectedFaces.length > 0 && (
                <span className="pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-zinc-950/85 px-2 py-0.5 text-[10px] font-medium text-emerald-300 backdrop-blur-md">
                  <ScanFace className="h-3 w-3" />
                  {detectedFaces.length}{" "}
                  {detectedFaces.length === 1 ? "face" : "faces"}
                </span>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemovePhoto();
                }}
                title="Remove uploaded photo"
                aria-label="Remove uploaded photo"
                className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.12] bg-zinc-950/85 text-zinc-300 backdrop-blur-md transition hover:border-red-500/50 hover:bg-red-950/80 hover:text-red-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 px-4 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/[0.08] bg-zinc-900/90 shadow-inner transition group-hover:border-emerald-500/40 group-hover:bg-emerald-500/10">
                <ImagePlus className="h-4 w-4 text-zinc-400 transition group-hover:text-emerald-400" />
              </div>
              <div>
                <p className="text-xs font-semibold text-zinc-200">
                  Drop reference photo
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  Click to browse · JPG, PNG, HEIC, DNG
                </p>
                {convertError && (
                  <p className="mt-1 text-[11px] text-red-400">
                    {convertError}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCameraOpen(true);
                }}
                className="mt-0.5 inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-zinc-900/90 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:border-emerald-500/40 hover:bg-zinc-800"
              >
                <Camera className="h-3 w-3 text-emerald-400" />
                Use Camera
              </button>
            </div>
          )}
        </div>

        {/* Right: Header, Threshold Controls & Actions */}
        <div className="flex min-w-0 flex-col justify-between gap-3.5">
          {/* Header Row */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-zinc-100">
                  Reference Face
                </h2>
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    file && !isSearching
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                      : "border-white/[0.08] bg-zinc-950/80 text-zinc-400"
                  }`}
                >
                  {isSearching ? "Searching" : file ? "Loaded" : "Ready"}
                </span>
              </div>
              {detectedFaces.length > 1 ? (
                <div className="mt-1 flex min-h-[24px] flex-wrap items-center gap-1.5">
                  <span className="mr-0.5 text-[11px] font-medium text-zinc-400">
                    Target face:
                  </span>
                  {detectedFaces.map((face) => {
                    const isSingleActive =
                      selectedFaceIndices.length === 1 &&
                      selectedFaceIndices[0] === face.index;
                    const isIncluded = selectedFaceIndices.includes(face.index);
                    const color = getFaceColor(face.index, true);
                    return (
                      <button
                        key={face.index}
                        type="button"
                        onClick={() => handleFaceClick(face.index)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] font-medium transition ${
                          isSingleActive
                            ? "border-white/30 bg-zinc-800 text-zinc-50"
                            : isIncluded
                              ? "border-white/15 bg-zinc-900 text-zinc-200"
                              : "border-transparent bg-zinc-800/70 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: color.hex }}
                        />
                        Face #{face.index + 1}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={handleSelectAllFaces}
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-medium transition ${
                      selectedFaceIndices.length === detectedFaces.length
                        ? "bg-emerald-500 text-zinc-950"
                        : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                    }`}
                  >
                    All Faces
                  </button>
                </div>
              ) : (
                <p className="mt-1 flex min-h-[24px] items-center text-xs text-zinc-400">
                  Upload a portrait or capture from camera, then tune match
                  sensitivity
                </p>
              )}
            </div>

            {/* Segmented Preset Pills */}
            <div className="inline-flex shrink-0 items-center rounded-xl border border-white/[0.08] bg-zinc-950/80 p-0.5">
              {THRESHOLD_PRESETS.map((preset) => {
                const active = Math.abs(threshold - preset.value) < 0.015;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handlePresetClick(preset.value)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? "bg-zinc-800 text-emerald-300 shadow-sm"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {preset.label}
                    <span className="ml-1 font-mono text-[10px] opacity-70">
                      {preset.value.toFixed(2)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Threshold Slider Panel */}
          <div className="rounded-xl border border-white/[0.06] bg-zinc-950/65 px-4 py-3">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-zinc-300">
                <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-400" />
                Similarity Threshold
              </span>
              <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                {threshold.toFixed(2)}
              </span>
            </div>

            <input
              type="range"
              min="0.20"
              max="0.80"
              step="0.02"
              value={threshold}
              onChange={(e) => onThresholdChange(parseFloat(e.target.value))}
              style={{
                background: `linear-gradient(to right, #10b981 0%, #34d399 ${sliderPercent}%, rgba(255,255,255,0.12) ${sliderPercent}%, rgba(255,255,255,0.12) 100%)`,
              }}
              className="threshold-slider w-full"
            />

            <div className="mt-1.5 flex justify-between text-[10px] text-zinc-500">
              <span>0.20 · More results</span>
              <span>0.50 · Balanced</span>
              <span>0.80 · Exact match</span>
            </div>
          </div>

          {/* Primary Actions + Save Person */}
          <div className="flex min-h-[38px] flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!file || isSearching}
                onClick={() =>
                  file &&
                  onSearch(file, selectedFaceIndices, threshold, activeFaceId)
                }
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 shadow-lg shadow-emerald-950/40 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isSearching ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Searching...
                  </>
                ) : (
                  <>
                    {file ? (
                      <Search className="h-3.5 w-3.5" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    Find Matching Photos
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={!file}
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-zinc-950/80 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <RefreshCw className="h-3.5 w-3.5 text-zinc-400" />
                Change
              </button>
              <button
                type="button"
                disabled={!file}
                onClick={() => setCameraOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-zinc-950/80 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Camera className="h-3.5 w-3.5 text-emerald-400" />
                Retake
              </button>
            </div>

            <div
              className={`flex min-w-[260px] flex-1 items-center gap-2 rounded-xl border border-white/[0.08] bg-zinc-950/75 px-2.5 py-1.5 transition sm:max-w-sm ${
                file && detectedFaces.length > 0
                  ? "focus-within:border-emerald-500/40"
                  : "opacity-45"
              }`}
            >
              <UserPlus className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <input
                type="text"
                disabled={!file || detectedFaces.length === 0 || isSavingPerson}
                value={personName}
                onChange={(e) => {
                  setPersonName(e.target.value);
                  if (savedPerson) setSavedPerson(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleSavePerson();
                  }
                }}
                placeholder={
                  detectedFaces.length > 1
                    ? `Name Face #${(selectedFaceIndices[0] ?? 0) + 1} to save...`
                    : "Save to People (e.g. Alice)..."
                }
                className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none disabled:cursor-not-allowed"
              />
              <button
                type="button"
                disabled={
                  !file ||
                  detectedFaces.length === 0 ||
                  !personName.trim() ||
                  isSavingPerson
                }
                onClick={() => void handleSavePerson()}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-100 transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isSavingPerson ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  "Save"
                )}
              </button>
              {savedPerson && (
                <Link
                  href={`/people/${savedPerson.id}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-1 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/25"
                >
                  <Check className="h-3 w-3" />
                  {savedPerson.name}
                </Link>
              )}
              {saveError && (
                <span className="text-[11px] text-red-400">{saveError}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={handleFileChange}
      />
    </section>
  );
}
