import type { ReactNode } from "react";
import type {
  AllPhotosResponse,
  LibraryStats,
  Person,
  PersonTimelineResponse,
  ReferenceFace,
  SearchMatch,
  SyncedFolder,
} from "@/types/face-search";

export type SortField = "date" | "similarity";
export type SortOrder = "asc" | "desc";
export type ViewMode = "timeline" | "masonry" | "grid";

export interface DateGroup {
  key: string;
  label: string;
  items: { match: SearchMatch; globalIndex: number }[];
}

export interface MonthGroup {
  key: string;
  label: string;
  dates: DateGroup[];
}

export interface JustifiedRow {
  height: number;
  items: {
    match: SearchMatch;
    globalIndex: number;
    width: number;
  }[];
}

export interface CameraCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
}

export interface ConfirmDeleteModalProps {
  open: boolean;
  title: string;
  description: ReactNode;
  warning: ReactNode;
  confirmLabel?: string;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export interface DeleteFolderModalProps {
  folder: SyncedFolder | null;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export interface FolderScannerProps {
  stats: LibraryStats | null;
  onScanComplete: () => void;
}

export interface PageTransitionProps {
  children: ReactNode;
  className?: string;
}

export interface PhotoLightboxProps {
  matches: SearchMatch[];
  activeIndex: number | null;
  onSelectIndex: (index: number | null) => void;
  showSimilarity?: boolean;
}

export interface PhotoTimelineViewProps {
  matches: SearchMatch[];
  groupByDate?: boolean;
  showBoxes?: boolean;
  isMultiFace?: boolean;
  showSimilarity?: boolean;
  showFavoriteToggle?: boolean;
  onToggleFavorite?: (photoId: number, nextFavorite: boolean) => void;
  selectable?: boolean;
  selectedIds?: Set<number>;
  onToggleSelect?: (photoId: number) => void;
  onToggleSelectGroup?: (photoIds: number[]) => void;
  onSelectMatch: (match: SearchMatch, globalIndex: number) => void;
}

export interface ReferenceUploaderProps {
  threshold: number;
  onThresholdChange: (value: number) => void;
  selectedFaceIndices: number[];
  onSelectFaceIndices: (indices: number[]) => void;
  detectedFaces: ReferenceFace[];
  refDimensions: { width: number; height: number } | null;
  isSearching: boolean;
  onSearch: (
    file: File,
    faceIndices: number[],
    threshold: number,
    faceId?: number | null
  ) => void;
  onClear?: () => void;
  initialFaceId?: number | null;
}

export interface ResultsGridProps {
  matches: SearchMatch[];
  hasSearched: boolean;
  isSearching?: boolean;
  totalIndexedFaces: number;
  searchMs: number | null;
  isMultiFace: boolean;
  sortBy: SortField;
  sortOrder: SortOrder;
  onSortChange: (sortBy: SortField, sortOrder: SortOrder) => void;
  onSelectMatch: (match: SearchMatch, sortedList: SearchMatch[]) => void;
  showFavoriteToggle?: boolean;
  onToggleFavorite?: (photoId: number, nextFavorite: boolean) => void;
  selectable?: boolean;
  selectedIds?: Set<number>;
  onToggleSelect?: (photoId: number) => void;
  onToggleSelectGroup?: (photoIds: number[]) => void;
}

export interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  stats: LibraryStats | null;
}

export interface SyncedPhotosViewProps {
  mode: "gallery" | "favorites";
  initialStats?: LibraryStats | null;
  initialPhotosData?: AllPhotosResponse | null;
}

export interface LibraryClientProps {
  initialStats?: LibraryStats | null;
}

export interface FaceSearchClientProps {
  initialStats?: LibraryStats | null;
}

export interface PeopleDirectoryClientProps {
  initialStats?: LibraryStats | null;
  initialPeople?: Person[] | null;
}

export interface PersonTimelineClientProps {
  personId: number;
  initialStats?: LibraryStats | null;
  initialTimeline?: PersonTimelineResponse | null;
}

export interface SelectionDockProps {
  selectedCount: number;
  allSelected?: boolean;
  isFavoritesMode?: boolean;
  downloadingZip: boolean;
  onToggleSelectAll?: () => void;
  onBulkFavorite: (nextFav: boolean) => void;
  onBulkDownloadZip: () => void;
  onRequestDelete: () => void;
  onClearSelection: () => void;
}
