import type { LibraryStats, SearchMatch } from "@/types/face-search";

interface ExploreCategorySummary {
  slug: string;
  title: string;
  description: string;
  photo_count: number;
  cover_photo_ids: number[];
  default_threshold: number;
}

export interface ExploreSummaryResponse {
  folder_id: number | null;
  total_photos: number;
  indexed_photos: number;
  categories: ExploreCategorySummary[];
}

interface ExploreCategoryInfo {
  slug: string;
  title: string;
  description: string;
  default_threshold: number;
}

export type ExploreSortField = "relevance" | "date" | "size";
export type ExploreSortOrder = "asc" | "desc";

export interface ExploreCategoryDetailResponse {
  category: ExploreCategoryInfo;
  threshold: number;
  sort: ExploreSortField;
  order: ExploreSortOrder;
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
  photos: SearchMatch[];
}

export interface ExploreClientProps {
  initialStats: LibraryStats | null;
  initialSummary: ExploreSummaryResponse | null;
  initialFolderId: number | null;
}

export interface ExploreDetailClientProps {
  slug: string;
  initialStats: LibraryStats | null;
  initialDetail: ExploreCategoryDetailResponse | null;
  initialFolderId: number | null;
  initialThreshold: number | null;
  initialSort: ExploreSortField;
  initialOrder: ExploreSortOrder;
}
