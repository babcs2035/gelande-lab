import type L from "leaflet";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { ReactNode } from "react";
import type { PublicMapEntry } from "@/features/community/contract";
import type { MapDisplaySettings } from "@/features/map/utils/mapDisplaySettings";
import type {
  FinalizedResortMapData,
  GeoCoordinate,
} from "@/lib/finalizedResortGeojsonShared";
import type { MapSkiResort } from "@/types/skiResorts";

/** 画面上の座標（px）。地図ライブラリの Point 型に依存しないための最小の形 */
export type MapPoint = {
  x: number;
  y: number;
};

/**
 * 名前ラベルを地図に置くために要る最小の形。
 *
 * ラベル配置と点の描画は一覧地図のためのものだが、管理画面のスキー場選択でも
 * 同じ見せ方をしたい。あちらが持つのは MapSkiResort ではなく編集用の別の型
 * （ID だけで DB に無いスキー場も混ざる）なので、フック側はこの形だけを要求する。
 * MapSkiResort は構造的にこれを満たすので、一覧地図の呼び出し側は変わらない。
 */
export type LabelableResort = {
  id: string;
  nameJa: string;
  latitude: number;
  longitude: number;
  /** ラベルを置く優先度。多いほど先に置き場所を取る */
  numberOfCourses: number;
};

/**
 * 地図の投影だけを取り出したもの。
 * ラベル配置のロジックを地図ライブラリから切り離すために使う。
 */
export type MapProjection = {
  getZoom: () => number;
  getSize: () => MapPoint;
  /** 緯度経度 → 画面座標（px） */
  project: (latitude: number, longitude: number) => MapPoint;
  /** 画面座標（px） → 緯度経度 */
  unproject: (x: number, y: number) => { lat: number; lng: number };
};

/** 地図の表示範囲。地図ライブラリの Bounds 型に依存しないための最小の形 */
export type MapBounds = {
  south: number;
  west: number;
  north: number;
  east: number;
};

export type Rect = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export type Segment = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

export type LabelLayout = {
  labelPosition: L.LatLngTuple;
  leaderEndPosition: L.LatLngTuple;
  showLeaderLine: boolean;
  labelWidth: number;
  /** 点からラベル左上までのずれ（px）。ラベルは点に貼り付けて置く */
  labelOffsetPx: {
    x: number;
    y: number;
  };
  /** 点から引き出し線の先端までのずれ（px） */
  leaderEndOffsetPx: {
    x: number;
    y: number;
  };
};

export type CandidatePlacement = {
  left: number;
  top: number;
  forceLeaderLine?: boolean;
};

export type CandidateEvaluation = {
  rect: Rect;
  collisionRect: Rect;
  leaderSegment: Segment;
  showLeaderLine: boolean;
  score: number;
};

export type MapPointEntry = {
  id: string;
  point: L.Point;
};

export type CourseColorMode = "difficulty" | "slope";
export type MapTileVariant = "pale" | "photo";
export type FinalizedFeatureStatus = "open" | "limited" | "closed" | "unknown";

export type SelectedMapFeature =
  | {
      kind: "course";
      id: string;
      /**
       * 「同じコースの別ルート」のうち、地図で押した1本の id。
       * 一覧から選んだときは付けず、別ルートをまとめて見せる。
       */
      routeId?: string;
    }
  | { kind: "lift"; id: string };

export type ElevationProfileMapPoint = {
  /** コース名、またはリフト名。 */
  courseName: string;
  coordinate: GeoCoordinate;
  distance: number;
  elevation: number;
  slope: number | null;
} & (
  | { courseGroupId: string; liftId?: never }
  | { liftId: string; courseGroupId?: never }
);

export type FinalizedLineFeatureProperties = {
  id: string;
  kind: "course" | "lift";
  sourceId: string;
  name?: string;
  color: string;
  flowColor?: string;
  /** 営業状態（コース・リフト共通） */
  statusKind: FinalizedFeatureStatus;
  /** 非圧雪コースか（芯線を破線にする） */
  ungroomed: boolean;
  /** 斜度モードの色分割片か */
  segmented: boolean;
  flowSpeed?: "slow" | "normal" | "fast";
};

export type FinalizedLineFeature = {
  type: "Feature";
  geometry: {
    type: "LineString";
    coordinates: GeoCoordinate[];
  };
  properties: FinalizedLineFeatureProperties;
};

export type FinalizedLineFeatureCollection = {
  type: "FeatureCollection";
  features: FinalizedLineFeature[];
};

export type MapViewSnapshot = {
  center: { lat: number; lng: number };
  zoom: number;
  bearing?: number;
};

export type MapViewRestoreRequest = MapViewSnapshot & {
  key: number;
};

