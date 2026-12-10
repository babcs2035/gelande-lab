import { hasSourceUrl } from "@/features/resort-detail/utils/currentConditions";
import type { FinalizedResortMapData } from "@/lib/finalizedResortGeojsonShared";
import type { FinalizedFeatureStatus } from "../types";

export type MapDisplaySettings = {
  showCourses: boolean;
  showLifts: boolean;
  showCourseNames: boolean;
  showLiftNames: boolean;
  showUngroomed: boolean;
  /**
   * 運行中でないリフト（待機・運休・不明）も流すか。
   * 既定は流さない（流れている＝動いている、と読めるようにする）。
   */
  flowStoppedLifts: boolean;
  monochrome: boolean;
  courseStatuses: Record<FinalizedFeatureStatus, boolean>;
};

export const ALL_COURSE_STATUSES = {
  open: true,
  limited: true,
  closed: true,
  unknown: true,
};
export const OPEN_COURSE_STATUSES = {
  open: true,
  limited: true,
  closed: false,
  unknown: false,
};
// monochrome の既定は地図の用途ごとに mapSettingsStore の DEFAULT_MAP_BACKGROUNDS が持つ。
// ここの値は、保存値を使わない地図（共有画像など）の既定。
export const DEFAULT_MAP_DISPLAY_SETTINGS: MapDisplaySettings = {
  showCourses: true,
  showLifts: true,
  showCourseNames: true,
  showLiftNames: true,
  showUngroomed: true,
  flowStoppedLifts: false,
  monochrome: false,
  courseStatuses: ALL_COURSE_STATUSES,
};
export const COURSE_STATUS_OPTIONS = [
  { value: "open", symbol: "○", label: "全面滑走可" },
  { value: "limited", symbol: "△", label: "一部滑走可" },
  { value: "closed", symbol: "×", label: "滑走不可" },
  { value: "unknown", symbol: "不明", label: "状況不明" },
] as const;
export const isCourseStatusVisible = (
  status: FinalizedFeatureStatus,
  courseStatuses: MapDisplaySettings["courseStatuses"],
) => courseStatuses[status];

/** 営業中のみのプリセット（○・△）と完全に一致する場合だけ有効。 */
export const isOpenOnlyCourseSelection = (settings: MapDisplaySettings) =>
  settings.showCourses &&
  COURSE_STATUS_OPTIONS.every(
    ({ value }) =>
      settings.courseStatuses[value] === OPEN_COURSE_STATUSES[value],
  );

/** 営業状況欄の「未取得」と同じ基準。全件不明と未取得を区別する。 */
export const hasCourseOperatingData = (data: FinalizedResortMapData | null) =>
  Boolean(data?.courses?.features.length) &&
  hasSourceUrl(
    data?.courseStatusSummary?.sourceUrls ?? data?.courses?.sourceUrls,
  );

/** 比較の共通設定が有効でも、未取得のスキー場のコースは消さない。 */
export const getCourseDisplayStatuses = (
  data: FinalizedResortMapData | null,
  settings: MapDisplaySettings,
) =>
  hasCourseOperatingData(data) ? settings.courseStatuses : ALL_COURSE_STATUSES;
