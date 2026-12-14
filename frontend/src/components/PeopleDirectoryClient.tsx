"use client";

import { useCallback, useEffect, useState, type JSX } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Loader2,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { ConfirmDeleteModal } from "@/components/ConfirmDeleteModal";
import { PageTransition } from "@/components/PageTransition";
import { Sidebar } from "@/components/Sidebar";
import {
  createGroupPerson,
  createPerson,
  deletePerson,
  dismissFaceCluster,
  faceCropUrl,
  fetchFaceClusters,
  fetchPeople,
  fetchStats,
  getCachedPeople,
  getCachedStats,
  personAvatarUrl,
  renamePerson,
  togglePersonPin,
} from "@/lib/api";
import type { PeopleDirectoryClientProps } from "@/types/components";
import type {
  FaceClusterItem,
  LibraryStats,
  Person,
} from "@/types/face-search";

export function PeopleDirectoryClient({
  initialStats = null,
  initialPeople = null,
}: PeopleDirectoryClientProps): JSX.Element {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<LibraryStats | null>(initialStats);
  const [people, setPeople] = useState<Person[]>(initialPeople ?? []);
  const [loading, setLoading] = useState(initialPeople === null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draftName, setDraftName] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [personToDelete, setPersonToDelete] = useState<Person | null>(null);
  const [isDeletingPerson, setIsDeletingPerson] = useState(false);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);

  const [clusters, setClusters] = useState<FaceClusterItem[]>([]);
  const [totalClusters, setTotalClusters] = useState(0);
  const [clustersLoading, setClustersLoading] = useState(true);
  const [minClusterPhotos, setMinClusterPhotos] = useState(5);
  const [clusterNames, setClusterNames] = useState<Record<string, string>>({});
  const [savingClusterId, setSavingClusterId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const cachedStats = getCachedStats();
    const cachedPeople = getCachedPeople();
    if (cachedStats) setStats(cachedStats);
    if (cachedPeople) {
      setPeople(cachedPeople);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const [statsData, peopleData] = await Promise.all([
        fetchStats().catch(() => null),
        fetchPeople(),
      ]);
      if (statsData) setStats(statsData);
      setPeople(peopleData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load people");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadClusters = useCallback(
    async (refresh = false) => {
      setClustersLoading(true);
      try {
        const res = await fetchFaceClusters({
          minPhotos: minClusterPhotos,
          limit: 20,
          offset: 0,
          refresh,
        });
        setClusters(res.clusters);
        setTotalClusters(res.total_clusters);
      } catch {
        // Non-blocking: saved people still render if clustering fails
      } finally {
        setClustersLoading(false);
      }
    },
    [minClusterPhotos]
  );

  useEffect(() => {
    void loadClusters(false);
  }, [loadClusters]);

  async function handleSaveCluster(cluster: FaceClusterItem) {
    const name = (clusterNames[cluster.cluster_id] ?? "").trim();
    if (!name || savingClusterId) return;
    setSavingClusterId(cluster.cluster_id);
    setError(null);
    try {
      const created = await createPerson(
        null,
        name,
        0,
        0.55,
        cluster.rep_face_id
      );
      setPeople((prev) => [created, ...prev]);
      setClusters((prev) =>
        prev.filter((c) => c.cluster_id !== cluster.cluster_id)
      );
      setTotalClusters((t) => Math.max(0, t - 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save person");
    } finally {
      setSavingClusterId(null);
    }
  }

  async function handleDismissCluster(cluster: FaceClusterItem) {
    setClusters((prev) =>
      prev.filter((c) => c.cluster_id !== cluster.cluster_id)
    );
    setTotalClusters((t) => Math.max(0, t - 1));
    try {
      await dismissFaceCluster(cluster.face_ids);
    } catch {
      void loadClusters(true);
    }
  }

  async function handleRename(personId: number) {
    const clean = draftName.trim();
    if (!clean) {
      setEditingId(null);
      return;
    }
    setBusyId(personId);
    try {
      const updated = await renamePerson(personId, clean);
      setPeople((prev) => prev.map((p) => (p.id === personId ? updated : p)));
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rename person");
    } finally {
      setBusyId(null);
    }
  }

  async function handleTogglePin(person: Person) {
    setBusyId(person.id);
    try {
      const updated = await togglePersonPin(person.id, !person.is_pinned);
      setPeople((prev) => {
        const next = prev.map((p) => (p.id === person.id ? updated : p));
        next.sort((a, b) => {
          if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
          if (b.photo_count !== a.photo_count)
            return b.photo_count - a.photo_count;
          return a.name.localeCompare(b.name);
        });
        return next;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update pin status"
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateGroup() {
    const clean = groupName.trim();
    if (!clean || selectedMemberIds.length < 2 || creatingGroup) return;
    setCreatingGroup(true);
    setError(null);
    try {
      const created = await createGroupPerson(clean, selectedMemberIds);
      setPeople((prev) => [created, ...prev]);
      setGroupModalOpen(false);
      setGroupName("");
      setSelectedMemberIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create group");
    } finally {
      setCreatingGroup(false);
    }
  }

  async function handleConfirmDelete() {
    if (!personToDelete) return;
    setIsDeletingPerson(true);
    try {
      await deletePerson(personToDelete.id);
      setPeople((prev) => prev.filter((p) => p.id !== personToDelete.id));
      setPersonToDelete(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete person");
    } finally {
      setIsDeletingPerson(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100 lg:flex-row">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        stats={stats}
      />

      <main className="min-w-0 flex-1 p-5 sm:p-7 lg:p-8">
        <PageTransition className="w-full space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold text-zinc-100">
                People &amp; Faces
              </h1>
              <p className="text-xs text-zinc-400">
                Saved people with precomputed photo timelines sorted newest
                first
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {people.filter((p) => !p.member_ids || p.member_ids.length === 0)
                .length >= 2 && (
                <button
                  type="button"
                  onClick={() => setGroupModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
                >
                  <Users className="h-3.5 w-3.5 text-sky-400" />
                  New Group
                </button>
              )}
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5 text-emerald-400" />
                Add from Face Search
              </Link>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
              {error}
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {Array.from({ length: 15 }).map((_, idx) => (
                <div
                  key={idx}
                  className="relative aspect-square animate-pulse overflow-hidden rounded-xl border border-white/[0.05] bg-zinc-900/90"
                >
                  <div className="absolute inset-x-3 bottom-3 space-y-1.5">
                    <div className="h-3.5 w-24 rounded bg-zinc-800" />
                    <div className="h-2.5 w-16 rounded bg-zinc-800/70" />
                  </div>
                </div>
              ))}
            </div>
          ) : people.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] bg-zinc-900/40 px-6 py-16 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-zinc-900 ring-1 ring-white/[0.08]">
                <Users className="h-5 w-5 text-emerald-400" />
              </div>
              <p className="text-sm font-medium text-zinc-200">
                No people saved yet
              </p>
              <p className="mt-1 max-w-sm text-xs text-zinc-400">
                Upload a reference photo in Face Search and click &ldquo;Save to
                People&rdquo; to precompute their timeline.
              </p>
              <Link
                href="/"
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
              >
                Go to Face Search
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {people.map((person, index) => {
                const isEditing = editingId === person.id;
                const isBusy = busyId === person.id;
                return (
                  <motion.div
                    key={person.id}
                    layout
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    whileHover={{ y: -2 }}
                    transition={{
                      duration: 0.22,
                      delay: Math.min(index * 0.03, 0.25),
                    }}
                    className="group relative aspect-square overflow-hidden rounded-xl border border-white/[0.08] bg-zinc-900 shadow-lg shadow-black/30"
                  >
                    {isEditing ? (
                      <div className="flex h-full w-full flex-col justify-between bg-zinc-900 p-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={personAvatarUrl(person.id, person.updated_at)}
                          alt={person.name}
                          className="mx-auto h-20 w-20 rounded-full object-cover ring-2 ring-emerald-500/40"
                        />
                        <div className="space-y-2">
                          <input
                            type="text"
                            autoFocus
                            value={draftName}
                            onChange={(e) => setDraftName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter")
                                void handleRename(person.id);
                              if (e.key === "Escape") setEditingId(null);
                            }}
                            className="w-full rounded-lg border border-white/[0.15] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-lg bg-zinc-800 p-1.5 text-zinc-300 hover:bg-zinc-700"
                              title="Cancel"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRename(person.id)}
                              className="rounded-lg bg-emerald-500 p-1.5 text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                              title="Save name"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <Link
                          href={`/people/${person.id}`}
                          className="block h-full w-full"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={personAvatarUrl(person.id, person.updated_at)}
                            alt={person.name}
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                          />
                          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent px-3 pb-2.5 pt-8">
                            <p className="truncate text-sm font-medium text-white drop-shadow">
                              {person.name}
                            </p>
                            <p className="text-[11px] text-zinc-300/90">
                              {person.photo_count}{" "}
                              {person.photo_count === 1 ? "photo" : "photos"}
                            </p>
                          </div>
                        </Link>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            void handleTogglePin(person);
                          }}
                          title={
                            person.is_pinned
                              ? "Unpin person"
                              : "Pin person to top"
                          }
                          className={`absolute left-2 top-2 rounded-lg p-1.5 backdrop-blur-sm transition disabled:opacity-50 ${
                            person.is_pinned
                              ? "bg-emerald-500/90 text-zinc-950 opacity-100 shadow-md hover:bg-emerald-400"
                              : "bg-black/65 text-zinc-200 opacity-0 hover:bg-black/85 hover:text-white group-hover:opacity-100"
                          }`}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>

                        <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setEditingId(person.id);
                              setDraftName(person.name);
                            }}
                            className="rounded-lg bg-black/65 p-1.5 text-zinc-200 backdrop-blur-sm transition hover:bg-black/85 hover:text-white"
                            title="Rename person"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setPersonToDelete(person);
                            }}
                            className="rounded-lg bg-black/65 p-1.5 text-zinc-200 backdrop-blur-sm transition hover:bg-red-600/90 hover:text-white disabled:opacity-50"
                            title="Delete person"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </motion.div>
                );
              })}
            </div>
          )}

          {/* Discover / Suggested People Section */}
          <section className="mt-8 rounded-2xl border border-white/[0.08] bg-zinc-900/40 p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3.5">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <Sparkles className="h-4 w-4 text-emerald-400" />
                  Suggested People
                  {!clustersLoading && (
                    <span className="rounded-full border border-emerald-800/70 bg-emerald-950/60 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                      {totalClusters} discovered
                    </span>
                  )}
                </h2>
                <p className="text-xs text-zinc-400">
                  Auto-grouped unnamed faces from your library — name &amp; save in 1 click
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex items-center rounded-xl border border-white/[0.08] bg-zinc-950/80 p-0.5 text-xs">
                  {[3, 5, 10].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setMinClusterPhotos(val)}
                      className={`rounded-lg px-2.5 py-1 font-medium transition ${
                        minClusterPhotos === val
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {val}+ photos
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={clustersLoading}
                  onClick={() => void loadClusters(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-zinc-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${clustersLoading ? "animate-spin" : ""}`}
                  />
                  Refresh
                </button>
              </div>
            </div>

            {clustersLoading ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-52 animate-pulse rounded-2xl border border-white/[0.06] bg-zinc-950/50"
                  />
                ))}
              </div>
            ) : clusters.length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-500">
                No unnamed face clusters with {minClusterPhotos}+ photos found.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {clusters.map((cluster) => {
                  const draft = clusterNames[cluster.cluster_id] ?? "";
                  const isSaving = savingClusterId === cluster.cluster_id;
                  return (
                    <div
                      key={cluster.cluster_id}
                      className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-zinc-950/60 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={faceCropUrl(cluster.rep_face_id)}
                            alt="Suggested person"
                            className="h-14 w-14 rounded-full border border-white/15 object-cover"
                          />
                          <div>
                            <p className="text-xs font-semibold text-zinc-100">
                              {cluster.photo_count.toLocaleString()} photos
                            </p>
                            <p className="text-[11px] text-zinc-500">
                              {cluster.face_count} clear faces
                            </p>
                            <Link
                              href={`/?face_id=${cluster.rep_face_id}`}
                              className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300"
                            >
                              <Search className="h-3 w-3" />
                              Preview matches
                            </Link>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleDismissCluster(cluster)}
                          title="Dismiss suggestion"
                          aria-label="Dismiss suggestion"
                          className="rounded-lg p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {cluster.sample_face_ids.length > 1 && (
                        <div className="mt-3 grid grid-cols-6 gap-1.5">
                          {cluster.sample_face_ids.slice(1, 7).map((fid) => (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              key={fid}
                              src={faceCropUrl(fid)}
                              alt="Sample face"
                              className="aspect-square w-full rounded-lg border border-white/[0.08] object-cover"
                            />
                          ))}
                        </div>
                      )}

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSaveCluster(cluster);
                        }}
                        className="mt-3 flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          value={draft}
                          onChange={(e) =>
                            setClusterNames((prev) => ({
                              ...prev,
                              [cluster.cluster_id]: e.target.value,
                            }))
                          }
                          placeholder="Enter name..."
                          className="min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-zinc-900/90 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/50 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={!draft.trim() || isSaving}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-2.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {isSaving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <UserPlus className="h-3.5 w-3.5" />
                          )}
                          Save
                        </button>
                      </form>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </PageTransition>
      </main>

      <ConfirmDeleteModal
        open={Boolean(personToDelete)}
        title="Delete Person?"
        description={
          <>
            Are you sure you want to delete{" "}
            <span className="font-semibold text-zinc-200">
              {personToDelete?.name}
            </span>
            ?
          </>
        }
        warning={
          personToDelete ? (
            <>
              All{" "}
              <strong className="font-semibold text-rose-100">
                {personToDelete.photo_count.toLocaleString()} precomputed photo
                matches
              </strong>{" "}
              for this person will be permanently removed from the database.
              Your original files on disk will not be affected.
            </>
          ) : null
        }
        confirmLabel="Delete Person"
        isDeleting={isDeletingPerson}
        onCancel={() => setPersonToDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
      />

      <AnimatePresence>
        {groupModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
            onClick={() => !creatingGroup && setGroupModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="w-full max-w-md rounded-3xl border border-white/[0.1] bg-[#141416] p-6 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-base font-semibold text-zinc-100">
                  Create Couple / Group
                </h3>
                <button
                  type="button"
                  onClick={() => setGroupModalOpen(false)}
                  className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                    Group Name
                  </label>
                  <input
                    type="text"
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="e.g. Alice & Bob"
                    className="w-full rounded-xl border border-white/[0.12] bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <p className="mb-2 text-xs font-medium text-zinc-300">
                    Select 2 or more people (photos containing all selected
                    people together):
                  </p>
                  <div className="grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pr-1">
                    {people
                      .filter((p) => !p.member_ids || p.member_ids.length === 0)
                      .map((p) => {
                        const selected = selectedMemberIds.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() =>
                              setSelectedMemberIds((prev) =>
                                prev.includes(p.id)
                                  ? prev.filter((id) => id !== p.id)
                                  : [...prev, p.id]
                              )
                            }
                            className={`flex items-center gap-2.5 rounded-xl border p-2 text-left transition ${
                              selected
                                ? "border-emerald-500/60 bg-emerald-500/10 text-zinc-100"
                                : "border-white/[0.08] bg-zinc-900/70 text-zinc-300 hover:bg-zinc-800"
                            }`}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={personAvatarUrl(p.id, p.updated_at)}
                              alt={p.name}
                              className="h-8 w-8 rounded-full object-cover"
                            />
                            <span className="truncate text-xs font-medium">
                              {p.name}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setGroupModalOpen(false)}
                    className="rounded-xl border border-white/[0.1] bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={
                      !groupName.trim() ||
                      selectedMemberIds.length < 2 ||
                      creatingGroup
                    }
                    onClick={() => void handleCreateGroup()}
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {creatingGroup ? "Creating..." : "Create Group"}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
