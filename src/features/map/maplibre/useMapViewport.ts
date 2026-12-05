"use client";

import type { LngLatBounds, Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef } from "react";
import type {
  FinalizedCourseFeature,
  FinalizedLiftFeature,
} from "@/lib/finalizedResortGeojsonShared";
import type { MapSkiResort } from "@/types/skiResorts";
import { VIEWPORT_PADDING_RATIO_CHANGE_THRESHOLD } from "../constants";
import type { MapViewRestoreRequest, SelectedMapFeature } from "../types";
import {
  fitResortsInViewport,
  getCompareHeaderOverlapTopHeight,
  getComparePanelOverlapRightWidth,
  getCoordinateBounds,
  getDetailPanelOverlapRightWidth,
  getFeatureDetailOverlayPadding,
  getMapBottomToolbarOverlapHeight,
  getMapSize,
  getMapTopControlsOverlapHeight,
  getMoveOptions,
  getPanelOffset,
  getSafeFitPadding,
  holdGesturesDuringEase,
  type ViewportMotion,
} from "./viewport";

/** スキー場詳細でコース全体を見せるときの上限。寄りすぎないようにする */
const DETAIL_FIT_MAX_ZOOM = 15;

const noSheetInset = () => 0;

/**
 * 選択したスキー場（詳細）と、比較中のスキー場に地図を合わせる。
 * Leaflet 版の MapViewportController と同じ振る舞いにしている。
 */
export const useResortViewport = ({
  map,
  isReady,
  initialZoom,
  resorts,
  finalizedBounds,
  selectedResortId,
  selectedCompareIdSet,
  interactionMode,
  detailViewportMode,
  selectedViewportBottomPaddingRatio,
  labelShowZoom,
  animate,
  skipCompareRecenterRef,
  viewportResetKey = 0,
  preserveViewport = false,
  getSheetInset = noSheetInset,
}: {
  map: MapLibreMap | null;
  isReady: boolean;
  /** スマホの下シートが地図を隠している高さ。寄せる時点の値を使う */
  getSheetInset?: () => number;
  initialZoom: number;
  resorts: MapSkiResort[];
  finalizedBounds: LngLatBounds | null;
  selectedResortId: string | null;
  selectedCompareIdSet: Set<string>;
  interactionMode: "default" | "detail" | "compare";
  detailViewportMode: "finalized" | "resort";
  selectedViewportBottomPaddingRatio: number;
  labelShowZoom: number;
  /** PC は引いてから寄る、スマホはまっすぐ短く寄る、埋め込みは動かさない */
  animate: ViewportMotion;
  skipCompareRecenterRef?: React.RefObject<boolean>;
  /** 値が変わるたびに詳細の表示範囲を組み直す（コース選択の解除など） */
  viewportResetKey?: number;
  preserveViewport?: boolean;
}) => {
  const lastDetailFit = useRef<string | null>(null);
  useEffect(() => {
    if (!map || !isReady) return;
    map.setMinZoom(initialZoom);
  }, [initialZoom, isReady, map]);

  useEffect(() => {
    if (!map || !isReady) return;

    if (preserveViewport) return;

    if (interactionMode === "detail" && selectedResortId) {
      const resort = resorts.find(resort => resort.id === selectedResortId);
      if (!resort) return;
      // 復帰時の営業情報の再取得ではカメラを動かさない。
      const fitKey = `${selectedResortId}:${detailViewportMode}:${Boolean(finalizedBounds)}:${viewportResetKey}:${selectedViewportBottomPaddingRatio}`;
      if (lastDetailFit.current === fitKey) return;
      lastDetailFit.current = fitKey;

      // 点（スキー場そのもの）に寄るときは、右パネルを避けて左へずらすと
      // 選んだスキー場が画面中央からずれて見えてしまうので水平方向は詰めない。
      // コース全体に合わせるときは、右端のコースがパネルに隠れてしまうため、
      // かぶっている幅ぶんだけ詰める。
      const rightPanelWidth = 0;
      const boundsRightPanelWidth = getDetailPanelOverlapRightWidth(map);
      // 地図の下端に浮かせた凡例カードにもコース・リフトを潜らせない。
      // 下シートの高さは寄せる時点の値を使い、シートを動かしただけでは寄せ直さない
      const sheetInset = getSheetInset();
      const bottomPanelHeight =
        sheetInset +
        Math.max(
          getMapSize(map).y * selectedViewportBottomPaddingRatio,
          getMapBottomToolbarOverlapHeight(map, sheetInset),
        );
      // 地図の上端に浮かせたボタン類の下にコース・リフトが潜らないようにする
      const topPanelHeight = getMapTopControlsOverlapHeight(map);

      if (detailViewportMode === "finalized" && finalizedBounds) {
        map.fitBounds(finalizedBounds, {
          maxZoom: DETAIL_FIT_MAX_ZOOM,
          padding: getSafeFitPadding(
            map,
            boundsRightPanelWidth,
            bottomPanelHeight,
            undefined,
            topPanelHeight,
          ),
          bearing: map.getBearing(),
          ...getMoveOptions(animate),
        });
        holdGesturesDuringEase(map, animate);
        return;
      }

      map.easeTo({
        center: [resort.longitude, resort.latitude],
        zoom: Math.max(map.getZoom(), labelShowZoom),
        offset: getPanelOffset(
          rightPanelWidth,
          bottomPanelHeight,
          topPanelHeight,
        ),
        ...getMoveOptions(animate),
      });
      holdGesturesDuringEase(map, animate);
      return;
    }

    if (interactionMode === "compare" && selectedCompareIdSet.size > 0) {
      // 吹き出しから比較に足したときは、地図を動かさない
      if (skipCompareRecenterRef?.current) {
        skipCompareRecenterRef.current = false;
        return;
      }

      const selectedResorts = resorts.filter(resort =>
        selectedCompareIdSet.has(resort.id),
      );
      if (selectedResorts.length === 0) return;

      fitResortsInViewport({
        map,
        resorts: selectedResorts,
        rightPanelWidth: getComparePanelOverlapRightWidth(map),
        // 上の帯（切替と表示設定）に隠れないよう、そのぶん下へ寄せる
        topPanelHeight: getCompareHeaderOverlapTopHeight(map),
        labelShowZoom,
        animate,
      });
    }
  }, [
    animate,
    detailViewportMode,
    finalizedBounds,
    getSheetInset,
    interactionMode,
    isReady,
    labelShowZoom,
    map,
    resorts,
    selectedCompareIdSet,
    selectedResortId,
    selectedViewportBottomPaddingRatio,
    skipCompareRecenterRef,
    viewportResetKey,
    preserveViewport,
  ]);
};