export type JapanResortMapProps = {
  /** 地図の生成完了。静止画像の出力などでタイル・ソースの完了を監視する。 */
  onMapReady?: (map: MapLibreMap) => void;
  onCommunityPointPick?: (coordinates: [number, number]) => void;
  communityPoint?: [number, number] | null;
  /**
   * この投稿だけを地図に出す（1日分の現地レポートのページ）。
   * 渡すと「投稿」の切り替え・期間・種類の操作は出さず、選んだ投稿の印を枠で囲む。
   */
  communityEntries?: PublicMapEntry[];
  resorts: MapSkiResort[];
  filteredResortIdSet?: Set<string>;
  isFilterActive?: boolean;
  /** スキー場名のラベルの後ろに添える文字（料金）。渡したスキー場だけに付く */
  resortLabelSuffixById?: Map<string, string>;
  searchResultResortIds?: string[];
  searchViewportRequestKey?: number;
  searchViewportBottomPaddingRatio?: number;
  selectedResortId: string | null;
  selectedViewportBottomPaddingRatio?: number;
  hoveredResortId?: string | null;
  onSelectResort: (id: string) => void;
  interactionMode?: "default" | "detail" | "compare";
  selectedCompareIdSet?: Set<string>;
  onToggleCompare?: (id: string, selected: boolean) => void;
  onBoundsChange?: (bounds: MapBounds) => void;
  onViewChange?: (view: MapViewSnapshot) => void;
  onUserMapInteraction?: () => void;
  /** 指やホイールで拡大縮小を始めたとき（プログラムからの拡大縮小では呼ばない） */
  onUserMapZoomStart?: () => void;
  onUserMapZoomInteraction?: () => void;
  /** 選んだスキー場で、投稿か修正の入力中（「書く」画面）。地図の上の操作を出さない */
  detailEditing?: boolean;
  restoreViewRequest?: MapViewRestoreRequest | null;
  finalizedMapData?: FinalizedResortMapData | null;
  mapPresentation?: "default" | "preview" | "expanded";
  /**
   * 生成直後に描く位置。
   * 指定しないと日本全体から始まるので、1 スキー場だけを出す地図では
   * 白地図が一瞬見えてしまう。
   */
  initialViewport?: { center: [number, number]; zoom: number } | null;
  /**
   * コースマップ用ツールバー（色分け・タイル・設定・凡例）を出すか。
   * 高さの限られた地図では場所を取りすぎるので、呼び出し側で落とせるようにする。
   */
  showMapToolbar?: boolean;
  /** 営業フィルターはプレビューでも表示できる。コース比較の埋め込みでは出さない。 */
  showMapOpenOnlyControl?: boolean;
  /** 現在地ボタンを出すか。投稿中の地図では出さない */
  showLocationControl?: boolean;
  /**
   * スマホで、下シートを重ねて使う全画面の地図か。
   * 下端のボタン類をシートの上端へ持ち上げ、寄せるときはシートに隠れない範囲に収める。
   */
  followsBottomSheet?: boolean;
  mapTopControls?: ReactNode;
  /** 同時表示の組の「〇〇も同時に表示」。「営業中のみ」の近くに出す */
  linkedAreaControl?: ReactNode;
  mapStatusFilterShared?: boolean;
  /**
   * 選択中でも、ほかのコース・リフト名を薄く出す（コース比較の地図）。
   * 選択した線に重なる位置には置かない。
   */
  showContextLabels?: boolean;
  /**
   * ダイアログの中に置く小さな地図（コース比較）。
   * 現在地を出さず、表示位置も保存・復元しない。操作ボタンは小さくする。
   */
  embedded?: boolean;
  /** 拡大・縮小と方位のボタンを小さい版にする（比較のゲレンデ一覧） */
  compactControls?: boolean;
  mapTileVariant?: MapTileVariant;
  onMapTileVariantChange?: (variant: MapTileVariant) => void;
  /**
   * コースの色分け・営業中のみ絞り込み。
   * 渡すと地図側の状態ではなく呼び出し側の状態を使う。
   * 比較のゲレンデ一覧のように、複数の地図へ同じ設定を効かせるときに渡す。
   */
  courseColorMode?: CourseColorMode;
  onCourseColorModeChange?: (mode: CourseColorMode) => void;
  mapDisplaySettings?: MapDisplaySettings;
  onMapDisplaySettingsChange?: (settings: MapDisplaySettings) => void;
  showOpenOnly?: boolean;
  onShowOpenOnlyChange?: (showOpenOnly: boolean) => void;
  detailViewportMode?: "finalized" | "resort";
  /**
   * 値を変えるたびに詳細地図の表示範囲を初期状態（スキー場全体）へ戻す。
   * コース選択を解除して一覧へ戻るときに使う。
   */
  detailViewportResetKey?: number;
  selectedFinalizedFeature?: SelectedMapFeature | null;
  onSelectedFinalizedFeatureChange?: (
    feature: SelectedMapFeature | null,
  ) => void;
  selectedElevationProfilePoint?: ElevationProfileMapPoint | null;
  onSelectedElevationProfilePointChange?: (
    point: ElevationProfileMapPoint | null,
  ) => void;
};
