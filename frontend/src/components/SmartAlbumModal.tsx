"use client";

import { useEffect, useState, type JSX } from "react";
import { Loader2, Sparkles, Star, X } from "lucide-react";
import {
  createAlbum,
  fetchPeople,
  previewImageUrl,
  previewSmartAlbum,
  updateAlbum,
} from "@/lib/api";
import { fetchLibraryInsights } from "@/lib/insightsService";
import { toast } from "@/lib/toast";
import type { SmartAlbumModalProps } from "@/types/components";
import type {
  Person,
  SmartAlbumPreviewResponse,
  SmartAlbumRules,
} from "@/types/face-search";

const DEFAULT_RULES: SmartAlbumRules = {
  match: "all",
  folder_ids: [],
  person_ids: [],
  camera_models: [],
  favorites_only: false,
  date_from: null,
  date_to: null,
  min_size_mb: null,
  min_megapixels: null,
};

export function SmartAlbumModal({
  open,
  initialAlbum = null,
  folders,
  onClose,
  onSaved,
  initialRules = null,
}: SmartAlbumModalProps): JSX.Element | null {
  const isEdit = Boolean(initialAlbum);
  const [title, setTitle] = useState(initialAlbum?.title ?? "");
  const [description, setDescription] = useState(
    initialAlbum?.description ?? ""
  );
  const [rules, setRules] = useState<SmartAlbumRules>(
    initialRules ?? initialAlbum?.rules ?? DEFAULT_RULES
  );
  const [people, setPeople] = useState<Person[]>([]);
  const [cameras, setCameras] = useState<string[]>([]);
  const [preview, setPreview] = useState<SmartAlbumPreviewResponse | null>(
    null
  );
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(initialAlbum?.title ?? "");
    setDescription(initialAlbum?.description ?? "");
    setRules(initialRules ?? initialAlbum?.rules ?? DEFAULT_RULES);
  }, [initialAlbum, initialRules, open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.all([
      fetchPeople().catch(() => [] as Person[]),
      fetchLibraryInsights().catch(() => null),
    ]).then(([pplRes, insRes]) => {
      if (!active) return;
      setPeople(pplRes);
      if (insRes) {
        setCameras(
          insRes.cameras
            .map((c) => c.name)
            .filter((n) => n && n !== "Unknown / No EXIF")
        );
      }
    });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setPreviewing(true);
    const timer = window.setTimeout(() => {
      previewSmartAlbum(rules)
        .then((res) => {
          if (active) setPreview(res);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setPreviewing(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, rules]);

  if (!open) return null;

  const toggleNumber = (
    key: "folder_ids" | "person_ids",
    val: number
  ): void => {
    setRules((prev) => {
      const curr = prev[key] ?? [];
      const next = curr.includes(val)
        ? curr.filter((x) => x !== val)
        : [...curr, val];
      return { ...prev, [key]: next };
    });
  };

  const toggleString = (
    key: "camera_models",
    val: string
  ): void => {
    setRules((prev) => {
      const curr = prev[key] ?? [];
      const next = curr.includes(val)
        ? curr.filter((x) => x !== val)
        : [...curr, val];
      return { ...prev, [key]: next };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Please enter a title for the Smart Album.");
      return;
    }
    setSaving(true);
    try {
      if (isEdit && initialAlbum) {
        const res = await updateAlbum(initialAlbum.id, {
          title: title.trim(),
          description: description.trim(),
          rules,
        });
        toast.success(`Updated smart album "${res.album.title}"`);
        onSaved(res.album, true);
      } else {
        const res = await createAlbum(title.trim(), description.trim(), [], {
          isSmart: true,
          rules,
        });
        toast.success(`Created smart album "${res.album.title}"`);
        onSaved(res.album, false);
      }
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save smart album"
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#141416] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                {isEdit ? "Edit Smart Album Rules" : "New Smart Album"}
              </h2>
              <p className="text-[11px] text-zinc-400">
                Auto-updates as new matching photos are synced
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 space-y-4 overflow-y-auto p-5 text-xs"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Album Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Haldi Golden Portraits"
                required
                className="w-full rounded-xl border border-white/[0.08] bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/50 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Rule Matching
              </label>
              <div className="flex rounded-xl border border-white/[0.08] bg-zinc-950 p-0.5">
                {(["all", "any"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setRules((prev) => ({ ...prev, match: m }))}
                    className={`flex-1 rounded-lg py-1.5 font-medium transition ${
                      rules.match === m
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {m === "all" ? "Match All (AND)" : "Match Any (OR)"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Folders */}
          {folders.length > 0 && (
            <div>
              <label className="mb-1.5 block text-[11px] font-medium text-zinc-400">
                Folders
              </label>
              <div className="flex flex-wrap gap-1.5">
                {folders.map((f) => {
                  const active = (rules.folder_ids ?? []).includes(f.id);
                  const label =
                    f.display_name ||
                    f.folder_path.split(/[/\\]/).pop() ||
                    f.folder_path;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => toggleNumber("folder_ids", f.id)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] transition ${
                        active
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                          : "border-white/[0.08] bg-zinc-950 text-zinc-300 hover:border-white/20"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* People */}
          {people.length > 0 && (
            <div>
              <label className="mb-1.5 block text-[11px] font-medium text-zinc-400">
                People
              </label>
              <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                {people.map((p) => {
                  const active = (rules.person_ids ?? []).includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleNumber("person_ids", p.id)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] transition ${
                        active
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                          : "border-white/[0.08] bg-zinc-950 text-zinc-300 hover:border-white/20"
                      }`}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Cameras */}
          {cameras.length > 0 && (
            <div>
              <label className="mb-1.5 block text-[11px] font-medium text-zinc-400">
                Camera Models
              </label>
              <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                {cameras.slice(0, 10).map((cam) => {
                  const active = (rules.camera_models ?? []).includes(cam);
                  return (
                    <button
                      key={cam}
                      type="button"
                      onClick={() => toggleString("camera_models", cam)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] transition ${
                        active
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                          : "border-white/[0.08] bg-zinc-950 text-zinc-300 hover:border-white/20"
                      }`}
                    >
                      {cam}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Date Range + Size + Favorites */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">
                From Date
              </label>
              <input
                type="date"
                value={rules.date_from ?? ""}
                onChange={(e) =>
                  setRules((prev) => ({
                    ...prev,
                    date_from: e.target.value || null,
                  }))
                }
                className="w-full rounded-xl border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-emerald-500/50 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">
                To Date
              </label>
              <input
                type="date"
                value={rules.date_to ?? ""}
                onChange={(e) =>
                  setRules((prev) => ({
                    ...prev,
                    date_to: e.target.value || null,
                  }))
                }
                className="w-full rounded-xl border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-emerald-500/50 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">
                Min Size (MB)
              </label>
              <input
                type="number"
                min={0}
                step={0.5}
                value={rules.min_size_mb ?? ""}
                onChange={(e) =>
                  setRules((prev) => ({
                    ...prev,
                    min_size_mb: e.target.value ? Number(e.target.value) : null,
                  }))
                }
                placeholder="e.g. 5"
                className="w-full rounded-xl border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-emerald-500/50 focus:outline-none"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() =>
                  setRules((prev) => ({
                    ...prev,
                    favorites_only: !prev.favorites_only,
                  }))
                }
                className={`flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  rules.favorites_only
                    ? "border-amber-400/50 bg-amber-400/15 text-amber-300"
                    : "border-white/[0.08] bg-zinc-950 text-zinc-300 hover:border-white/20"
                }`}
              >
                <Star className="h-3.5 w-3.5" />
                Favorites Only
              </button>
            </div>
          </div>

          {/* Live Preview Strip */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-zinc-950/80 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs">
              {previewing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              )}
              <span className="font-semibold text-zinc-100">
                {preview ? preview.total.toLocaleString() : "—"}
              </span>
              <span className="text-zinc-400">matching photos</span>
            </div>
            {preview && preview.sample_photo_ids.length > 0 && (
              <div className="flex -space-x-1.5">
                {preview.sample_photo_ids.map((pid) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={pid}
                    src={previewImageUrl(pid)}
                    alt=""
                    className="h-7 w-7 rounded-lg border border-zinc-900 object-cover"
                  />
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/[0.08] px-4 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {isEdit ? "Save Rules" : "Create Smart Album"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
