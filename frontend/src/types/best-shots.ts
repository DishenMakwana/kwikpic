import type { LibraryStats, SearchMatch } from "@/types/face-search";

export type BestShotsTier = "top10" | "top25" | "score75" | "all";
export type BestShotsFocus = "all" | "people" | "scenic";
export type BestShotsSortField = "score" | "date" | "size";
export type BestShotsSortOrder = "asc" | "desc";

export interface BestShotsResponse {
  folder_id: number | null;
  tier: BestShotsTier;
  focus: BestShotsFocus;
  sort: BestShotsSortField;
  order: BestShotsSortOrder;
  total: number;
  scored_total: number;
  tier_counts: {
    top10: number;
    top25: number;
    score75: number;
    all: number;
  };
  limit: number;
  offset: number;
  has_more: boolean;
  photos: SearchMatch[];
}

export interface BestShotsClientProps {
  initialStats: LibraryStats | null;
  initialData: BestShotsResponse | null;
  initialFolderId: number | null;
  initialTier: BestShotsTier;
  initialFocus: BestShotsFocus;
  initialSort: BestShotsSortField;
  initialOrder: BestShotsSortOrder;
}
