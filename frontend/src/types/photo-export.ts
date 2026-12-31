export type ExportPreset =
  "original" | "high" | "balanced" | "small" | "custom";

export type ExportFormat = "jpeg" | "webp" | "png";

export type ExportMetadataMode = "preserve" | "strip_location" | "strip_all";

export type ExportCollisionPolicy = "rename" | "skip";

export interface PhotoExportOptions {
  preset: ExportPreset;
  output_format: ExportFormat;
  quality: number;
  max_long_edge: number | null;
  metadata_mode: ExportMetadataMode;
  keep_original_name: boolean;
  suffix: string;
  collision_policy: ExportCollisionPolicy;
  allow_offline_preview: boolean;
  single_file_if_one?: boolean;
}

interface PhotoExportPreviewItem {
  photo_id: number;
  source_name: string;
  output_name: string | null;
  source_kind: "original" | "preview_2048" | "unavailable";
  has_gps: boolean;
  status: "ready" | "skipped";
  reason: string | null;
  source_bytes: number;
  estimated_bytes: number;
}

export interface PhotoExportPreviewResponse {
  preset: ExportPreset;
  output_format: string;
  quality: number;
  max_long_edge: number | null;
  metadata_mode: ExportMetadataMode;
  total_requested: number;
  eligible_count: number;
  original_count: number;
  offline_preview_count: number;
  unavailable_count: number;
  skipped_collision_count: number;
  locked_or_missing_count: number;
  gps_photo_count: number;
  will_preserve_location: boolean;
  total_source_bytes: number;
  estimated_output_bytes: number;
  warnings: string[];
  items: PhotoExportPreviewItem[];
  items_truncated: boolean;
}

export interface PhotoExportSummary {
  completed: number;
  skipped: number;
  failed: number;
  offline_previews: number;
  total_bytes: number;
  metadata_mode: ExportMetadataMode;
  preset: ExportPreset;
  output_format: string;
  errors: Array<{ photo_id: number; filename: string; reason: string }>;
}

export interface ExportCopiesModalProps {
  open: boolean;
  photoIds: number[];
  title?: string;
  singleFileMode?: boolean;
  onClose: () => void;
}
