"use client";

import { Maximize2, Minimize2, Search, X } from "lucide-react";
import type {
  ComponentType,
  CSSProperties,
  ChangeEvent as ReactChangeEvent,
  FormEvent as ReactFormEvent,
  PointerEvent as ReactPointerEvent,
  TouchEvent as ReactTouchEvent,
  RefObject,
} from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  COMPOSE_STATE_EVENT,
  MAP_FOCUS_POINT_EVENT,
  MAP_HIGHLIGHT_EVENT,
  MAP_PICK_MODE_EVENT,
} from "@/features/community/composerEvents";
import { useOpenCommunityMapPosts } from "@/features/community/mapPostStore";
import { CORRECTION_STATE_EVENT } from "@/features/corrections/correctionEvents";
import type { Filters } from "@/features/filters/types";
import {
  hasNumericFilterValue,
  isLiftTicketFilterActive,
} from "@/features/filters/utils/filterLabels";
import type { LiftTicketSearchInput } from "@/features/lift-ticket/types";
import { DEFAULT_LIFT_TICKET_SEARCH_INPUT } from "@/features/lift-ticket/utils/calculateLiftTicket";
import { priceText } from "@/features/lift-ticket/utils/priceText";
import { useOpenLiveCameraId } from "@/features/live-cameras/openCameraStore";
import { LiveCameraPlayerPool } from "@/features/live-cameras/playerPool";
import { usePersistentMapSettings } from "@/features/map/hooks/usePersistentMapSettings";
import { waitForDetailSaved } from "@/features/map/session/prepareDetail";
import { useScreenState } from "@/features/map/session/useScreenState";
import type {
  ElevationProfileMapPoint,
  JapanResortMapProps,
  MapViewRestoreRequest,
  SelectedMapFeature,
} from "@/features/map/types";
import { resetShowOpenOnly } from "@/features/map/utils/mapSettingsStore";
import { setMapSheetInset } from "@/features/map/utils/mapSheetInset";
import { useFacilityLinkNotice } from "@/features/resort-detail/components/FacilityLinkChips";
import {
  OperationViewToggle,
  useHeldOperationNotice,
} from "@/features/resort-detail/components/OperationViewToggle";
import {
  SimultaneousToggle,
  useDisplayedResortMapData,
} from "@/features/resort-detail/components/SimultaneousToggle";
import {
  type DetailHeaderActions,
  DetailHeaderActionsContext,
} from "@/features/resort-detail/detailHeaderActions";
import {
  facilityLinkTargets,
  featureLinksFromItems,
} from "@/features/resort-detail/facilityLinks";
import { SkiResortDetailView } from "@/features/resort-detail/SkiResortDetailView";
import { getHeldOperation } from "@/features/resort-detail/utils/operationView";
import { useResortLinkItems } from "@/features/resort-links/useResortLinkGroups";
import { cn } from "@/lib/utils";
import { AnimatedPanel } from "@/shared/components/AnimatedPanel";
import {
  collapseBottomSheets,
  type SheetSnap,
} from "@/shared/components/BottomSheet";
import type {
  MapSkiResort,
  NullableSkiResortDetail,
  SkiResortDetail,
} from "@/types/skiResorts";
import { useHomeCompare } from "../compareContext";
import { DesktopSearchPanel } from "../components/DesktopSearchPanel";
import {
  CompareAddButton,
  CompareTray,
  FloatingActions,
} from "../components/FloatingActions";
import { MobileResultsSheet } from "../components/MobileResultsSheet";
import {
  MOBILE_SEARCH_TOP_BAR_HEIGHT,
  MobileSearchTopBarShell,
} from "../components/MobileSearchTopBarShell";
import { SavedCompareButton } from "../components/SavedCompareButton";
import { SearchConditionBar } from "../components/SearchConditionBar";
import { SkiResortCompareView } from "../components/SkiResortCompareView";
import { useListLiftTicketResults } from "../hooks/useListLiftTicketResults";
import { useResortSort } from "../hooks/useResortSort";

// スマホの検索欄の下に置く条件チップの行（h-8 + pb-2）
const MOBILE_CONDITION_BAR_HEIGHT = "2.5rem";
// 下に浮くボタンの高さ（h-11）と上下の余白。一覧・詳細の下の余白に使う
const FLOATING_ACTIONS_SPACE = "4.5rem";

/** 地図の上で指がこれだけ動いたら、地図を動かし始めたとみなしてシートを畳む */
const MAP_GESTURE_SLOP = 6;

const expandedSchema = z.boolean();

