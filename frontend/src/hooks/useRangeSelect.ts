"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { SelectModifiers } from "@/types/components";

export function useRangeSelect({
  orderedPhotoIds,
  setSelectedIds,
}: {
  orderedPhotoIds: number[];
  setSelectedIds: Dispatch<SetStateAction<Set<number>>>;
}) {
  const orderedRef = useRef<number[]>(orderedPhotoIds);
  const anchorRef = useRef<number | null>(null);
  const [rangeAnchorId, setRangeAnchorId] = useState<number | null>(null);

  useEffect(() => {
    orderedRef.current = orderedPhotoIds;
  }, [orderedPhotoIds]);

  const clearAnchor = useCallback(() => {
    anchorRef.current = null;
    setRangeAnchorId(null);
  }, []);

  const handleToggleSelect = useCallback(
    (photoId: number, modifiers?: SelectModifiers) => {
      const isRangeModifier = Boolean(
        modifiers?.shiftKey || modifiers?.metaKey || modifiers?.ctrlKey
      );
      const list = orderedRef.current;
      const anchor = anchorRef.current;

      if (isRangeModifier && anchor !== null && list.length > 0) {
        const anchorIdx = list.indexOf(anchor);
        const targetIdx = list.indexOf(photoId);
        if (anchorIdx !== -1 && targetIdx !== -1) {
          const start = Math.min(anchorIdx, targetIdx);
          const end = Math.max(anchorIdx, targetIdx);
          setSelectedIds((prev) => {
            const next = new Set(prev);
            for (let i = start; i <= end; i += 1) {
              next.add(list[i]);
            }
            return next;
          });
          anchorRef.current = photoId;
          setRangeAnchorId(photoId);
          return;
        }
      }

      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(photoId)) {
          next.delete(photoId);
          if (next.size === 0) {
            anchorRef.current = null;
            setRangeAnchorId(null);
          }
        } else {
          next.add(photoId);
          anchorRef.current = photoId;
          setRangeAnchorId(photoId);
        }
        return next;
      });
    },
    [setSelectedIds]
  );

  return {
    rangeAnchorId,
    setRangeAnchorId: (id: number | null) => {
      anchorRef.current = id;
      setRangeAnchorId(id);
    },
    clearAnchor,
    handleToggleSelect,
  };
}
