export interface ScanProgress {
  status: "idle" | "running" | "completed" | "cancelled" | "error";
  folder_path: string | null;
  processed: number;
  total: number;
  indexed_new: number;
  skipped: number;
  faces_found: number;
  errors: number;
  current_file: string | null;
  message: string | null;
  source?: "local" | "google_photos";
}

export interface SyncedFolder {
  id: number;
  folder_path: string;
  display_name: string | null;
  photo_count: number;
  face_count: number;
  storage_type?: "internal" | "external";
  is_connected?: boolean;
  last_synced_at: string;
  created_at: string;
  updated_at?: string;
}

export interface LibraryStats {
  photo_count: number;
  face_count: number;
  missing_previews?: number;
  synced_folders: SyncedFolder[];
  scan: ScanProgress;
}

export interface ReferenceFace {
  index: number;
  bbox: [number, number, number, number];
  det_score: number;
}

interface MatchedFaceBox {
  ref_index: number;
  bbox: [number, number, number, number];
  similarity: number;
}

export interface SearchMatch {
  photo_id: number;
  path: string;
  filename: string;
  width: number;
  height: number;
  taken_at: string | null;
  file_size: number;
  camera_make: string | null;
  camera_model: string | null;
  format: string | null;
  lens_make?: string | null;
  lens_model?: string | null;
  focal_length?: number | null;
  focal_length_35mm?: number | null;
  f_number?: number | null;
  exposure_time?: string | null;
  iso?: number | null;
  flash?: string | null;
  white_balance?: string | null;
  gps_latitude?: number | null;
  gps_longitude?: number | null;
  gps_altitude?: number | null;
  offset_time?: string | null;
  software?: string | null;
  artist?: string | null;
  copyright?: string | null;
  description?: string | null;
  color_space?: string | null;
  dpi_x?: number | null;
  dpi_y?: number | null;
  orientation?: number | null;
  is_favorite?: boolean;
  storage_type?: "internal" | "external";
  bbox: [number, number, number, number];
  bboxes?: [number, number, number, number][];
  matched_faces?: MatchedFaceBox[];
  similarity: number;
}

export interface Person {
  id: number;
  name: string;
  avatar_path: string | null;
  is_pinned: boolean;
  default_threshold: number;
  reference_count?: number;
  member_ids?: number[];
  photo_count: number;
  created_at: string;
  updated_at: string;
}

export interface PersonFolderCount {
  id: number;
  folder_path: string;
  display_name?: string | null;
  photo_count: number;
}

export interface PersonTimelineResponse {
  person: Person;
  threshold: number;
  order?: "asc" | "desc";
  total?: number;
  limit?: number;
  offset?: number;
  has_more?: boolean;
  folders?: PersonFolderCount[];
  matches: SearchMatch[];
}

export interface FaceColorStyle {
  hex: string;
}

interface MatchedPersonSummary {
  ref_index: number;
  person_id: number;
  name: string;
}

export interface SearchResponse {
  threshold: number;
  selected_face_index: number;
  selected_face_indices?: number[];
  search_ms?: number;
  used_precomputed?: boolean;
  matched_people?: MatchedPersonSummary[];
  reference: {
    width: number;
    height: number;
    faces: ReferenceFace[];
  };
  total_indexed_faces: number;
  matches: SearchMatch[];
}

export interface AllPhotosResponse {
  photos: SearchMatch[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
}

export interface FolderTreeNode {
  name: string;
  path: string;
  relative_path: string;
  direct_images: number;
  total_images: number;
  direct_size_bytes?: number;
  total_size_bytes?: number;
  total_size_mb?: number;
  synced_direct: number;
  synced_total: number;
  children: FolderTreeNode[];
}

export interface FolderTreePreview {
  folder_path: string;
  storage_type: "internal" | "external";
  total_images: number;
  total_size_bytes?: number;
  total_size_mb?: number;
  synced_images: number;
  pending_images: number;
  total_subfolders: number;
  truncated: boolean;
  tree: FolderTreeNode;
}

export interface PhotoFacePerson {
  id: number;
  name: string;
  similarity: number;
}

export interface PhotoFaceItem {
  face_id: number;
  photo_id: number;
  bbox: [number, number, number, number];
  det_score: number;
  person: PhotoFacePerson | null;
}

export interface TakeoutImportStatus {
  status: "idle" | "running" | "completed" | "failed";
  account_label: string;
  source_path: string;
  dest_path: string;
  scanned_files: number;
  imported_files: number;
  skipped_duplicates: number;
  metadata_merged: number;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface GoogleAccountItem {
  email: string;
  connected_at: string | null;
  synced_count: number;
}

export interface GoogleAccountsResponse {
  configured: boolean;
  default_dest_dir: string;
  accounts: GoogleAccountItem[];
}

export interface PickerSyncStatus {
  status: "idle" | "running" | "completed" | "failed" | "waiting_for_selection";
  email?: string;
  total_items?: number;
  downloaded: number;
  skipped: number;
  dest_path?: string;
  current_file?: string | null;
  error?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
}