type Props = {
  DynamicMap: ComponentType<JapanResortMapProps>;
  compareResortData: SkiResortDetail[];
  filteredResortIdSet: Set<string>;
  filteredResortIds: string[];
  filteredResorts: MapSkiResort[];
  filters: Filters;
  hasActiveFilters: boolean;
  hoveredResortId: string | null;
  initialResorts: MapSkiResort[];
  isCompareLoading: boolean;
  /** 比較が画面に出ているか（比較から詳細を開いている間は false） */
  isCompareOpen: boolean;
  /**
   * 比較から詳細を開いているか。比較は作り直さないよう、詳細の裏に隠して残す
   */
  isCompareBehindDetail: boolean;
  /** 比較のゲレンデで見えているスキー場。地図データを先に取る */
  onCompareMapResortsNeeded: (ids: string[]) => void;
  isFilterEditorOpen: boolean;
  isMobileFilterOverlayOpen: boolean;
  isPending: boolean;
  isSidePanelLayout: boolean;
  listSheetContentRef: RefObject<HTMLDivElement | null>;
  /** スマホの下シートの段。一覧と詳細で別々に持ち、詳細を閉じたら一覧は元の段に戻る */
  listSheetSnap: SheetSnap;
  detailSheetSnap: SheetSnap;
  mapInteractionMode: JapanResortMapProps["interactionMode"];
  mobileFilterOverlayRef: RefObject<HTMLDivElement | null>;
  mobileDraftFilteredResortCount: number;
  mobileDraftHasChanges: boolean;
  mobileDraftFilters: Filters;
  mobileSearchFilterBottomPadding: string;
  mobileSearchFilterScrollRef: RefObject<HTMLDivElement | null>;
  mobileSearchPanelInputRef: RefObject<HTMLInputElement | null>;
  restoreViewRequest: MapViewRestoreRequest | null;
  searchViewportBottomPaddingRatio: number;
  searchViewportRequestKey: number;
  selectedCompareIdSet: Set<string>;
  selectedCompareIds: string[];
  selectedElevationProfilePoint: ElevationProfileMapPoint | null;
  selectedFinalizedFeature: SelectedMapFeature | null;
  selectedResortData: NullableSkiResortDetail | null;
  selectedResortId: string | null;
  /** 詳細の取得待ちでも名前と所在地を出すための一覧側データ */
  selectedResortSummary: MapSkiResort | null;
  onCloseCompare: () => void;
  onClearCompare: () => void;
  onCloseDetail: () => void;
  onCloseMobileFilterOverlay: () => void;
  onFilterChange: (filters: Filters) => void;
  onMainPointerDownCapture: (event: ReactPointerEvent<HTMLElement>) => void;
  onMapViewChange: JapanResortMapProps["onViewChange"];
  onMobileFilterAreaPointerDown: (
    event: ReactPointerEvent<HTMLElement> | ReactTouchEvent<HTMLElement>,
  ) => void;
  onMobileFilterChange: (filters: Filters) => void;
  onMobileKeywordChange: (event: ReactChangeEvent<HTMLInputElement>) => void;
  onMobileKeywordClear: () => void;
  onMobileSearchButtonKeywordClear: () => void;
  onMobileSearchButtonPointerDown: (
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => void;
  onMobileSearchFilterInputBlur: () => void;
  onMobileSearchFilterInputFocus: () => void;
  onMobileSearchSubmit: (event: ReactFormEvent<HTMLElement>) => void;
  onMobileSearch: () => void;
  onOpenCompare: () => void;
  onCompareFavorites: () => void;
  onOpenMobileFilterOverlay: () => void;
  onSearch: () => void;
  onSelectResort: (id: string) => void;
  onSelectedFinalizedFeatureChange: NonNullable<
    JapanResortMapProps["onSelectedFinalizedFeatureChange"]
  >;
  onSelectedElevationProfilePointChange: (
    point: ElevationProfileMapPoint | null,
  ) => void;
  onSetFilterEditorOpen: (isOpen: boolean) => void;
  onSetHoveredResortId: (id: string | null) => void;
  onListSheetSnapChange: (snap: SheetSnap) => void;
  onDetailSheetSnapChange: (snap: SheetSnap) => void;
  onToggleCompare: (id: string, selected: boolean) => void;
  onUserMapInteraction: JapanResortMapProps["onUserMapInteraction"];
  onUserMapZoomInteraction: JapanResortMapProps["onUserMapZoomInteraction"];
};

export const HomeLayout = ({
  DynamicMap,
  compareResortData,
  filteredResortIdSet,
  filteredResortIds,
  filteredResorts,
  filters,
  hasActiveFilters,
  hoveredResortId,
  initialResorts,
  isCompareLoading,
  isCompareOpen,
  isCompareBehindDetail,
  onCompareMapResortsNeeded,
  isMobileFilterOverlayOpen,
  isPending,
  isSidePanelLayout,
  listSheetContentRef,
  listSheetSnap,
  detailSheetSnap,
  mapInteractionMode,
  restoreViewRequest,
  searchViewportBottomPaddingRatio,
  searchViewportRequestKey,
  selectedCompareIdSet,
  selectedCompareIds,
  selectedElevationProfilePoint,
  selectedFinalizedFeature,
  selectedResortData,
  selectedResortId,
  selectedResortSummary,
  onCloseCompare,
  onClearCompare,
  onCloseDetail,
  onFilterChange,
  onMainPointerDownCapture,
  onMapViewChange,
  onMobileSearchButtonKeywordClear,
  onOpenCompare,
  onCompareFavorites,
  onSearch,
  onSelectResort,
  onSelectedFinalizedFeatureChange,
  onSelectedElevationProfilePointChange,
  onSetHoveredResortId,
  onListSheetSnapChange,
  onDetailSheetSnapChange,
  onToggleCompare,
  onUserMapInteraction,
  onUserMapZoomInteraction,
}: Props) => {
  // 「〇〇も同時に表示」中は、組のスキー場をまとめた地図を出す
  const selectedMapData = useDisplayedResortMapData(selectedResortData ?? null);
  // 営業時間外の持ち越しを出しているスキー場だけ、何を表示しているかを知らせる
  useHeldOperationNotice(selectedResortData?.id ?? null, selectedMapData);
  // 施設で絞り込んでいるときは、その施設のページへすぐ飛べるようにする（見出しのチップと上からのお知らせ）
  // 一覧のデータにキッズパーク・スノーパークのページが無いとき（ページを返す前のデータAPI）は、
  // リンクのタブと同じリンクを読んで、そこから選ぶ
  const needsFacilityLinkLookup = Boolean(
    selectedResortSummary &&
      facilityLinkTargets(selectedResortSummary, filters.features).some(
        target =>
          !target.url && (target.id === "kidsPark" || target.id === "snowPark"),
      ),
  );
  const facilityLinkItems = useResortLinkItems(
    needsFacilityLinkLookup && selectedResortSummary
      ? [selectedResortSummary.id, ...selectedResortSummary.sourceResortIds]
      : null,
  );
  const facilityTargets = useMemo(
    () =>
      selectedResortSummary
        ? facilityLinkTargets(
            {
              ...selectedResortSummary,
              featureLinks: {
                ...(facilityLinkItems
                  ? featureLinksFromItems(facilityLinkItems)
                  : {}),
                ...selectedResortSummary.featureLinks,
              },
            },
            filters.features,
          )
        : [],
    [selectedResortSummary, filters.features, facilityLinkItems],
  );
  // 読み込み中はお知らせを待ち、届いたページもまとめて1回で知らせる
  useFacilityLinkNotice(
    selectedResortSummary?.id ?? null,
    needsFacilityLinkLookup && facilityLinkItems === null
      ? null
      : facilityTargets,
  );
  const showsOperationViewToggle = getHeldOperation(selectedMapData) !== null;
  const [composingResortId, setComposingResortId] = useState<string | null>(
    null,
  );
  useEffect(() => {
    const handle = (event: Event) => {
      const detail = (
        event as CustomEvent<{ resortId: string; active: boolean }>
      ).detail;
      if (!detail) return;
      setComposingResortId(current =>
        detail.active
          ? detail.resortId
          : current === detail.resortId
            ? null
            : current,
      );
    };
    // 現地レポートの投稿中と情報の修正中は、どちらも詳細パネルを入力画面に切り替える
    window.addEventListener(COMPOSE_STATE_EVENT, handle);
    window.addEventListener(CORRECTION_STATE_EVENT, handle);
    return () => {
      window.removeEventListener(COMPOSE_STATE_EVENT, handle);
      window.removeEventListener(CORRECTION_STATE_EVENT, handle);
    };
  }, []);
  // --- スマホの下シートと地図の連動 ----------------------------------------
  const isEditingDetail =
    Boolean(selectedResortId) && selectedResortId === composingResortId;
  // 「見る」画面: コース・リフトの詳細、投稿1件、地図で開いたライブカメラ1台
  // 「営業中のみ」はスキー場を開くたびにオフから始める（付けたまま移ってコースが出ないと思わせない）
  useEffect(() => {
    if (selectedResortId) resetShowOpenOnly();
  }, [selectedResortId]);
  const { open: openMapPosts } = useOpenCommunityMapPosts(selectedResortId);
  const openLiveCameraId = useOpenLiveCameraId(selectedResortId);
  const isViewingMapItem =
    Boolean(selectedResortId) &&
    (Boolean(selectedFinalizedFeature) ||
      Boolean(openMapPosts) ||
      Boolean(openLiveCameraId));
  const sheetControl = useRef({
    detailSheetSnap,
    isEditingDetail,
    isViewingMapItem,
    isSidePanelLayout,
    selectedResortId,
    onDetailSheetSnapChange,
    onUserMapInteraction,
  });
  sheetControl.current = {
    detailSheetSnap,
    isEditingDetail,
    isViewingMapItem,
    isSidePanelLayout,
    selectedResortId,
    onDetailSheetSnapChange,
    onUserMapInteraction,
  };
  // 地図を指で拡大縮小したら（ピンチ・ダブルタップ）、シートを見出しだけに畳んで
  // 地図を広く見せる。1本指で横に動かしただけでは畳まない。
  // 畳むのは「探す」画面（一覧・スキー場詳細のタブ）だけ。「見る」画面（コース・
  // リフトの詳細、投稿1件、ライブカメラ1台）と「書く」画面（投稿・修正の入力）では、地図と
  // シートの中身を見比べるので畳まない。
  // シートは React の更新を待たずにその場で動かす（collapseBottomSheets）。
  // 地図を動かしている最中に画面全体を描き直すと、シートの動き出しが遅れる
  const notifyUserMapInteraction = useCallback(() => {
    sheetControl.current.onUserMapInteraction?.();
  }, []);
  const handleUserMapZoomStart = useCallback(() => {
    const control = sheetControl.current;
    control.onUserMapInteraction?.();
    if (control.isSidePanelLayout) return;
    if (control.isEditingDetail || control.isViewingMapItem) return;
    collapseBottomSheets();
  }, []);
  // 2本の指が地図に乗ったとき（拡大縮小）に畳む。地図が拡大縮小を始めたと
  // 判定するのを待つと、指がかなり動いてから下がり始めるので、
  // 1本目から届くポインターイベントで見る。ダブルタップでの拡大は地図の
  // zoomstart（onUserMapZoomStart）で畳む。
  // 1本の指が少し動いたとき（移動）は、地図に触ったことだけを伝える
  const mapPointers = useRef(new Map<number, { x: number; y: number }>());
  const mapMoveNotified = useRef(false);
  const mapZoomHandled = useRef(false);
  const handleMapPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType !== "touch") return;
      const pointers = mapPointers.current;
      if (
        !(event.target instanceof Element) ||
        !event.target.closest(".maplibregl-canvas-container")
      ) {
        pointers.clear();
        return;
      }
      if (pointers.size === 0) {
        mapMoveNotified.current = false;
        mapZoomHandled.current = false;
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size < 2 || mapZoomHandled.current) return;
      mapZoomHandled.current = true;
      mapMoveNotified.current = true;
      handleUserMapZoomStart();
    },
    [handleUserMapZoomStart],
  );
  const handleMapPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (mapMoveNotified.current) return;
      const start = mapPointers.current.get(event.pointerId);
      if (!start) return;
      if (
        Math.hypot(event.clientX - start.x, event.clientY - start.y) <
        MAP_GESTURE_SLOP
      )
        return;
      mapMoveNotified.current = true;
      notifyUserMapInteraction();
    },
    [notifyUserMapInteraction],
  );
  const handleMapPointerEnd = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      mapPointers.current.delete(event.pointerId);
    },
    [],
  );
  // 全開のシートは地図を隠す。地図で見せるもの（投稿の場所、投稿する場所の指定）が
  // あるときは、中段へ下げて地図を出す
  const revealMapBehindDetail = useCallback(() => {
    const control = sheetControl.current;
    if (control.isSidePanelLayout || control.detailSheetSnap !== "full") return;
    control.onDetailSheetSnapChange("half");
  }, []);
  // コース・リフトを選んだら、地図で選んでも一覧で選んでも中段にする。
  // 上半分の地図に選んだ線、下半分にその詳細が出る。投稿・修正の入力中は動かさない
  const handleFeatureChange = useCallback(
    (feature: SelectedMapFeature | null) => {
      onSelectedFinalizedFeatureChange(feature);
      const control = sheetControl.current;
      if (!feature || control.isSidePanelLayout || control.isEditingDetail)
        return;
      if (control.detailSheetSnap !== "half")
        control.onDetailSheetSnapChange("half");
    },
    [onSelectedFinalizedFeatureChange],
  );
  useEffect(() => {
    const handleHighlight = (event: Event) => {
      const detail = (event as CustomEvent<{ highlight: unknown }>).detail;
      if (detail?.highlight) revealMapBehindDetail();
    };
    const handlePickMode = (event: Event) => {
      const detail = (event as CustomEvent<{ mode: unknown }>).detail;
      if (detail?.mode) revealMapBehindDetail();
    };
    // 投稿の入力中に、写真の位置情報から場所が入ったとき
    const handleFocusPoint = (event: Event) => {
      const detail = (event as CustomEvent<{ reveal?: boolean }>).detail;
      if (detail?.reveal !== false) revealMapBehindDetail();
    };
    window.addEventListener(MAP_HIGHLIGHT_EVENT, handleHighlight);
    window.addEventListener(MAP_PICK_MODE_EVENT, handlePickMode);
    window.addEventListener(MAP_FOCUS_POINT_EVENT, handleFocusPoint);
    return () => {
      window.removeEventListener(MAP_HIGHLIGHT_EVENT, handleHighlight);
      window.removeEventListener(MAP_PICK_MODE_EVENT, handlePickMode);
      window.removeEventListener(MAP_FOCUS_POINT_EVENT, handleFocusPoint);
    };
  }, [revealMapBehindDetail]);

  // デスクトップの詳細で、左の地図を画面いっぱいに広げているか
  const [isDesktopMapExpanded, setIsDesktopMapExpanded] = useScreenState(
    `rusutsu:panel:v1:${selectedResortId}:desktopExpanded`,
    expandedSchema,
    false,
  );
  const isDesktopDetailMapExpanded =
    isSidePanelLayout &&
    Boolean(selectedResortId) &&
    !isCompareOpen &&
    isDesktopMapExpanded;

  // 詳細を閉じたら全画面も畳む。比較を開いたときも同じ
  useEffect(() => {
    if (selectedResortId && !isCompareOpen) return;
    setIsDesktopMapExpanded(false);
  }, [isCompareOpen, selectedResortId, setIsDesktopMapExpanded]);

  useEffect(() => {
    if (!isDesktopDetailMapExpanded) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      // 選択中の Escape はコース選択の解除が先（地図側で処理する）
      if (event.key !== "Escape" || selectedFinalizedFeature) return;
      setIsDesktopMapExpanded(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    isDesktopDetailMapExpanded,
    selectedFinalizedFeature,
    setIsDesktopMapExpanded,
  ]);

  const liftTicketInput =
    filters.liftTicket ?? DEFAULT_LIFT_TICKET_SEARCH_INPUT;
  // 一覧・比較のモーダルで変えた料金の条件は、検索欄と同じ条件へ書き込む
  const changeLiftTicketInput = (liftTicket: LiftTicketSearchInput) =>
    onFilterChange({ ...filters, liftTicket });
  // 料金の条件（日付・人・レンタル・予算）を自分で変えたか。変えたときだけ地図にも料金を出す
  const isPriceActive =
    isLiftTicketFilterActive(liftTicketInput) ||
    hasNumericFilterValue(filters.maxPrice);
  const isHomeVisible = !selectedResortId && !isCompareOpen;
  // 一覧・地図のラベル・予算の絞り込みが同じ計算結果を使う。
  // 一覧は PC では右パネル、スマホでは下シートに常に出ているので、
  // 詳細・比較を開いている間だけ計算を止める
  const liftTicketResults = useListLiftTicketResults(
    filteredResorts,
    liftTicketInput,
    !isHomeVisible,
  );
  const maxPrice = filters.maxPrice;
  // 予算は料金の計算結果で絞る。料金が出ないスキー場は外す
  const visibleResorts = useMemo(() => {
    if (maxPrice == null || liftTicketResults.status !== "done") {
      return filteredResorts;
    }
    return filteredResorts.filter(resort => {
      const summary = resort.liftTicketResortId
        ? liftTicketResults.results[resort.liftTicketResortId]
        : null;
      return summary?.kind === "price" && summary.total <= maxPrice;
    });
  }, [filteredResorts, liftTicketResults, maxPrice]);
  const isBudgetApplied = visibleResorts !== filteredResorts;
  const visibleResortIds = useMemo(
    () =>
      isBudgetApplied
        ? visibleResorts.map(resort => resort.id)
        : filteredResortIds,
    [filteredResortIds, isBudgetApplied, visibleResorts],
  );
  const visibleResortIdSet = useMemo(
    () => (isBudgetApplied ? new Set(visibleResortIds) : filteredResortIdSet),
    [filteredResortIdSet, isBudgetApplied, visibleResortIds],
  );
  const resortPriceLabels = useMemo(() => {
    if (!isPriceActive || liftTicketResults.status !== "done") return undefined;
    const labels = new Map<string, string>();
    for (const resort of visibleResorts) {
      const summary = resort.liftTicketResortId
        ? liftTicketResults.results[resort.liftTicketResortId]
        : null;
      if (summary?.kind === "price") labels.set(resort.id, priceText(summary));
    }
    return labels;
  }, [isPriceActive, liftTicketResults, visibleResorts]);
  // 一覧の地図が標準か航空写真か。航空写真の上では、重ねるチップとボタンを白にする
  const { mapTileVariant } = usePersistentMapSettings("overview");
  // 比較中の地図はデスクトップの背景地図だけ。モバイルは比較タブの中で完結する
  const mapSearchResultResortIds = hasActiveFilters ? visibleResortIds : [];
  // スマホは、地図を画面いっぱいに出したまま、一覧と詳細を下シートで重ねる。
  // 比較だけは専用の全画面（比較タブ）で完結させるので、その間は地図を隠す
  const isMobileCompare = !isSidePanelLayout && isCompareOpen;
  const isMobileSearchScreen = !isSidePanelLayout && isMobileFilterOverlayOpen;
  // ホームの検索欄と条件チップ。詳細・比較では出さない
  const shouldShowMobileHomeChrome =
    !isSidePanelLayout &&
    !isMobileFilterOverlayOpen &&
    !isCompareOpen &&
    !selectedResortId;
  const shouldRenderMap =
    isSidePanelLayout || (!isMobileCompare && !isMobileSearchScreen);
  const mapProps: JapanResortMapProps = {
    resorts: initialResorts,
    filteredResortIdSet: visibleResortIdSet,
    isFilterActive: hasActiveFilters,
    resortLabelSuffixById: resortPriceLabels,
    // 条件なしで検索結果を閉じる時に、全スキー場へ fit して地図位置が動くのを防ぐ。
    searchResultResortIds: mapSearchResultResortIds,
    searchViewportRequestKey,
    searchViewportBottomPaddingRatio,
    selectedResortId,
    hoveredResortId,
    onSelectResort,
    interactionMode: mapInteractionMode,
    selectedCompareIdSet,
    onToggleCompare,
    onBoundsChange: () => undefined,
    onViewChange: onMapViewChange,
    onUserMapInteraction: notifyUserMapInteraction,
    onUserMapZoomStart: handleUserMapZoomStart,
    onUserMapZoomInteraction,
    restoreViewRequest,
    finalizedMapData: selectedMapData,
    linkedAreaControl:
      selectedResortData &&
      (showsOperationViewToggle ||
        (selectedResortData.simultaneousOptions?.length ?? 0) > 0) ? (
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <SimultaneousToggle
            resort={selectedResortData}
            onSelectResort={onSelectResort}
            size="inline"
          />
          <OperationViewToggle
            resortId={selectedResortData.id}
            mapData={selectedMapData}
          />
        </div>
      ) : undefined,
    selectedFinalizedFeature,
    onSelectedFinalizedFeatureChange: handleFeatureChange,
    selectedElevationProfilePoint,
    onSelectedElevationProfilePointChange,
    followsBottomSheet: !isSidePanelLayout,
    detailEditing: isEditingDetail,
  };
  // 隠している間は最後に表示した状態のまま止め、裏で地図を動かさない。
  // 一度も表示していない（URL から詳細を開いた）ときは全国の表示で作る。
  const visibleMapPropsRef = useRef<JapanResortMapProps | null>(null);
  if (shouldRenderMap) visibleMapPropsRef.current = mapProps;
  const mainMapProps: JapanResortMapProps = shouldRenderMap
    ? mapProps
    : (visibleMapPropsRef.current ?? {
        ...mapProps,
        selectedResortId: null,
        hoveredResortId: null,
        interactionMode: "default",
        finalizedMapData: null,
        linkedAreaControl: undefined,
        selectedFinalizedFeature: null,
        selectedElevationProfilePoint: null,
      });
  const [hasMainMap, setHasMainMap] = useState(shouldRenderMap);
  const renderMainMap = shouldRenderMap || hasMainMap;
  useEffect(() => {
    if (shouldRenderMap) setHasMainMap(true);
  }, [shouldRenderMap]);
  // URL から詳細を開いたときは、詳細の取得と圏外用の保存が終わってから
  // 全国地図を裏で作る。電波が弱いときに詳細の通信と取り合わないようにする。
  const isDetailReady =
    Boolean(selectedResortId) &&
    selectedResortData?.id === selectedResortId &&
    !isPending;
  useEffect(() => {
    if (hasMainMap || !isDetailReady || !selectedResortId) return;
    let disposed = false;
    let idle: number | undefined;
    void waitForDetailSaved(selectedResortId).then(() => {
      if (disposed) return;
      const create = () => {
        if (!disposed) setHasMainMap(true);
      };
      idle =
        typeof window.requestIdleCallback === "function"
          ? window.requestIdleCallback(create, { timeout: 3000 })
          : window.setTimeout(create, 500);
    });
    return () => {
      disposed = true;
      if (idle === undefined) return;
      if (typeof window.cancelIdleCallback === "function")
        window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
  }, [hasMainMap, isDetailReady, selectedResortId]);
  const { sortedResorts, controls: sortControls } =
    useResortSort(visibleResorts);
  const mobileSearchChromeHeight = `calc(${MOBILE_SEARCH_TOP_BAR_HEIGHT} + ${MOBILE_CONDITION_BAR_HEIGHT})`;
  // 比較リスト・お気に入りの比較から開いた詳細では「比較」を出さない。
  // お気に入りの比較から開いたときは、ハートも出さない（編集は比較画面で行う）
  const compareSourceKind = useHomeCompare()?.source.kind ?? "selection";
  const detailHeaderActions: DetailHeaderActions = {
    compare: !isCompareBehindDetail || compareSourceKind === "selection",
    favorite: !isCompareBehindDetail || compareSourceKind !== "favorites",
    floatingCompare: true,
  };
  const compareTray = (
    <CompareTray
      count={selectedCompareIds.length}
      onOpen={onOpenCompare}
      onClear={onClearCompare}
    />
  );
  // 詳細では右下に「＋比較」、左下に「N件を比較」を浮かせる。
  // 投稿・修正の入力中、コースやリフトを選んでいる間、地図を広げている間は出さない。
  // スマホで下シートを見出しだけに畳んでいる間も、見出しのボタンに重なるので出さない
  const isDetailFloatingVisible =
    Boolean(selectedResortId) &&
    !isCompareOpen &&
    !isMobileFilterOverlayOpen &&
    selectedResortId !== composingResortId &&
    !selectedFinalizedFeature &&
    !isDesktopDetailMapExpanded &&
    (isSidePanelLayout || detailSheetSnap !== "peek") &&
    (detailHeaderActions.compare || selectedCompareIds.length > 0);
  // 下シートが無い画面（PC・スマホの比較）では、地図のボタンを持ち上げない
  const hasMobileSheet = !isSidePanelLayout && shouldRenderMap;
  useEffect(() => {
    if (!hasMobileSheet) setMapSheetInset(0, true);
  }, [hasMobileSheet]);
  const isMobileListSheetHidden =
    Boolean(selectedResortId) || isCompareOpen || isCompareBehindDetail;
  const hasCompareSelection = selectedCompareIds.length > 0;
  const detailResortName =
    selectedResortData?.nameJa ?? selectedResortSummary?.nameJa ?? "";
  // PCの詳細パネルは <main> の外（body 直下）に出るので、浮かせるボタンも body 直下に出し、
  // 下の余白の高さも <html> に持たせて、どちらの詳細からも読めるようにする
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => setIsMounted(true), []);
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(
      "--floating-actions-space",
      isDetailFloatingVisible ? FLOATING_ACTIONS_SPACE : "0px",
    );
    return () => {
      root.style.removeProperty("--floating-actions-space");
    };
  }, [isDetailFloatingVisible]);

  const detailView = selectedResortId && (
    <SkiResortDetailView
      resortData={selectedResortData}
      resortSummary={selectedResortSummary}
      isLoading={isPending}
      isCompareSelected={selectedCompareIdSet.has(selectedResortId)}
      onToggleCompare={onToggleCompare}
      selectedFinalizedFeature={selectedFinalizedFeature}
      selectedElevationProfilePoint={selectedElevationProfilePoint}
      onSelectedFinalizedFeatureChange={handleFeatureChange}
      onSelectedElevationProfilePointChange={
        onSelectedElevationProfilePointChange
      }
      onClose={onCloseDetail}
      onSelectResort={onSelectResort}
      mobileSheetSnap={detailSheetSnap}
      onMobileSheetSnapChange={onDetailSheetSnapChange}
      isDesktopMapExpanded={isDesktopDetailMapExpanded}
      liftTicketInput={filters.liftTicket ?? undefined}
      facilityTargets={facilityTargets}
    />
  );

  return (
    <DetailHeaderActionsContext.Provider value={detailHeaderActions}>
      {/* ライブカメラのプレーヤー。カメラのタブと「地点を表示」の画面の間で使い回す */}
      <LiveCameraPlayerPool />
      <main
        onPointerDownCapture={onMainPointerDownCapture}
        className="fixed inset-0 min-h-0 w-screen overflow-hidden flex flex-col md:flex-row bg-gray-100"
      >
        <div
          className={cn(
            "relative flex h-full w-full flex-col bg-white",
            // 詳細で地図を広げているときは、検索パネルと詳細パネルの上に出す
            isDesktopDetailMapExpanded && "md:fixed md:inset-0 md:z-[400]",
          )}
        >
          {/*
          スマホのホームでは検索欄と条件のチップを地図に重ねる。
          詳細・比較画面ではこの検索用の操作を出さない。
        */}
          {shouldShowMobileHomeChrome && (
            <div
              data-map-top-controls="true"
              className="pointer-events-none fixed top-0 right-0 left-0 z-[150] hide-desktop flex-col"
            >
              <MobileSearchHeader
                keyword={filters.keyword}
                onKeywordChange={keyword =>
                  onFilterChange({ ...filters, keyword })
                }
                onKeywordClear={onMobileSearchButtonKeywordClear}
                onSubmit={onSearch}
                onCompareFavorites={onCompareFavorites}
              />
              <SearchConditionBar
                className="mx-4 pb-2"
                floating
                light={mapTileVariant === "photo"}
                filters={filters}
                resorts={initialResorts}
                resultCount={sortedResorts.length}
                onFilterChange={onFilterChange}
                onCommit={onSearch}
              />
            </div>
          )}
          {!isSidePanelLayout && Boolean(selectedResortId) && (
            // 詳細の地図は画面の上端まで出る。ステータスバーの下に
            // コース・リフトが潜らないよう、寄せるときの余白として読ませる
            <div
              data-map-top-controls="true"
              aria-hidden="true"
              className="pointer-events-none fixed inset-x-0 top-0 h-[env(safe-area-inset-top,0px)]"
            />
          )}
          {/* 地図は検索欄の背後まで、画面いっぱいに描画する。 */}
          <div
            className="relative min-h-0 flex-1"
            style={
              isSidePanelLayout
                ? undefined
                : ({
                    // 地図の上端のボタン（現在地・リセット）を、検索欄や
                    // ステータスバーの下へ逃がす
                    "--mobile-map-top-offset": shouldShowMobileHomeChrome
                      ? mobileSearchChromeHeight
                      : "env(safe-area-inset-top, 0px)",
                  } as CSSProperties)
            }
          >
            {isSidePanelLayout &&
              Boolean(selectedResortId) &&
              !isCompareOpen && (
                <Button
                  type="button"
                  aria-label={
                    isDesktopMapExpanded ? "地図を元に戻す" : "地図を拡大"
                  }
                  onClick={() => setIsDesktopMapExpanded(current => !current)}
                  className="absolute top-3 left-3 z-[90] h-10 w-10 min-w-10 rounded-md border border-gray-200 bg-white p-0 text-gray-700 shadow-sm hover:bg-gray-50 hover:text-gray-900 focus-visible:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/10"
                >
                  {isDesktopMapExpanded ? (
                    <Minimize2 size={17} strokeWidth={2.5} />
                  ) : (
                    <Maximize2 size={17} strokeWidth={2.5} />
                  )}
                </Button>
              )}
            {renderMainMap && (
              // スマホで比較を開いている間も地図は破棄せず隠す。
              // 閉じたときに地図を作り直さず、前の画面をすぐ出すため。
              <div
                className={
                  shouldRenderMap
                    ? "absolute inset-0"
                    : "invisible pointer-events-none absolute inset-0"
                }
                aria-hidden={!shouldRenderMap}
                inert={!shouldRenderMap}
                // 地図が「動き始めた」と判定するのを待つと、指がかなり動いてから
                // シートが下がり始める。指の動きを自分で見て、すぐ畳み始める
                onPointerDownCapture={handleMapPointerDown}
                onPointerMoveCapture={handleMapPointerMove}
                onPointerUpCapture={handleMapPointerEnd}
                onPointerCancelCapture={handleMapPointerEnd}
              >
                <DynamicMap {...mainMapProps} />
              </div>
            )}
            {!isSidePanelLayout && (isCompareOpen || isCompareBehindDetail) && (
              // スマホの比較は全画面。比較から詳細を開いている間も破棄せず隠し、
              // 詳細を閉じたときにタブ・スクロール・地図をそのまま出す
              <div
                className={cn(
                  "absolute inset-0 z-[310] bg-white",
                  isCompareBehindDetail && "invisible pointer-events-none",
                )}
                aria-hidden={isCompareBehindDetail}
                inert={isCompareBehindDetail}
              >
                <SkiResortCompareView
                  resorts={compareResortData}
                  isLoading={isCompareLoading}
                  onMapResortsNeeded={onCompareMapResortsNeeded}
                  liftTicketInput={liftTicketInput}
                  onLiftTicketInputChange={changeLiftTicketInput}
                  onClose={onCloseCompare}
                  presentation="inline"
                  canScrollContent
                  DynamicMap={DynamicMap}
                  mapResorts={initialResorts}
                  onSelectResort={onSelectResort}
                />
              </div>
            )}
          </div>
          {!isSidePanelLayout && !isMobileSearchScreen && (
            // スマホのホームの一覧。詳細・比較の間も破棄せず隠し、閉じたときに
            // 地方・都道府県の開閉とスクロール位置をそのまま出す
            <MobileResultsSheet
              snap={listSheetSnap}
              onSnapChange={onListSheetSnapChange}
              top={mobileSearchChromeHeight}
              hidden={isMobileListSheetHidden}
              above={
                // 畳んでいる間は、見出しの行に重ならないようシートのすぐ上に出す
                listSheetSnap === "peek" && hasCompareSelection ? (
                  <FloatingActions className="pb-2" left={compareTray} />
                ) : undefined
              }
              contentRef={listSheetContentRef}
              filteredResorts={sortedResorts}
              sortControls={sortControls}
              selectedCompareIdSet={selectedCompareIdSet}
              liftTicketInput={liftTicketInput}
              featureLines={{
                yukiMagi: filters.yukiMagi,
                evCharger: filters.evCharger,
                features: filters.features,
              }}
              liftTicketResults={liftTicketResults}
              onLiftTicketInputChange={changeLiftTicketInput}
              onHoverResortChange={onSetHoveredResortId}
              onSelectResort={onSelectResort}
              onToggleCompare={onToggleCompare}
            />
          )}
          {/*
          スマホのホームは、1件以上選んだときだけ左下に「N件を比較」を出す。
          一覧を広げている間は画面の下端（一覧の上）に浮かせる。
        */}
          {shouldShowMobileHomeChrome &&
            listSheetSnap !== "peek" &&
            hasCompareSelection && (
              <FloatingActions
                className="fixed inset-x-0 bottom-0 z-[320] md:hidden"
                left={compareTray}
              />
            )}
        </div>

        {/*
          スキー場選択中は右側を詳細パネルが占有するため、リスト（検索パネル）は
          非表示にして「複数の右メニューが同時に存在する」状態を防ぐ。
          詳細を閉じるとリストが元に戻る（状態は保持される）。
        */}
        {!selectedResortId && (
          <DesktopSearchPanel
            showAccount={!isCompareOpen}
            filters={filters}
            resorts={initialResorts}
            filteredResorts={sortedResorts}
            sortControls={sortControls}
            selectedCompareIdSet={selectedCompareIdSet}
            liftTicketResults={liftTicketResults}
            floatingActions={
              <FloatingActions
                className="absolute inset-x-0 bottom-0 z-10"
                left={compareTray}
              />
            }
            onFilterChange={onFilterChange}
            onCompareFavorites={onCompareFavorites}
            onSearch={onSearch}
            onSelectResort={onSelectResort}
            onToggleCompare={onToggleCompare}
            onHoverResortChange={onSetHoveredResortId}
          />
        )}

        {isSidePanelLayout ? (
          <AnimatedPanel
            visible={Boolean(selectedResortId)}
            rootClassName={cn(
              "fixed inset-0 md:flex pointer-events-none",
              // 全画面地図のときは、その上に選択中のコースを重ねる
              isDesktopDetailMapExpanded ? "z-[420]" : "z-[60]",
            )}
          >
            {detailView}
          </AnimatedPanel>
        ) : (
          // スマホの詳細は下シート。transform を持つ枠の中に入れると
          // 画面基準の固定配置が崩れるので、枠の外に置く
          detailView
        )}

        {isDetailFloatingVisible &&
          selectedResortId &&
          isMounted &&
          createPortal(
            <FloatingActions
              className="fixed inset-x-0 bottom-0 z-[430] md:left-auto md:w-[var(--desktop-detail-panel-width)]"
              left={compareTray}
              right={
                detailHeaderActions.compare && (
                  <CompareAddButton
                    isSelected={selectedCompareIdSet.has(selectedResortId)}
                    resortName={detailResortName}
                    onToggle={() =>
                      onToggleCompare(
                        selectedResortId,
                        !selectedCompareIdSet.has(selectedResortId),
                      )
                    }
                  />
                )
              }
            />,
            document.body,
          )}

        {(isCompareOpen || isCompareBehindDetail) && isSidePanelLayout && (
          <SkiResortCompareView
            hidden={isCompareBehindDetail}
            resorts={compareResortData}
            isLoading={isCompareLoading}
            liftTicketInput={liftTicketInput}
            onLiftTicketInputChange={changeLiftTicketInput}
            onClose={onCloseCompare}
            DynamicMap={DynamicMap}
            mapResorts={initialResorts}
            onSelectResort={onSelectResort}
            onMapResortsNeeded={onCompareMapResortsNeeded}
          />
        )}
      </main>
    </DetailHeaderActionsContext.Provider>
  );
};

