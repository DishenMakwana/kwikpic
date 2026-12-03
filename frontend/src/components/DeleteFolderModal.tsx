"use client";

import type { JSX } from "react";
import { ConfirmDeleteModal } from "@/components/ConfirmDeleteModal";
import type { DeleteFolderModalProps } from "@/types/components";

export function DeleteFolderModal({
  folder,
  isDeleting,
  onCancel,
  onConfirm,
}: DeleteFolderModalProps): JSX.Element {
  const folderLabel = folder
    ? folder.display_name ||
      folder.folder_path.split("/").filter(Boolean).pop() ||
      folder.folder_path
    : "";

  return (
    <ConfirmDeleteModal
      open={Boolean(folder)}
      title="Delete Synced Folder?"
      description={
        <>
          Are you sure you want to delete this record for{" "}
          <span className="font-semibold text-zinc-200">{folderLabel}</span>?
        </>
      }
      warning={
        folder ? (
          <>
            All{" "}
            <strong className="font-semibold text-rose-100">
              {folder.photo_count.toLocaleString()} indexed photos
            </strong>{" "}
            and{" "}
            <strong className="font-semibold text-rose-100">
              {folder.face_count.toLocaleString()} face embeddings
            </strong>{" "}
            associated with this folder will be permanently removed from the
            database. Your original files on disk will not be affected.
          </>
        ) : null
      }
      confirmLabel="Delete Record"
      isDeleting={isDeleting}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}
