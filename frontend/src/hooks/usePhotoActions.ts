"use client";

import {
  useCallback,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  bulkDeletePhotos,
  bulkSetFavorite,
  downloadPhotosZip,
  togglePhotoFavorite,
} from "@/lib/api";
import type { SearchMatch } from "@/types/face-search";

export function usePhotoActions({
  setPhotos,
  setError,
  setNotice,
  onDeleted,
  removeOnUnfavorite = false,
  onUnfavoriteCountChange,
}: {
  setPhotos: Dispatch<SetStateAction<SearchMatch[]>>;
  setError: (msg: string | null) => void;
  setNotice?: (msg: string | null) => void;
  onDeleted?: (deletedCount: number) => void;
  removeOnUnfavorite?: boolean;
  onUnfavoriteCountChange?: (delta: number) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleToggleSelect = useCallback((photoId: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(photoId)) {
        next.delete(photoId);
      } else {
        next.add(photoId);
      }
      return next;
    });
  }, []);

  const handleToggleSelectGroup = useCallback((groupPhotoIds: number[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected =
        groupPhotoIds.length > 0 && groupPhotoIds.every((id) => next.has(id));
      if (allSelected) {
        for (const id of groupPhotoIds) next.delete(id);
      } else {
        for (const id of groupPhotoIds) next.add(id);
      }
      return next;
    });
  }, []);

  const handleToggleFavorite = useCallback(
    async (photoId: number, nextFav: boolean) => {
      setPhotos((prev) => {
        if (removeOnUnfavorite && !nextFav) {
          return prev.filter((p) => p.photo_id !== photoId);
        }
        return prev.map((p) =>
          p.photo_id === photoId ? { ...p, is_favorite: nextFav } : p
        );
      });
      if (removeOnUnfavorite && !nextFav) {
        onUnfavoriteCountChange?.(-1);
      }
      try {
        await togglePhotoFavorite(photoId, nextFav);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to update favorite"
        );
      }
    },
    [removeOnUnfavorite, onUnfavoriteCountChange, setPhotos, setError]
  );

  const handleBulkFavorite = useCallback(
    async (nextFav: boolean) => {
      if (selectedIds.size === 0) return;
      const ids = Array.from(selectedIds);
      const idSet = new Set(ids);
      setPhotos((prev) => {
        if (removeOnUnfavorite && !nextFav) {
          return prev.filter((p) => !idSet.has(p.photo_id));
        }
        return prev.map((p) =>
          idSet.has(p.photo_id) ? { ...p, is_favorite: nextFav } : p
        );
      });
      if (removeOnUnfavorite && !nextFav) {
        onUnfavoriteCountChange?.(-ids.length);
      }
      try {
        await bulkSetFavorite(ids, nextFav);
        setSelectedIds(new Set());
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to update favorites"
        );
      }
    },
    [
      selectedIds,
      removeOnUnfavorite,
      onUnfavoriteCountChange,
      setPhotos,
      setError,
    ]
  );

  const handleBulkDownloadZip = useCallback(async () => {
    if (selectedIds.size === 0 || downloadingZip) return;
    setDownloadingZip(true);
    setError(null);
    setNotice?.(null);
    try {
      const { offlinePreviewCount } = await downloadPhotosZip(
        Array.from(selectedIds)
      );
      if (offlinePreviewCount > 0) {
        setNotice?.(
          `External drive offline for ${offlinePreviewCount} ${
            offlinePreviewCount === 1 ? "photo" : "photos"
          } — included 2048px Smart Preview .jpg files in the ZIP.`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to download ZIP archive"
      );
    } finally {
      setDownloadingZip(false);
    }
  }, [selectedIds, downloadingZip, setError, setNotice]);

  const handleConfirmBulkDelete = useCallback(async () => {
    if (selectedIds.size === 0 || isDeleting) return;
    setIsDeleting(true);
    setError(null);
    setNotice?.(null);
    try {
      const ids = Array.from(selectedIds);
      const res = await bulkDeletePhotos(ids);
      const deletedSet = new Set(res.deleted_ids);
      setPhotos((prev) => prev.filter((p) => !deletedSet.has(p.photo_id)));
      onDeleted?.(res.deleted_count);
      setSelectedIds(new Set());
      setDeleteModalOpen(false);
      if (res.skipped_offline_count && res.skipped_offline_count > 0) {
        setNotice?.(
          `Skipped ${res.skipped_offline_count} external ${
            res.skipped_offline_count === 1 ? "photo" : "photos"
          } because their external drive is offline.`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete selected photos"
      );
    } finally {
      setIsDeleting(false);
    }
  }, [selectedIds, isDeleting, setPhotos, onDeleted, setError, setNotice]);

  return {
    selectedIds,
    setSelectedIds,
    selectedCount: selectedIds.size,
    downloadingZip,
    deleteModalOpen,
    setDeleteModalOpen,
    isDeleting,
    handleToggleSelect,
    handleToggleSelectGroup,
    handleToggleFavorite,
    handleBulkFavorite,
    handleBulkDownloadZip,
    handleConfirmBulkDelete,
  };
}
