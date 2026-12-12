import type { SaveLatestStatusMappingRequest } from "@/features/latest-status-mapping/types";
import type { LinkSaveRequest } from "@/features/links/model";
import type { ResortEditorLinkDraft } from "@/shared/components/resort-editor/useResortEditorLinks";
import type { CourseGrouping } from "@/shared/course-lift/identity";
export type LngLat = [number, number];

export type SlopeSourceKind = "curated" | "osm";

export type PisteMark = "○" | "△" | "×" | "";
export type BinaryMark = "○" | "×" | "";

export type CourseDetail = {
  level: string;
  piste: PisteMark;
  morning: BinaryMark;
  night: BinaryMark;
  image: string;
  youtubeUrl: string;
  searchWord: string;
  note: string;
};

export type EditorCourse = {
  id: string;
  // 現在の所属スキー場。OSM の距離割当が誤っている場合に管理画面で変更する。
  skiId: string;
  // 読み込み時点の所属スキー場。変更表示・元に戻す操作に使う。
  originalSkiId: string;
  name: string;
  unnamed: boolean;
  // サイトに表示しない（データは残す）。古い下書きには無いので、無ければ表示する扱い
  hidden?: boolean;
  grouping?: CourseGrouping | null;
  groupingReviewed?: string;
  coordinates: LngLat[];
  rawEndpoints?: number[][];
  detail: CourseDetail;
  loadedDetail?: CourseDetail;
  rawDetail?: Record<string, unknown>;
  // slope_before 由来の、詳細編集対象以外の properties を保持する
  beforeExtras: Record<string, unknown>;
  // slope_detail 由来の編集対象外フィールド（maxWidth, snowboard 等）を保持する
  detailExtras: Record<string, unknown> | null;
  splitGroupId: string | null;
  splitBaseName: string | null;
};

export type SlopeEditDraft = {
  linkDraft?: ResortEditorLinkDraft;
  version: 1;
  resortId: string;
  sourceKind?: SlopeSourceKind;
  fileHash: string | null;
  detailFileHash: string | null;
  courses: EditorCourse[];
  preservedFeatures: SlopeBeforeFeature[];
  preservedDetails: SlopeDetailEntry[];
  updatedAt: string;
  exportedAt: string | null;
};

export type DraftSummary = {
  resortId: string;
  sourceKind: SlopeSourceKind;
  updatedAt: string;
  courseCount: number;
};

export type ResortOption = {
  id: string;
  nameJa: string;
  // 検索ワードの先頭に使うスキー場の正式名（「スキー場」込み）
  searchName: string;
  // 地図のラベルに出す名前。一覧地図と同じ省略名にそろえる
  labelName: string;
  nameEn: string;
  prefecture: string;
  latitude: number;
  longitude: number;
  // ラベルの置き場所を取る優先度。一覧地図と同じ基準にそろえる
  numberOfCourses: number;
  hasSlopeBefore: boolean;
  hasSlopeBeforeOsm: boolean;
  osmConfirmedAt?: string | null;
  // クローラーがこのスキー場のコース営業情報を実際に取得できているか。
  // クローラー自体があっても、コースを取れていなければ false。
  hasCrawlerCourses: boolean;
  /** 対応表（latest_status_mapping）にコースの行があるか */
  hasCourseMapping: boolean;
};

export type EditStep =
  | "select"
  | "assign"
  | "lines"
  | "grouping"
  | "details"
  | "confirm";

export type StartSource =
  | "draft-curated"
  | "draft-osm"
  | "curated"
  | "osm"
  | "new";

export type TileLayerId =
  | "gsiPale"
  | "gsiPhoto"
  | "osm"
  | "googleSatellite"
  | "googleHybrid";

export type SlopeBeforeFeature = {
  type: "Feature";
  properties: Record<string, unknown> | null;
  geometry: {
    type: string;
    coordinates: unknown;
  } | null;
};

export type SlopeBeforeGeojson = {
  type: "FeatureCollection";
  features: SlopeBeforeFeature[];
};

export type SlopeDetailEntry = Record<string, unknown> & {
  resort?: string;
  name?: string;
};

export type SlopeSourceData = {
  sourceKind: SlopeSourceKind;
  geojson: SlopeBeforeGeojson | null;
  details: SlopeDetailEntry[] | null;
  fileHash: string | null;
  detailFileHash: string | null;
};

export type SaveCoursePayload = {
  targetSkiId: string;
  properties: Record<string, unknown>;
  coordinates: LngLat[];
  detail: Record<string, unknown>;
};

export type SaveRequest = {
  linkRequests?: LinkSaveRequest[];
  mapping?: SaveLatestStatusMappingRequest;
  forceOverwrite?: boolean;
  resortId: string;
  sourceKind: SlopeSourceKind;
  fileHash: string | null;
  detailFileHash: string | null;
  courses: SaveCoursePayload[];
  preservedFeatures: SlopeBeforeFeature[];
  preservedDetails: SlopeDetailEntry[];
};

export type SaveResult =
  | { ok: true; submission?: { requestId: string }; writtenFiles: string[] }
  | { ok: false; errors: string[]; conflict?: boolean };

export type ApplySlopeFeatureOrderRequest = {
  resortId: string;
  sourceKind: SlopeSourceKind;
  fileHash: string | null;
  orderedGeojsonNames: string[];
};

export type ApplySlopeFeatureOrderResult =
  | {
      ok: true;
      submission?: { requestId: string };
      fileHash: string;
      rebased: boolean;
      writtenFile: string;
    }
  | { ok: false; errors: string[] };

export type ValidationResult = {
  errors: string[];
  warnings: string[];
};
