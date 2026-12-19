import type { LibraryStats } from "@/types/face-search";

interface InsightsScope {
  folder_id: number | null;
  year: number | null;
}

interface InsightsPeakMonth {
  month: string;
  count: number;
}

interface InsightsOverview {
  total_photos: number;
  total_bytes: number;
  avg_bytes: number;
  favorites_count: number;
  geotagged_count: number;
  exif_photos_count: number;
  unique_cameras: number;
  unique_lenses: number;
  earliest_date: string | null;
  latest_date: string | null;
  peak_month: InsightsPeakMonth | null;
}

interface StorageSplitItem {
  storage_type: string;
  count: number;
  total_bytes: number;
}

interface FolderStorageItem {
  folder_id: number | null;
  name: string;
  path: string | null;
  count: number;
  total_bytes: number;
  share_pct: number;
}

interface FormatBreakdownItem {
  format: string;
  count: number;
  total_bytes: number;
  share_pct: number;
}

interface UtilityBreakdownItem {
  category: string;
  count: number;
  total_bytes: number;
}

interface GearStatItem {
  name: string;
  count: number;
  total_bytes: number;
  share_pct: number;
}

interface DistributionBucket {
  label: string;
  count: number;
  share_pct: number;
}

interface InsightsDistributions {
  focal_length: DistributionBucket[];
  aperture: DistributionBucket[];
  iso: DistributionBucket[];
  resolution: DistributionBucket[];
}

interface DailyHeatmapPoint {
  date: string;
  count: number;
}

interface MonthlyTrendPoint {
  month: string;
  count: number;
}

interface HourlyActivityPoint {
  hour: number;
  count: number;
}

interface LargestPhotoItem {
  id: number;
  filename: string;
  path: string;
  width: number;
  height: number;
  file_size: number;
  format: string | null;
  camera_model: string | null;
  folder_id: number | null;
  folder_name: string | null;
  taken_at: string | null;
}

export interface LibraryInsightsResponse {
  scope: InsightsScope;
  overview: InsightsOverview;
  storage_split: StorageSplitItem[];
  folders: FolderStorageItem[];
  formats: FormatBreakdownItem[];
  utilities: UtilityBreakdownItem[];
  cameras: GearStatItem[];
  lenses: GearStatItem[];
  distributions: InsightsDistributions;
  available_years: number[];
  daily_heatmap: DailyHeatmapPoint[];
  monthly_trend: MonthlyTrendPoint[];
  hourly_activity: HourlyActivityPoint[];
  largest_photos: LargestPhotoItem[];
}

export interface InsightsClientProps {
  initialStats: LibraryStats | null;
  initialInsights: LibraryInsightsResponse | null;
  initialFolderId: number | null;
  initialYear: number | null;
}

export interface StorageChartsCardProps {
  storageSplit: StorageSplitItem[];
  folders: FolderStorageItem[];
  formats: FormatBreakdownItem[];
  utilities: UtilityBreakdownItem[];
  totalBytes: number;
}

export interface GearLeaderboardCardProps {
  cameras: GearStatItem[];
  lenses: GearStatItem[];
  uniqueCameras: number;
  uniqueLenses: number;
  exifPhotosCount: number;
  totalPhotos: number;
}

export type DistributionTab = "focal_length" | "aperture" | "iso" | "resolution";

export interface ExposureHistogramsCardProps {
  distributions: InsightsDistributions;
}

export interface HeatmapCell {
  date: string;
  count: number;
  inRange: boolean;
}

export interface HoveredCellState {
  date: string;
  count: number;
  colIndex: number;
  rowIndex: number;
}

export interface ShootingHeatmapCardProps {
  selectedYear: number | null;
  availableYears: number[];
  onSelectYear: (year: number | null) => void;
  dailyHeatmap: DailyHeatmapPoint[];
  monthlyTrend: MonthlyTrendPoint[];
  hourlyActivity: HourlyActivityPoint[];
}

export interface LargestPhotosCardProps {
  photos: LargestPhotoItem[];
  onSelectPhoto: (index: number) => void;
}
