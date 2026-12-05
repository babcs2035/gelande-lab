import type { MapViewSnapshot } from "@/features/map/types";
import type { NullableSkiResortDetail } from "@/types/skiResorts";

/** 詳細・比較を開く前の地図の位置。閉じたらここへ戻す */
export type ReturnViewState = {
  mapView: MapViewSnapshot | null;
};

export type MobileSearchReturnState = {
  mobileContentTab: "info" | "map";
  isListSheetOpen: boolean;
  listSheetSnapPoint: number | string | null;
  selectedResortId: string | null;
  selectedResortData: NullableSkiResortDetail | null;
  isCompareOpen: boolean;
};

export type VisualViewportState = {
  keyboardInset: number;
};
