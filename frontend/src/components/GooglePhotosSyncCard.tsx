"use client";

import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import {
  Archive,
  CheckCircle2,
  CloudDownload,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { ConfirmDeleteModal } from "@/components/ConfirmDeleteModal";
import {
  completeGoogleAuth,
  createGooglePickerSession,
  disconnectGoogleAccount,
  fetchGoogleAccounts,
  fetchGooglePickerStatus,
  fetchStats,
  fetchTakeoutStatus,
  startGoogleAuth,
  startTakeoutImport,
  syncGooglePickerSession,
} from "@/lib/api";
import type { GooglePhotosSyncCardProps } from "@/types/components";
import type {
  GoogleAccountItem,
  PickerSyncStatus,
  ScanProgress,
  TakeoutImportStatus,
} from "@/types/face-search";

export function GooglePhotosSyncCard({
  initialAccounts = null,
  onImportComplete,
}: GooglePhotosSyncCardProps): JSX.Element {
  const [tab, setTab] = useState<"takeout" | "picker">("picker");

  // Takeout state
  const [sourcePath, setSourcePath] = useState("");
  const [accountLabel, setAccountLabel] = useState("personal_google");
  const [destDir, setDestDir] = useState(
    initialAccounts?.default_dest_dir ?? ""
  );
  const [takeoutStatus, setTakeoutStatus] =
    useState<TakeoutImportStatus | null>(null);
  const [takeoutError, setTakeoutError] = useState<string | null>(null);

  // Picker state
  const [configured, setConfigured] = useState(
    initialAccounts?.configured ?? false
  );
  const [accounts, setAccounts] = useState<GoogleAccountItem[]>(
    initialAccounts?.accounts ?? []
  );
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [pickerMessage, setPickerMessage] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<{
    email: string;
    sessionId: string;
    pickerUri: string;
  } | null>(null);
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [pickerSyncStatus, setPickerSyncStatus] =
    useState<PickerSyncStatus | null>(null);
  const [indexProgress, setIndexProgress] = useState<ScanProgress | null>(null);
  const [accountToDisconnect, setAccountToDisconnect] = useState<string | null>(
    null
  );
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const handledOAuthRef = useRef<string | null>(null);

  const loadAccounts = useCallback(async () => {
    try {
      const data = await fetchGoogleAccounts();
      setConfigured(data.configured);
      setAccounts(data.accounts);
      setDestDir((prev) => prev || data.default_dest_dir);
    } catch {
      // ignore initial load error
    }
  }, []);

  useEffect(() => {
    void loadAccounts();
    void fetchTakeoutStatus()
      .then(setTakeoutStatus)
      .catch(() => {});
    void fetchGooglePickerStatus()
      .then(setPickerSyncStatus)
      .catch(() => {});
    void fetchStats()
      .then((st) => {
        if (st.scan?.source === "google_photos") {
          setIndexProgress(st.scan);
        }
      })
      .catch(() => {});
  }, [loadAccounts]);

  // Handle OAuth callback params (?code=...&state=...) if redirected back to /google-photos
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || !state || handledOAuthRef.current === state) return;
    handledOAuthRef.current = state;

    const redirectUri = `${window.location.origin}/google-photos`;
    void completeGoogleAuth(code, state, redirectUri)
      .then((res) => {
        setTab("picker");
        setPickerMessage(`Connected ${res.email}`);
        void loadAccounts();
      })
      .catch((err) => {
        setTab("picker");
        setPickerError(
          err instanceof Error ? err.message : "Google OAuth failed"
        );
      })
      .finally(() => {
        url.searchParams.delete("code");
        url.searchParams.delete("state");
        url.searchParams.delete("scope");
        window.history.replaceState({}, "", url.pathname + url.search);
      });
  }, [loadAccounts]);

  // Poll Takeout import progress while running
  useEffect(() => {
    if (takeoutStatus?.status !== "running") return;
    const timer = setInterval(() => {
      void fetchTakeoutStatus()
        .then((st) => {
          setTakeoutStatus(st);
          if (st.status === "completed") {
            onImportComplete?.();
          }
        })
        .catch(() => {});
    }, 1500);
    return () => clearInterval(timer);
  }, [takeoutStatus?.status, onImportComplete]);

  // Subscribe to SSE /api/index/events for Google Photos face indexing progress
  useEffect(() => {
    const es = new EventSource("/api/index/events");
    es.onmessage = (event) => {
      try {
        const data: ScanProgress = JSON.parse(event.data);
        if (data.source !== "google_photos") return;
        setIndexProgress(data);
        if (data.status === "completed" || data.status === "cancelled") {
          void loadAccounts();
          onImportComplete?.();
        }
      } catch {
        // ignore keepalive parse errors
      }
    };
    return () => es.close();
  }, [loadAccounts, onImportComplete]);

  // Poll /api/stats while Google Photos indexing is running in case SSE is buffered
  useEffect(() => {
    if (indexProgress?.status !== "running") return;
    const timer = setInterval(async () => {
      try {
        const fresh = await fetchStats();
        if (fresh.scan.source === "google_photos") {
          setIndexProgress(fresh.scan);
          if (
            fresh.scan.status === "completed" ||
            fresh.scan.status === "cancelled" ||
            fresh.scan.status === "error"
          ) {
            void loadAccounts();
            onImportComplete?.();
          }
        }
      } catch {
        // ignore transient network errors
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [indexProgress?.status, loadAccounts, onImportComplete]);

  // Poll Picker sync progress while running
  useEffect(() => {
    if (pickerSyncStatus?.status !== "running") return;
    const timer = setInterval(() => {
      void fetchGooglePickerStatus()
        .then((st) => {
          setPickerSyncStatus(st);
          if (st.status === "completed") {
            setPickerMessage(
              `Downloaded ${st.downloaded} new photos (${st.skipped} skipped) from ${st.email ?? "Google Photos"}. Indexing faces...`
            );
            setActiveSession(null);
            void loadAccounts();
            onImportComplete?.();
          } else if (st.status === "failed") {
            setPickerError(st.error || "Google Picker sync failed");
          }
        })
        .catch(() => {});
    }, 1000);
    return () => clearInterval(timer);
  }, [pickerSyncStatus?.status, loadAccounts, onImportComplete]);

  async function handleStartTakeout(e: React.FormEvent) {
    e.preventDefault();
    if (!sourcePath.trim()) return;
    setTakeoutError(null);
    try {
      const st = await startTakeoutImport(
        sourcePath.trim(),
        accountLabel.trim() || "google_photos",
        destDir.trim() || undefined
      );
      setTakeoutStatus(st);
    } catch (err) {
      setTakeoutError(
        err instanceof Error ? err.message : "Failed to start Takeout import"
      );
    }
  }

  async function handleConnectAccount() {
    setPickerError(null);
    setPickerMessage(null);
    try {
      const redirectUri = `${window.location.origin}/google-photos`;
      const { auth_url } = await startGoogleAuth(redirectUri);
      window.location.href = auth_url;
    } catch (err) {
      setPickerError(
        err instanceof Error ? err.message : "Failed to start Google sign-in"
      );
    }
  }

  async function handleStartPicker(email: string) {
    setBusyEmail(email);
    setPickerError(null);
    setPickerMessage(null);
    try {
      const session = await createGooglePickerSession(email);
      setActiveSession({
        email,
        sessionId: session.session_id,
        pickerUri: session.picker_uri,
      });
      window.open(session.picker_uri, "_blank", "noopener,noreferrer");
    } catch (err) {
      setPickerError(
        err instanceof Error ? err.message : "Failed to open Google Picker"
      );
    } finally {
      setBusyEmail(null);
    }
  }

  async function handleSyncSession() {
    if (!activeSession) return;
    setBusyEmail(activeSession.email);
    setPickerError(null);
    try {
      const res = await syncGooglePickerSession(
        activeSession.email,
        activeSession.sessionId,
        destDir.trim() || undefined
      );
      if (res.status === "waiting_for_selection") {
        setPickerMessage(
          "Finish selecting photos in the Google Photos tab first, then click Sync Selection again."
        );
      } else if (res.status === "running") {
        setPickerSyncStatus(res);
        setPickerMessage(
          `Syncing selected photos from ${activeSession.email} in background...`
        );
      } else {
        setPickerSyncStatus(res);
        setPickerMessage(
          `Downloaded ${res.downloaded} new photos (${res.skipped} skipped) from ${activeSession.email}. Indexing started.`
        );
        setActiveSession(null);
        await loadAccounts();
        onImportComplete?.();
      }
    } catch (err) {
      setPickerError(
        err instanceof Error ? err.message : "Failed to sync Picker photos"
      );
    } finally {
      setBusyEmail(null);
    }
  }

  async function confirmDisconnectAccount() {
    if (!accountToDisconnect || isDisconnecting) return;
    setIsDisconnecting(true);
    setPickerError(null);
    try {
      await disconnectGoogleAccount(accountToDisconnect);
      if (activeSession?.email === accountToDisconnect) {
        setActiveSession(null);
      }
      setAccountToDisconnect(null);
      await loadAccounts();
    } catch (err) {
      setPickerError(
        err instanceof Error ? err.message : "Failed to disconnect account"
      );
    } finally {
      setIsDisconnecting(false);
    }
  }

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-5 shadow-xl shadow-black/20">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-500/25 bg-sky-500/10 text-sky-400">
            <CloudDownload className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Google Photos Multi-Account Sync
            </h2>
            <p className="text-xs text-zinc-400">
              Import full archives via Google Takeout (preserves EXIF &amp; GPS)
              or pick photos from connected Google accounts.
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-xl border border-white/[0.08] bg-zinc-950 p-1 text-xs">
          <button
            type="button"
            onClick={() => setTab("picker")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              tab === "picker"
                ? "bg-sky-500/15 text-sky-300"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <CloudDownload className="h-3.5 w-3.5" />
            Google Picker ({accounts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("takeout")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              tab === "takeout"
                ? "bg-emerald-500/15 text-emerald-300"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Archive className="h-3.5 w-3.5" />
            Google Takeout Import
          </button>
        </div>
      </div>

      {tab === "takeout" ? (
        <form onSubmit={handleStartTakeout} className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Takeout Folder or .zip Path
              </label>
              <input
                type="text"
                value={sourcePath}
                onChange={(e) => setSourcePath(e.target.value)}
                placeholder="/Users/dishen/Downloads/Takeout"
                className="w-full rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/50 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Account Label
              </label>
              <input
                type="text"
                value={accountLabel}
                onChange={(e) => setAccountLabel(e.target.value)}
                placeholder="personal_gmail"
                className="w-full rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/50 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Destination Library Folder
              </label>
              <input
                type="text"
                value={destDir}
                onChange={(e) => setDestDir(e.target.value)}
                placeholder="/Users/dishen/Documents/personal/Photos"
                className="w-full rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/50 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-zinc-500">
              Deduplicates album copies via SHA-256, merges Takeout{" "}
              <code className="text-zinc-300">.json</code> dates &amp; GPS into
              EXIF, and auto-indexes faces.
            </p>
            <button
              type="submit"
              disabled={
                !sourcePath.trim() || takeoutStatus?.status === "running"
              }
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {takeoutStatus?.status === "running" ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Importing...
                </>
              ) : (
                <>
                  <Archive className="h-3.5 w-3.5" />
                  Import &amp; Index Takeout
                </>
              )}
            </button>
          </div>

          {takeoutError && (
            <div className="rounded-xl border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">
              {takeoutError}
            </div>
          )}

          {takeoutStatus && takeoutStatus.status !== "idle" && (
            <div className="rounded-xl border border-white/[0.08] bg-zinc-950/70 px-3.5 py-2.5 text-xs text-zinc-300">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium capitalize">
                  Status: {takeoutStatus.status} ({takeoutStatus.account_label})
                </span>
                <span className="font-mono text-[11px] text-zinc-400">
                  {takeoutStatus.imported_files} imported ·{" "}
                  {takeoutStatus.skipped_duplicates} dupes skipped ·{" "}
                  {takeoutStatus.metadata_merged} EXIF merged
                </span>
              </div>
              {takeoutStatus.error && (
                <p className="mt-1 text-red-300">{takeoutStatus.error}</p>
              )}
            </div>
          )}
        </form>
      ) : (
        <div className="space-y-4">
          {!configured && (
            <div className="rounded-xl border border-amber-800/50 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200">
              Set <code className="font-mono">KWIKPIC_GOOGLE_CLIENT_ID</code>{" "}
              and{" "}
              <code className="font-mono">KWIKPIC_GOOGLE_CLIENT_SECRET</code> in{" "}
              <code className="font-mono">backend/.env</code> (with redirect URI{" "}
              <code className="font-mono">
                http://localhost:3002/google-photos
              </code>
              ) to connect Google accounts directly via Picker API.
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-zinc-400">
              Connect multiple Google accounts and pick albums/photos to sync
              incrementally.
            </span>
            <button
              type="button"
              disabled={!configured}
              onClick={() => void handleConnectAccount()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/30 bg-sky-500/15 px-3.5 py-2 text-xs font-medium text-sky-300 transition hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              Connect Google Account
            </button>
          </div>

          {accounts.length > 0 && (
            <div className="space-y-2">
              {accounts.map((acc) => (
                <div
                  key={acc.email}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-zinc-950/70 px-3.5 py-2.5"
                >
                  <div>
                    <p className="text-xs font-medium text-zinc-100">
                      {acc.email}
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      {acc.synced_count} photos synced via Picker
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyEmail === acc.email}
                      onClick={() => void handleStartPicker(acc.email)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {busyEmail === acc.email ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ExternalLink className="h-3.5 w-3.5" />
                      )}
                      Pick Photos
                    </button>
                    <button
                      type="button"
                      onClick={() => setAccountToDisconnect(acc.email)}
                      title="Disconnect account"
                      className="rounded-lg border border-white/[0.08] p-1.5 text-zinc-400 transition hover:border-red-500/40 hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeSession && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-950/25 px-3.5 py-2.5 text-xs">
              <span className="text-emerald-200">
                Picker session open for <strong>{activeSession.email}</strong>.
                After selecting photos, click Sync Selection.
              </span>
              <button
                type="button"
                disabled={busyEmail === activeSession.email}
                onClick={() => void handleSyncSession()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync Selection
              </button>
            </div>
          )}

          {pickerSyncStatus && pickerSyncStatus.status === "running" && (
            <div className="mt-3.5 space-y-2 rounded-xl border border-white/[0.06] bg-zinc-950/70 p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-400" />
                  <span className="truncate">
                    {pickerSyncStatus.current_file
                      ? `Downloading: ${pickerSyncStatus.current_file}`
                      : `Downloading photos from ${pickerSyncStatus.email ?? "Google Photos"}...`}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-zinc-300">
                  {pickerSyncStatus.downloaded}/
                  {pickerSyncStatus.total_items ?? "?"} (
                  {pickerSyncStatus.total_items
                    ? Math.min(
                        100,
                        Math.round(
                          (pickerSyncStatus.downloaded /
                            pickerSyncStatus.total_items) *
                            100
                        )
                      )
                    : 0}
                  %)
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-sky-400 transition-all duration-300"
                  style={{
                    width: `${
                      pickerSyncStatus.total_items
                        ? Math.min(
                            100,
                            Math.round(
                              (pickerSyncStatus.downloaded /
                                pickerSyncStatus.total_items) *
                                100
                            )
                          )
                        : 15
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {indexProgress && indexProgress.status !== "idle" && (
            <div className="mt-3.5 space-y-2 rounded-xl border border-white/[0.06] bg-zinc-950/70 p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  {indexProgress.status === "completed" && (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  )}
                  <span
                    className={`truncate ${
                      indexProgress.status === "completed"
                        ? "font-medium text-emerald-300"
                        : ""
                    }`}
                  >
                    {indexProgress.current_file
                      ? `Processing: ${indexProgress.current_file}`
                      : indexProgress.status === "completed"
                        ? `Process completed — ${indexProgress.message || "Google Photos sync finished."}`
                        : indexProgress.message || "Indexing Google Photos..."}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-zinc-300">
                  {indexProgress.processed}/{indexProgress.total} (
                  {indexProgress.total > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (indexProgress.processed / indexProgress.total) * 100
                        )
                      )
                    : indexProgress.status === "completed"
                      ? 100
                      : 0}
                  %)
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className={`h-full transition-all duration-300 ${
                    indexProgress.status === "error"
                      ? "bg-red-500"
                      : indexProgress.status === "completed"
                        ? "bg-emerald-500"
                        : "bg-emerald-400"
                  }`}
                  style={{
                    width: `${
                      indexProgress.total > 0
                        ? Math.min(
                            100,
                            Math.round(
                              (indexProgress.processed / indexProgress.total) *
                                100
                            )
                          )
                        : indexProgress.status === "completed"
                          ? 100
                          : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {pickerMessage && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-800/50 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{pickerMessage}</span>
            </div>
          )}

          {pickerError && (
            <div className="rounded-xl border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">
              {pickerError}
            </div>
          )}
        </div>
      )}

      <ConfirmDeleteModal
        open={accountToDisconnect !== null}
        title="Are you sure you want to delete?"
        description={`You are about to disconnect ${accountToDisconnect ?? ""} from Google Photos sync.`}
        warning="This removes the saved Google OAuth token for this account. Already-downloaded and indexed photos in your local library will remain untouched."
        confirmLabel="Delete"
        isDeleting={isDisconnecting}
        onCancel={() => !isDisconnecting && setAccountToDisconnect(null)}
        onConfirm={() => void confirmDisconnectAccount()}
      />
    </section>
  );
}