/** 検索結果に地図を合わせる */
export const useSearchViewport = ({
  map,
  isReady,
  enabled,
  resorts,
  searchResultResortIds,
  searchViewportRequestKey,
  searchViewportBottomPaddingRatio,
  labelShowZoom,
  animate,
  getSheetInset = noSheetInset,
}: {
  map: MapLibreMap | null;
  isReady: boolean;
  getSheetInset?: () => number;
  enabled: boolean;
  resorts: MapSkiResort[];
  searchResultResortIds: string[];
  searchViewportRequestKey: number;
  searchViewportBottomPaddingRatio: number;
  labelShowZoom: number;
  animate: ViewportMotion;
}) => {
  const lastRequestKeyRef = useRef(0);
  const lastBottomPaddingRatioRef = useRef(searchViewportBottomPaddingRatio);

  useEffect(() => {
    if (!map || !isReady) return;

    const hasNewSearchRequest =
      searchViewportRequestKey !== lastRequestKeyRef.current;
    const hasBottomPaddingChanged =
      Math.abs(
        searchViewportBottomPaddingRatio - lastBottomPaddingRatioRef.current,
      ) > VIEWPORT_PADDING_RATIO_CHANGE_THRESHOLD;
    if (
      !enabled ||
      searchViewportRequestKey === 0 ||
      (!hasNewSearchRequest && !hasBottomPaddingChanged)
    ) {
      return;
    }

    lastRequestKeyRef.current = searchViewportRequestKey;
    lastBottomPaddingRatioRef.current = searchViewportBottomPaddingRatio;

    const searchResultResortIdSet = new Set(searchResultResortIds);
    fitResortsInViewport({
      map,
      resorts: resorts.filter(resort => searchResultResortIdSet.has(resort.id)),
      bottomPanelHeight:
        getSheetInset() + getMapSize(map).y * searchViewportBottomPaddingRatio,
      topPanelHeight: getMapTopControlsOverlapHeight(map),
      labelShowZoom,
      animate,
    });
  }, [
    animate,
    enabled,
    getSheetInset,
    isReady,
    labelShowZoom,
    map,
    resorts,
    searchResultResortIds,
    searchViewportBottomPaddingRatio,
    searchViewportRequestKey,
  ]);
};