type MobileSearchHeaderProps = {
  keyword: string;
  onKeywordChange: (keyword: string) => void;
  onKeywordClear: () => void;
  onSubmit: () => void;
  onCompareFavorites: () => void;
};

/**
 * スマホの検索欄。別の画面を重ねず、地図・リストの上でそのまま名前を入力する。
 * 入力はその場で一覧と地図に反映し、Enter で地図を結果に寄せる。
 */
const MobileSearchHeader = ({
  keyword,
  onKeywordChange,
  onKeywordClear,
  onSubmit,
  onCompareFavorites,
}: MobileSearchHeaderProps) => (
  <MobileSearchTopBarShell
    floating
    showAccount
    // 検索欄の右は、保存したもの（お気に入り・比較リスト）の入口
    action={<SavedCompareButton onCompareFavorites={onCompareFavorites} />}
    onSubmit={event => {
      event.currentTarget.querySelector("input")?.blur();
      onSubmit();
    }}
  >
    <div className="relative h-12 min-w-0 overflow-hidden rounded-full border border-gray-200 bg-white shadow-[0_10px_30px_rgba(15,23,42,0.12)]">
      <Search
        size={18}
        className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        aria-label="スキー場を検索"
        type="text"
        name="keyword"
        enterKeyHint="search"
        autoComplete="off"
        placeholder="名前で検索"
        value={keyword}
        // 16px 未満だと iOS が入力時に画面を拡大する
        className={cn(
          "h-12 w-full rounded-full border-0 bg-transparent pl-8 text-base font-medium text-foreground shadow-none focus-visible:ring-0",
          keyword ? "pr-11" : "pr-2",
        )}
        onChange={event => onKeywordChange(event.target.value)}
      />
      {keyword && (
        <Button
          type="button"
          variant="ghost"
          aria-label="検索キーワードをクリア"
          className="absolute inset-y-0 right-2 my-auto h-8 w-8 min-w-8 rounded-full p-0 text-gray-600 shadow-none hover:bg-gray-50"
          onClick={onKeywordClear}
        >
          <X size={16} strokeWidth={2.5} />
        </Button>
      )}
    </div>
  </MobileSearchTopBarShell>
);
