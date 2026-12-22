import type { AlbumSummary, LibraryStats, SyncedFolder } from "@/types/face-search";

export type StudioMode = "collage" | "slideshow";
export type CollageLayout =
  | "grid"
  | "bento"
  | "split"
  | "editorial"
  | "polaroid"
  | "filmstrip";
export type StudioTheme = "midnight" | "cream" | "emerald" | "white";
export type AspectRatioPreset =
  | "1:1"
  | "4:5"
  | "9:16"
  | "3:4"
  | "2:3"
  | "16:9"
  | "3:2"
  | "1.91:1";
export type SlideshowTransition = "crossfade" | "cut";
export type CollageExportFormat = "png" | "jpeg" | "webp";
export type SlideFitMode = "cover" | "contain-blur" | "contain-dark";
export type VideoResolutionPreset = "720p" | "1080p";

export interface AspectRatioPresetMeta {
  id: AspectRatioPreset;
  label: string;
  shortTag: string;
  platformHint: string;
}

export interface SlotRect {
  x: number;
  y: number;
  w: number;
  h: number;
  tiltDeg?: number;
}

export interface CollageSlotTransform {
  zoom: number;
  panX: number;
  panY: number;
  rotationDeg: number;
  brightness: number;
  contrast: number;
  saturate: number;
  fitMode?: SlideFitMode;
}

export interface StudioPhotoItem {
  photo_id: number;
  filename: string;
  width: number;
  height: number;
  taken_at: string | null;
  folder_name: string | null;
}

export interface StudioPhotosResponse {
  title: string;
  photos: StudioPhotoItem[];
}

export interface StudioClientProps {
  initialStats: LibraryStats | null;
  initialAlbums: AlbumSummary[];
  initialStudioData: StudioPhotosResponse | null;
  initialAlbumId: number | null;
  initialIds: string | null;
  initialMode?: StudioMode;
}

export interface StudioGalleryPickerModalProps {
  open: boolean;
  mode: "pick" | "replace";
  maxSelect: number;
  existingIds: number[];
  folders: SyncedFolder[];
  albums: AlbumSummary[];
  onClose: () => void;
  onConfirmPick: (selected: StudioPhotoItem[]) => void;
  onConfirmReplace: (photo: StudioPhotoItem) => void;
  onSelectAlbum?: (albumId: number) => void;
}

export interface InteractiveCollageStageProps {
  photos: StudioPhotoItem[];
  imagesById: Record<number, HTMLImageElement>;
  slotCount: number;
  onChangeSlotCount: (next: number) => void;
  layout: CollageLayout;
  onChangeLayout: (next: CollageLayout) => void;
  aspectRatio: AspectRatioPreset;
  theme: StudioTheme;
  gap: number;
  radius: number;
  title: string;
  showFooter: boolean;
  showSafeZone?: boolean;
  slotTransforms: Record<number, CollageSlotTransform>;
  onChangeSlotTransform: (
    slotIndex: number,
    next: CollageSlotTransform
  ) => void;
  onSwapSlots: (fromIndex: number, toIndex: number) => void;
  onRequestReplaceSlot: (slotIndex: number) => void;
  onOpenGalleryPicker: () => void;
}

export interface InteractiveSlideshowStageProps {
  photos: StudioPhotoItem[];
  imagesById: Record<number, HTMLImageElement>;
  aspectRatio: AspectRatioPreset;
  secondsPerSlide: number;
  transition: SlideshowTransition;
  kenBurns: boolean;
  showCaptions: boolean;
  showSafeZone?: boolean;
  title: string;
  playing: boolean;
  onTogglePlaying: () => void;
  defaultFitMode: SlideFitMode;
  slotTransforms: Record<number, CollageSlotTransform>;
  onChangeSlotTransform: (
    slideIndex: number,
    next: CollageSlotTransform
  ) => void;
  onSwapSlides: (fromIndex: number, toIndex: number) => void;
  onRequestReplaceSlide: (slideIndex: number) => void;
  onOpenGalleryPicker: () => void;
}