/** 詳細画面から戻ったときに、元の見え方へ復帰させる */
export const useRestoreViewport = ({
  map,
  isReady,
  restoreViewRequest,
  animate,
}: {
  map: MapLibreMap | null;
  isReady: boolean;
  restoreViewRequest: MapViewRestoreRequest | null;
  animate: ViewportMotion;
}) => {
  const lastRestoreKeyRef = useRef<number | null>(null);

  useEffect(() => {
    if (!map || !isReady) return;
    if (
      !restoreViewRequest ||
      restoreViewRequest.key === lastRestoreKeyRef.current
    ) {
      return;
    }

    lastRestoreKeyRef.current = restoreViewRequest.key;
    map.easeTo({
      center: [restoreViewRequest.center.lng, restoreViewRequest.center.lat],
      zoom: restoreViewRequest.zoom,
      bearing: restoreViewRequest.bearing ?? 0,
      ...getMoveOptions(animate),
    });
    holdGesturesDuringEase(map, animate);
  }, [animate, isReady, map, restoreViewRequest]);
};

/** 選択したコース・リフトが画面に収まるように寄る */
export const useSelectedFeatureViewport = ({
  map,
  isReady,
  selectedFeature,
  selectedCourses,
  selectedLift,
  bottomPaddingRatio,
  animate,
  preserveViewport = false,
  fitKey = "",
  getSheetInset = noSheetInset,
}: {
  map: MapLibreMap | null;
  isReady: boolean;
  getSheetInset?: () => number;
  selectedFeature: SelectedMapFeature | null;
  selectedCourses: FinalizedCourseFeature[];
  selectedLift: FinalizedLiftFeature | null;
  bottomPaddingRatio: number;
  animate: ViewportMotion;
  preserveViewport?: boolean;
  /** 変わるたびに、同じものを選んでいても寄せ直す（投稿一覧で押し直したときなど） */
  fitKey?: string;
}) => {
  const lastSelectedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!map || !isReady || preserveViewport) return;
    if (!selectedFeature) {
      lastSelectedRef.current = null;
      return;
    }

    const coordinates =
      selectedFeature.kind === "course"
        ? selectedCourses.flatMap(course => course.coordinates)
        : selectedLift?.coordinates;
    if (!coordinates || coordinates.length < 2) return;

    const bounds = getCoordinateBounds(coordinates);
    if (!bounds) return;

    const fitToFeature = (withAnimation: ViewportMotion) => {
      // 右の詳細パネルにも、地図に重ねた詳細パネルにも潜らせない
      const overlay = getFeatureDetailOverlayPadding(map);
      const sheetInset = getSheetInset();
      map.fitBounds(bounds, {
        padding: getSafeFitPadding(
          map,
          Math.max(getDetailPanelOverlapRightWidth(map), overlay.right),
          sheetInset +
            Math.max(
              getMapSize(map).y * bottomPaddingRatio,
              getMapBottomToolbarOverlapHeight(map, sheetInset),
            ),
          undefined,
          getMapTopControlsOverlapHeight(map),
          overlay.left,
        ),
        // 回したまま選んでも向きを変えない
        bearing: map.getBearing(),
        ...getMoveOptions(withAnimation),
      });
      holdGesturesDuringEase(map, withAnimation);
    };

    // 同じものを選び直したときに動かさないよう、キーで覚えておく
    const routeId =
      selectedFeature.kind === "course" ? (selectedFeature.routeId ?? "") : "";
    const key = `${selectedFeature.kind}:${selectedFeature.id}:${routeId}:${fitKey}`;
    if (lastSelectedRef.current !== key) {
      lastSelectedRef.current = key;
      fitToFeature(animate);
    }

    // 選ぶと地図の高さが変わる（下や横に詳細が出る）。縮んだあとに
    // 合わせ直さないと、選んだコースが見えている範囲からはみ出す。
    const handleResize = () => fitToFeature(false);
    map.on("resize", handleResize);
    return () => {
      map.off("resize", handleResize);
    };
  }, [
    animate,
    preserveViewport,
    fitKey,
    bottomPaddingRatio,
    getSheetInset,
    isReady,
    map,
    selectedCourses,
    selectedFeature,
    selectedLift,
  ]);
};
