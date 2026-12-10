"use client";

import type {
  GeoJSONSource,
  MapLayerMouseEvent,
  MapMouseEvent,
} from "maplibre-gl";
import { Marker } from "maplibre-gl";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import {
  createConnectedCourseElevationProfile,
  createLiftElevationProfile,
} from "@/features/resort-detail/utils/detailMetrics";
import { cn } from "@/lib/utils";
import { usePersistentMapSettings } from "./hooks/usePersistentMapSettings";
import {
  getOpenOnlyUnknownNotice,
  hasCourseOperatingData,
  hasLiftOperatingData,
  type MapDisplaySettings,
} from "./utils/mapDisplaySettings";
import {
  getMapSheetInset,
  getMapSheetLift,
  subscribeMapSheetInset,
} from "./utils/mapSheetInset";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  CommunityMapControls,
  CommunityMapFilters,
  CommunityMapOverlay,
  communityMarkElement,
} from "@/features/community/CommunityMapOverlay";
import { composePhotoMarkerElement } from "@/features/community/composePhotoMarker";
import {
  COMPOSE_STATE_EVENT,
  type CommunityMapHighlight,
  type ComposeMapPhoto,
  getCommunityMapState,
  MAP_COMPOSE_PHOTOS_EVENT,
  MAP_FOCUS_POINT_EVENT,
  MAP_HIGHLIGHT_EVENT,
  MAP_PICK_MODE_EVENT,
  MAP_POINT_EVENT,
  selectCommunityComposePhoto,
  selectCommunityMapTarget,
} from "@/features/community/composerEvents";
import { nearestCourseId } from "@/features/community/location";
import {
  useCommunityMapLayer,
  useOpenCommunityMapPosts,
} from "@/features/community/mapPostStore";
import { LiveCameraMapOverlay } from "@/features/live-cameras/LiveCameraMapOverlay";
import { useOpenLiveCameraId } from "@/features/live-cameras/openCameraStore";
import { FinalizedMapToolbar } from "./components/FinalizedMapToolbar";
import { MapCourseStatusControl } from "./components/MapCourseStatusControl";
import { MapErrorBoundary } from "./components/MapErrorBoundary";
import { MapSettingsDialog } from "./components/MapSettingsDialog";
import {
  COARSE_POINTER_MEDIA_QUERY,
  DESKTOP_INITIAL_ZOOM,
  DESKTOP_LABEL_ADVANCED_LAYOUT_ZOOM,
  DESKTOP_LABEL_SHOW_ZOOM,
  FINALIZED_RESORT_LABEL_HIDE_MIN_ZOOM,
  MAP_BOTTOM_TOOLBAR_ATTRIBUTE,
  MAP_TOP_CONTROLS_ATTRIBUTE,
  MOBILE_INITIAL_ZOOM,
  MOBILE_LABEL_ADVANCED_LAYOUT_ZOOM,
  MOBILE_LABEL_SHOW_ZOOM,
  MOBILE_MAP_MEDIA_QUERY,
} from "./constants";
import { useDetailPanelRightOverlap } from "./hooks/useDetailPanelRightOverlap";
import { useFinalizedMapFeatures } from "./hooks/useFinalizedMapFeatures";
import { useJapanMapLabelLayout } from "./hooks/useJapanMapLabelLayout";
import { useResortAliases } from "./hooks/useResortAliases";
import { BASE_RASTER_LAYER_ID, getRasterTone } from "./maplibre/baseStyle";
import {
  applyFinalizedStyleState,
  FINALIZED_LAYER,
  FINALIZED_SOURCE,
  type FinalizedStyleState,
} from "./maplibre/finalizedLayers";
import { MapAttributionSlot } from "./maplibre/MapAttributionSlot";
import { MapLibreControls } from "./maplibre/MapLibreControls";
import { MapLibreResortActionPopup } from "./maplibre/MapLibreResortActionPopup";
import { MapLocationControl } from "./maplibre/MapLocationControl";
import { MapScaleSlot } from "./maplibre/MapScaleSlot";
import {
  applyResortPointTileVariant,
  RESORT_POINT_LAYER,
} from "./maplibre/resortPointLayers";
import {
  buildCourseCollection,
  buildCourseOutlineCollection,
  buildLiftCollection,
  buildLiftStationCollection,
} from "./maplibre/sources";
import { useElevationProfileMarker } from "./maplibre/useElevationProfileMarker";
import { useLiftAnimation } from "./maplibre/useLiftAnimation";
import { useLineLabelMarkers } from "./maplibre/useLineLabelMarkers";
import { useMapLibreMap } from "./maplibre/useMapLibreMap";
import { useMapRecovery } from "./maplibre/useMapRecovery";
import {
  useResortViewport,
  useRestoreViewport,
  useSearchViewport,
  useSelectedFeatureViewport,
} from "./maplibre/useMapViewport";
import { useResortMarkers } from "./maplibre/useResortMarkers";
import {
  getCoordinateBounds,
  getDetailPanelOverlapRightWidth,
  type ViewportMotion,
} from "./maplibre/viewport";
import { useMapSession } from "./session/MapSessionProvider";
import {
  mapSessionKey,
  mapSessionSchema,
  readStorage,
  writeStorage,
} from "./session/storage";
import type {
  CourseColorMode,
  JapanResortMapProps,
  MapProjection,
  MapTileVariant,
  SelectedMapFeature,
} from "./types";
import {
  publishDetailCourseStatus,
  subscribeDetailCourseStatusRequests,
} from "./utils/detailCourseStatusFilter";
import { getResortDisplayName } from "./utils/resortLabels";
import {
  getResortPriority,
  getResortPriorityRank,
} from "./utils/resortMarkerPriority";

/** 「営業中のみ」で絞り込めない種類を知らせるお知らせ。押し直しても1枚にまとめる */
const OPEN_ONLY_NOTICE_ID = "map-open-only-unknown";

export const MapLibreResortMap = memo(function MapLibreResortMap(
  props: JapanResortMapProps,
) {
  const [generation, setGeneration] = useState(0);
  const automaticRecoveries = useRef(0);
  const autoRecover = useCallback(() => {
    if (automaticRecoveries.current >= 1) return false;
    automaticRecoveries.current++;
    setGeneration(value => value + 1);
    return true;
  }, []);
  const recover = useCallback(() => setGeneration(value => value + 1), []);
  return (
    // スキー場を選び直しても key を変えない。key に選択中のスキー場を混ぜると
    // 地図インスタンスが作り直され、生成時の既定位置（日本全体）から
    // 選んだスキー場へ寄り直す動きになってしまう。今見ている位置から
    // そのまま寄せるため、地図は作り直さず表示範囲の調整だけで動かす。
    // 作り直すのは地図の再表示（generation の更新）のときだけ。
    <MapErrorBoundary key={generation} onRetry={recover}>
      <MapLibreResortMapContent
        key={generation}
        {...props}
        onRecover={recover}
        onAutoRecover={autoRecover}
      />
    </MapErrorBoundary>
  );
});

/** スキー場を開いた地図で、保存済みの位置として使う最小のズーム */
const MIN_RESTORED_DETAIL_ZOOM = 9;
/** 写真の位置へ寄せた直後、コースの自動選択で動いても寄せ直す時間 */
const COMMUNITY_FOCUS_HOLD_MS = 2000;

function MapLibreResortMapContent({
  onMapReady,
  onCommunityPointPick,
  communityPoint,
  communityEntries,
  onRecover,
  onAutoRecover,
  resorts,
  filteredResortIdSet,
  isFilterActive = false,
  resortLabelSuffixById,
  searchResultResortIds = [],
  searchViewportRequestKey = 0,
  searchViewportBottomPaddingRatio = 0,
  selectedResortId,
  selectedViewportBottomPaddingRatio = 0,
  hoveredResortId = null,
  onSelectResort,
  interactionMode = "default",
  selectedCompareIdSet,
  onToggleCompare,
  onBoundsChange,
  onViewChange,
  onUserMapInteraction,
  onUserMapZoomStart,
  onUserMapZoomInteraction,
  detailEditing = false,
  restoreViewRequest = null,
  finalizedMapData = null,
  mapPresentation = "default",
  initialViewport = null,
  showMapToolbar = true,
  showMapOpenOnlyControl = showMapToolbar,
  showLocationControl = true,
  followsBottomSheet = false,
  mapTopControls,
  linkedAreaControl,
  mapStatusFilterShared = false,
  showContextLabels = false,
  embedded = false,
  compactControls = false,
  mapTileVariant: controlledMapTileVariant,
  onMapTileVariantChange,
  courseColorMode: controlledCourseColorMode,
  onCourseColorModeChange,
  mapDisplaySettings: controlledMapDisplaySettings,
  onMapDisplaySettingsChange,
  showOpenOnly: controlledShowOpenOnly,
  onShowOpenOnlyChange,
  detailViewportMode = "finalized",
  detailViewportResetKey = 0,
  selectedFinalizedFeature: controlledSelectedFinalizedFeature,
  onSelectedFinalizedFeatureChange,
  selectedElevationProfilePoint = null,
  onSelectedElevationProfilePointChange,
}: JapanResortMapProps & {
  onRecover: () => void;
  onAutoRecover: () => boolean;
}) {
  // 埋め込みの地図は、同じスキー場の拡大地図と表示位置を共有しない
  const sessionEnabled = useMapSession() !== null && !embedded;
  const storageKey = `${mapSessionKey(selectedResortId)}${mapPresentation === "expanded" ? ":expanded" : ""}`;
  const [communityPointMode, setCommunityPointMode] = useState(false);
  const [communityComposeActive, setCommunityComposeActive] = useState(false);
  const suppressCommunityClick = useRef(false);
  const suppressCommunityClickTimer = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const [pickedCommunityPoint, setPickedCommunityPoint] = useState<
    [number, number] | null
  >(null);
  // 投稿の入力中の写真（場所の決まったもの）。丸い写真の印で並べる
  const [composePhotos, setComposePhotos] = useState<ComposeMapPhoto[]>([]);
  // seq: 投稿を押すたびに増やし、同じコース・リフトの投稿でも寄せ直す
  const [communityHighlight, setCommunityHighlight] = useState<
    (CommunityMapHighlight & { seq: number }) | null
  >(null);
  // 投稿の入力中に自動で入った場所（写真の位置情報）。地図の真ん中に出す
  const [communityFocus, setCommunityFocus] = useState<{
    point: [number, number];
    /** 何枚かの写真の場所。2か所以上なら、全部が入る範囲を出す */
    points?: [number, number][];
    at: number;
  } | null>(null);
  useEffect(() => {
    const state = getCommunityMapState(selectedResortId);
    setCommunityPointMode(state.mode === "POINT");
    setPickedCommunityPoint(state.point);
    setComposePhotos(state.photos);
    setCommunityHighlight(null);
    const handle = (event: Event) => {
      const detail = (
        event as CustomEvent<{ resortId: string; mode: "POINT" | null }>
      ).detail;
      if (detail?.resortId !== selectedResortId) return;
      const enabled = detail.mode === "POINT";
      setCommunityPointMode(enabled);
      if (!enabled) setPickedCommunityPoint(null);
    };
    window.addEventListener(MAP_PICK_MODE_EVENT, handle);
    const point = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          resortId: string;
          point: [number, number] | null;
        }>
      ).detail;
      if (detail?.resortId === selectedResortId)
        setPickedCommunityPoint(detail.point);
    };
    window.addEventListener(MAP_POINT_EVENT, point);
    const photos = (event: Event) => {
      const detail = (
        event as CustomEvent<{ resortId: string; photos: ComposeMapPhoto[] }>
      ).detail;
      if (detail?.resortId === selectedResortId)
        setComposePhotos(detail.photos);
    };
    window.addEventListener(MAP_COMPOSE_PHOTOS_EVENT, photos);
    const highlight = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          resortId: string;
          highlight: CommunityMapHighlight | null;
        }>
      ).detail;
      if (detail?.resortId === selectedResortId)
        setCommunityHighlight(current =>
          detail.highlight
            ? { ...detail.highlight, seq: (current?.seq ?? 0) + 1 }
            : null,
        );
    };
    window.addEventListener(MAP_HIGHLIGHT_EVENT, highlight);
    const focusPoint = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          resortId: string;
          point: [number, number];
          points?: [number, number][];
        }>
      ).detail;
      if (detail?.resortId === selectedResortId)
        setCommunityFocus({
          point: detail.point,
          points: detail.points,
          at: performance.now(),
        });
    };
    window.addEventListener(MAP_FOCUS_POINT_EVENT, focusPoint);
    return () => {
      window.removeEventListener(MAP_PICK_MODE_EVENT, handle);
      window.removeEventListener(MAP_POINT_EVENT, point);
      window.removeEventListener(MAP_COMPOSE_PHOTOS_EVENT, photos);
      window.removeEventListener(MAP_HIGHLIGHT_EVENT, highlight);
      window.removeEventListener(MAP_FOCUS_POINT_EVENT, focusPoint);
    };
  }, [selectedResortId]);
  useEffect(() => {
    setCommunityComposeActive(getCommunityMapState(selectedResortId).active);
    const handle = (event: Event) => {
      const detail = (
        event as CustomEvent<{ resortId: string; active: boolean }>
      ).detail;
      if (detail?.resortId !== selectedResortId) return;
      setCommunityComposeActive(detail.active);
      if (!detail.active) {
        setPickedCommunityPoint(null);
        setComposePhotos([]);
        suppressCommunityClick.current = false;
        if (suppressCommunityClickTimer.current) {
          clearTimeout(suppressCommunityClickTimer.current);
          suppressCommunityClickTimer.current = null;
        }
      }
    };
    window.addEventListener(COMPOSE_STATE_EVENT, handle);
    return () => window.removeEventListener(COMPOSE_STATE_EVENT, handle);
  }, [selectedResortId]);
  useEffect(
    () => () => {
      if (suppressCommunityClickTimer.current)
        clearTimeout(suppressCommunityClickTimer.current);
    },
    [],
  );
  // プレビュー地図（拡大していない小さい地図）は常に同じ見え方（北が上・
  // スキー場全体が入る大きさ）にしたいので、保存された表示位置は読まない。
  const [savedMap] = useState(() => {
    const saved =
      sessionEnabled &&
      interactionMode !== "compare" &&
      mapPresentation !== "preview"
        ? readStorage(storageKey, mapSessionSchema)
        : null;
    // スキー場を開いているのに全国が見えるほど引いた位置は、寄せる前に保存された
    // ものなので使わない（使うと、コースが見えない全国表示のまま復元される）
    return interactionMode === "detail" &&
      saved?.viewport &&
      saved.viewport.zoom < MIN_RESTORED_DETAIL_ZOOM
      ? null
      : saved;
  });
  // この地図の位置を、いまの保存先（スキー場ごと）に保存してよいか。
  // スキー場を選んだ直後は、コースが届いて寄せ終わるまで保存しない
  const canSaveViewportRef = useRef(true);
  const initialSelectionKey = useRef(
    JSON.stringify(controlledSelectedFinalizedFeature ?? null),
  );
  const initialResetKey = useRef(detailViewportResetKey);
  // この地図（特にデスクトップの常設地図）は、スキー場を選び直しても
  // アンマウントされない。savedMap は最初にマウントしたときの
  // スナップショットのままなので、別のスキー場を選んだのに古い保存位置
  // （例: 概観地図で見ていた別の場所）を「維持すべき位置」として使ってしまうと、
  // 選び直したスキー場が真ん中に表示されなくなる。選択中のスキー場が
  // 変わった直後だけは、保存位置より選び直しの再フィットを優先する。
  const initialResortId = useRef(selectedResortId);
  const hasSelectedResortChanged = initialResortId.current !== selectedResortId;
  const preserveViewport =
    !hasSelectedResortChanged &&
    Boolean(savedMap?.viewport) &&
    initialSelectionKey.current ===
      JSON.stringify(controlledSelectedFinalizedFeature ?? null) &&
    initialResetKey.current === detailViewportResetKey;
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const skipCompareRecenterRef = useRef(false);
  const isPreviewMap = mapPresentation === "preview";
  const isDetailMap = interactionMode === "detail";
  const resortAliasById = useResortAliases(resorts);
  // 料金の条件を変えているあいだは、名前の後ろに料金を添える（例: ルスツ ¥9,300）。
  // ラベルの幅の計算にも同じ文字を使う
  const displayNameById = useMemo(() => {
    if (!resortLabelSuffixById || resortLabelSuffixById.size === 0) {
      return resortAliasById;
    }
    const names = new Map(resortAliasById);
    for (const [id, suffix] of resortLabelSuffixById) {
      const name = names.get(id);
      if (name) names.set(id, `${name} ${suffix}`);
    }
    return names;
  }, [resortAliasById, resortLabelSuffixById]);

  const [isMobile, setIsMobile] = useState(() =>
    typeof window === "undefined"
      ? true
      : window.matchMedia(MOBILE_MAP_MEDIA_QUERY).matches,
  );
  // スマホの全画面の地図は、下シートの上端にボタン類を合わせ、シートを避けて寄せる
  const followsSheet = followsBottomSheet && isMobile;
  const getSheetInset = useCallback(
    () => (followsSheet ? getMapSheetInset() : 0),
    [followsSheet],
  );
  const controlsRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    if (!followsSheet) {
      controls.style.removeProperty("--map-sheet-lift");
      controls.style.removeProperty("--map-sheet-lift-duration");
      return;
    }
    // 指で動かしている間は毎フレーム呼ばれる。ボタン類の枠だけに書き、
    // 地図の中の名前ラベルなどへは伝えない
    const apply = (lift: number, animate: boolean) => {
      controls.style.setProperty("--map-sheet-lift", `${lift}px`);
      controls.style.setProperty(
        "--map-sheet-lift-duration",
        animate ? "300ms" : "0s",
      );
    };
    apply(getMapSheetLift(), false);
    return subscribeMapSheetInset(apply);
  }, [followsSheet]);
  const [isCoarsePointer, setIsCoarsePointer] = useState(() =>
    typeof window === "undefined"
      ? true
      : window.matchMedia(COARSE_POINTER_MEDIA_QUERY).matches,
  );
  // 呼び出し側が投稿を渡したときは、期間で取得する投稿の代わりにそれだけを出す
  const hasFixedCommunityEntries = communityEntries !== undefined;
  const communityLayer = useCommunityMapLayer(
    selectedResortId,
    !embedded && interactionMode !== "compare" && !hasFixedCommunityEntries,
  );
  const showCommunityPosts = hasFixedCommunityEntries || communityLayer.enabled;
  // 地図の印で投稿を開いている間は、滑走日・表示項目の欄を出さない
  const { open: openCommunityPosts } =
    useOpenCommunityMapPosts(selectedResortId);
  const openLiveCameraId = useOpenLiveCameraId(selectedResortId);
  const communityPosts = useMemo(
    () =>
      communityEntries ??
      communityLayer.entries.filter(post =>
        communityLayer.kinds.includes(post.kind),
      ),
    [communityEntries, communityLayer.entries, communityLayer.kinds],
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  // スキー場やコースへ寄せるときの動かし方。PC は引いてから寄る。スマホは目的地へ
  // まっすぐ短く寄る（途中の広い範囲のタイルを読まないので軽い）。
  // 埋め込みの地図と、動きを減らす設定のスマホでは、動かさずに切り替える
  const viewportMotion: ViewportMotion = embedded
    ? false
    : isMobile
      ? !prefersReducedMotion && "ease"
      : true;
  const [isInteracting, setIsInteracting] = useState(false);
  // 地図の表示設定（営業中のみ・表示項目・色分け）は全地図で 1 つの保存値を使い、
  // スキー場を切り替えてもリロードしても同じ好みになる。背景（タイル種別・白黒）
  // だけは一覧の地図とコースの地図で別々に保存する。この地図が一覧と詳細を
  // 行き来するときは、最初のフレームからそれぞれの保存値に替わる。
  // viewport（地図の位置）だけリゾート別にセッションへ保存する。
  const {
    mapDisplaySettings: persistedMapDisplaySettings,
    setMapDisplaySettings: setPersistedMapDisplaySettings,
    mapTileVariant: persistedMapTileVariant,
    setMapTileVariant: setPersistedMapTileVariant,
    courseColorMode: persistedCourseColorMode,
    setCourseColorMode: setPersistedCourseColorMode,
    showOpenOnly: persistedShowOpenOnly,
    setShowOpenOnly: setPersistedShowOpenOnly,
  } = usePersistentMapSettings(isDetailMap ? "resort" : "overview");
  const [uncontrolledSelected, setUncontrolledSelected] =
    useState<SelectedMapFeature | null>(null);
  const [openActionPopupResortId, setOpenActionPopupResortId] = useState<
    string | null
  >(null);

  const mapTileVariant = controlledMapTileVariant ?? persistedMapTileVariant;
  const setMapTileVariant = useCallback(
    (variant: MapTileVariant) => {
      setPersistedMapTileVariant(variant);
      onMapTileVariantChange?.(variant);
    },
    [onMapTileVariantChange, setPersistedMapTileVariant],
  );
  const courseColorMode = controlledCourseColorMode ?? persistedCourseColorMode;
  const setCourseColorMode = useCallback(
    (mode: CourseColorMode) => {
      setPersistedCourseColorMode(mode);
      onCourseColorModeChange?.(mode);
    },
    [onCourseColorModeChange, setPersistedCourseColorMode],
  );
  // 白黒/カラーもタイル種別と同じく、一覧の地図とコースの地図で別々の保存値を使う
  const mapDisplaySettings =
    controlledMapDisplaySettings ?? persistedMapDisplaySettings;
  const setMapDisplaySettings = useCallback(
    (settings: MapDisplaySettings) => {
      setPersistedMapDisplaySettings(settings);
      onMapDisplaySettingsChange?.(settings);
    },
    [onMapDisplaySettingsChange, setPersistedMapDisplaySettings],
  );
  const showOpenOnly = controlledShowOpenOnly ?? persistedShowOpenOnly;
  const setShowOpenOnly = useCallback(
    (next: boolean) => {
      setPersistedShowOpenOnly(next);
      onShowOpenOnlyChange?.(next);
    },
    [onShowOpenOnlyChange, setPersistedShowOpenOnly],
  );
  // 一覧の地図の右下の設定ボタン（MapSettingsDialog）用。一覧の地図はコースを
  // 出さないので、背景種別と白黒/カラーだけを変える
  const changeOverviewBackground = useCallback(
    (variant: MapTileVariant, monochrome: boolean) => {
      setMapTileVariant(variant);
      setMapDisplaySettings({ ...mapDisplaySettings, monochrome });
    },
    [mapDisplaySettings, setMapDisplaySettings, setMapTileVariant],
  );
  // 呼び出し側が値を持っているときは、地図側の既定（詳細なら写真＋斜度）で
  // 上書きしない。複数の地図で 1 つの設定を共有しているときに、
  // 地図が 1 枚増えるたびに設定が戻ってしまうため。
  const hasControlledStyleState =
    controlledCourseColorMode !== undefined ||
    controlledShowOpenOnly !== undefined;
  const selectedFinalizedFeature =
    controlledSelectedFinalizedFeature === undefined
      ? uncontrolledSelected
      : controlledSelectedFinalizedFeature;
  // 見た目と表示範囲は、選択がなければ投稿一覧で選んだ投稿の対象を使う
  const displayedFinalizedFeature =
    selectedFinalizedFeature ?? communityHighlight?.feature ?? null;
  const setSelectedFinalizedFeature = useCallback(
    (feature: SelectedMapFeature | null) => {
      setUncontrolledSelected(feature);
      onSelectedFinalizedFeatureChange?.(feature);
    },
    [onSelectedFinalizedFeatureChange],
  );
  const initialZoom = isMobile ? MOBILE_INITIAL_ZOOM : DESKTOP_INITIAL_ZOOM;

  useEffect(() => {
    const queries = [
      [MOBILE_MAP_MEDIA_QUERY, setIsMobile],
      [COARSE_POINTER_MEDIA_QUERY, setIsCoarsePointer],
      ["(prefers-reduced-motion: reduce)", setPrefersReducedMotion],
    ] as const;
    const cleanups = queries.map(([query, setter]) => {
      const media = window.matchMedia(query);
      const sync = () => setter(media.matches);
      sync();
      media.addEventListener("change", sync);
      return () => media.removeEventListener("change", sync);
    });
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, []);

  const { map, isReady } = useMapLibreMap({
    containerRef,
    initialZoom,
    tileVariant: mapTileVariant,
    // 詳細画面として作られる地図は 1 フレーム目から白黒にする
    initialTone: getRasterTone({
      monochrome: mapDisplaySettings.monochrome,
      variant: mapTileVariant,
      isDetailView: isDetailMap,
      courseColorMode,
      hasCourses: (finalizedMapData?.courses?.features.length ?? 0) > 0,
    }),
    hitWidth: isCoarsePointer ? 24 : 14,
    isInteractive: !isPreviewMap,
    initialViewport: savedMap?.viewport
      ? {
          center: [savedMap.viewport.center.lng, savedMap.viewport.center.lat],
          zoom: savedMap.viewport.zoom,
          bearing: savedMap.viewport.bearing,
        }
      : initialViewport,
  });
  const { failed, retry } = useMapRecovery(map, onRecover, onAutoRecover);
  useEffect(() => {
    if (!map) return;
    // Switching to the composer changes the container without a window resize.
    // The panel itself overlays this fixed map, so dragging never resizes it.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const container = map.getContainer();
        const canvas = map.getCanvas();
        if (
          !container.clientWidth ||
          !container.clientHeight ||
          (canvas.clientWidth === container.clientWidth &&
            canvas.clientHeight === container.clientHeight)
        )
          return;
        const camera = {
          center: map.getCenter(),
          zoom: map.getZoom(),
          bearing: map.getBearing(),
          pitch: map.getPitch(),
        };
        map.resize();
        if (communityComposeActive) map.jumpTo(camera);
      });
    });
    observer.observe(map.getContainer());
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [map, communityComposeActive]);
  // 入力している写真に場所があれば、その写真の印が場所を示すのでピンは重ねない
  const composePhotoSelected = composePhotos.some(photo => photo.selected);
  useEffect(() => {
    const point =
      communityPoint ?? (composePhotoSelected ? null : pickedCommunityPoint);
    if (!map || !isReady || !point) return;
    const marker = new Marker({ color: "#0284c7" }).setLngLat(point).addTo(map);
    return () => {
      marker.remove();
    };
  }, [
    communityPoint,
    composePhotoSelected,
    pickedCommunityPoint,
    map,
    isReady,
  ]);
  useEffect(() => {
    if (!map || !isReady || !composePhotos.length) return;
    const markers = composePhotos.map(photo => {
      const marker = new Marker({
        element: composePhotoMarkerElement(photo, selectCommunityComposePhoto),
        anchor: "bottom",
      })
        .setLngLat(photo.point)
        .addTo(map);
      // 入力している1枚を、重なったほかの写真より上に出す
      if (photo.selected) marker.getElement().style.zIndex = "2";
      return marker;
    });
    return () => {
      for (const marker of markers) marker.remove();
    };
  }, [composePhotos, map, isReady]);
  // 開いた投稿の地点。投稿を地図に出しているときはその点がすでにあるので重ねない。
  const communityHighlightDot =
    showCommunityPosts && !embedded && interactionMode !== "compare"
      ? null
      : communityHighlight;
  useEffect(() => {
    const point = communityHighlightDot?.point;
    if (!map || !isReady || !point) return;
    const marker = new Marker({
      element: communityMarkElement(communityHighlightDot.kind),
      anchor: "center",
    })
      .setLngLat(point)
      .addTo(map);
    return () => {
      marker.remove();
    };
  }, [communityHighlightDot, map, isReady]);

  useEffect(() => {
    if (
      !map ||
      !isReady ||
      !sessionEnabled ||
      isPreviewMap ||
      interactionMode === "compare"
    )
      return;
    const save = () => {
      // 寄せている途中・寄せる前の位置は保存しない。保存すると、その瞬間に
      // 再読み込みされたとき、全国表示がそのスキー場の位置として復元される
      if (!canSaveViewportRef.current || map.isMoving()) return;
      write();
    };
    const write = () => {
      if (!canSaveViewportRef.current) return;
      const center = map.getCenter().wrap();
      // 表示設定はグローバルな localStorage が担当するため、セッションには
      // viewport（地図の位置）だけ保存する。
      writeStorage(storageKey, {
        version: 1,
        viewport: {
          center: { lat: center.lat, lng: center.lng },
          zoom: map.getZoom(),
          bearing: map.getBearing(),
        },
      });
    };
    save();
    map.on("moveend", write);
    document.addEventListener("visibilitychange", save);
    window.addEventListener("pagehide", save);
    return () => {
      map.off("moveend", write);
      document.removeEventListener("visibilitychange", save);
      window.removeEventListener("pagehide", save);
    };
  }, [map, isReady, sessionEnabled, isPreviewMap, interactionMode, storageKey]);

  // 詳細パネルの集計と「営業中のみ」も、この地図と同じ状態を使う
  useEffect(() => {
    if (!isDetailMap || !selectedResortId) return;
    publishDetailCourseStatus({
      resortId: selectedResortId,
      enabled: hasCourseOperatingData(finalizedMapData),
      showOpenOnly,
      settings: mapDisplaySettings,
    });
  }, [
    isDetailMap,
    selectedResortId,
    showOpenOnly,
    mapDisplaySettings,
    finalizedMapData,
  ]);
  // 「営業中のみ」を付けたとき（付けたまま別のスキー場を開いたときも）、
  // コースかリフトの営業状況がわからず絞り込めない分を、上から短く知らせる。
  // 読み込みの途中で前のスキー場のデータが一瞬残っても出さないよう、少し待つ
  const openOnlyNoticeResortRef = useRef<string | null>(null);
  const showsOpenOnlyNotice =
    isDetailMap && showMapOpenOnlyControl && !embedded;
  useEffect(() => {
    // 一覧へ戻ったら忘れ、同じスキー場を開き直したときもまた知らせる
    if (!showsOpenOnlyNotice || !showOpenOnly) {
      openOnlyNoticeResortRef.current = null;
      toast.dismiss(OPEN_ONLY_NOTICE_ID);
      return;
    }
    if (
      !selectedResortId ||
      !finalizedMapData ||
      openOnlyNoticeResortRef.current === selectedResortId
    )
      return;
    const timer = window.setTimeout(() => {
      openOnlyNoticeResortRef.current = selectedResortId;
      const notice = getOpenOnlyUnknownNotice(finalizedMapData);
      if (notice)
        toast.info(notice, {
          id: OPEN_ONLY_NOTICE_ID,
          position: "top-center",
          duration: 6000,
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [showsOpenOnlyNotice, showOpenOnly, selectedResortId, finalizedMapData]);
  const applyDetailCourseStatusRequest = useRef(setShowOpenOnly);
  applyDetailCourseStatusRequest.current = setShowOpenOnly;
  const applyDetailDisplaySettingsRequest = useRef(setMapDisplaySettings);
  applyDetailDisplaySettingsRequest.current = setMapDisplaySettings;
  useEffect(() => {
    if (!isDetailMap || !selectedResortId) return;
    return subscribeDetailCourseStatusRequests((resortId, request) => {
      if (resortId !== selectedResortId) return;
      if (request.settings)
        applyDetailDisplaySettingsRequest.current(request.settings);
      if (request.showOpenOnly !== undefined)
        applyDetailCourseStatusRequest.current(request.showOpenOnly);
    });
  }, [isDetailMap, selectedResortId]);

  const {
    allFinalizedCourses,
    allFinalizedLifts,
    finalizedCourses,
    finalizedLifts,
    hasFinalizedCourses,
    hasFinalizedLifts,
    isFinalizedFocusMode,
    selectedCourses,
    selectedLift,
  } = useFinalizedMapFeatures({
    showOpenOnly,
    mapDisplaySettings,
    courseColorMode,
    finalizedMapData,
    interactionMode,
    selectedFinalizedFeature: displayedFinalizedFeature,
    buildLineCollections: false,
  });
  useEffect(() => {
    if (
      finalizedMapData &&
      ((selectedFinalizedFeature?.kind === "course" && !selectedCourses) ||
        (selectedFinalizedFeature?.kind === "lift" && !selectedLift))
    ) {
      setSelectedFinalizedFeature(null);
      onSelectedElevationProfilePointChange?.(null);
    }
  }, [
    finalizedMapData,
    selectedFinalizedFeature,
    selectedCourses,
    selectedLift,
    setSelectedFinalizedFeature,
    onSelectedElevationProfilePointChange,
  ]);

  const hasFinalizedFeatures = hasFinalizedCourses || hasFinalizedLifts;

  // --- ソースの中身 -------------------------------------------------------
  const courseCollection = useMemo(
    () => buildCourseCollection(finalizedCourses, courseColorMode),
    [courseColorMode, finalizedCourses],
  );
  const courseOutlineCollection = useMemo(
    () => buildCourseOutlineCollection(finalizedCourses),
    [finalizedCourses],
  );
  const liftCollection = useMemo(
    () => buildLiftCollection(finalizedLifts),
    [finalizedLifts],
  );
  const liftStationCollection = useMemo(
    () => buildLiftStationCollection(finalizedLifts),
    [finalizedLifts],
  );

  useEffect(() => {
    if (!map || !isReady) return;

    const entries = [
      [FINALIZED_SOURCE.courses, courseCollection],
      [FINALIZED_SOURCE.courseOutlines, courseOutlineCollection],
      [FINALIZED_SOURCE.lifts, liftCollection],
      [FINALIZED_SOURCE.liftStations, liftStationCollection],
    ] as const;
    for (const [sourceId, data] of entries) {
      const source = map.getSource(sourceId) as GeoJSONSource | undefined;
      source?.setData(data);
    }
  }, [
    courseCollection,
    courseOutlineCollection,
    isReady,
    liftCollection,
    liftStationCollection,
    map,
  ]);

  // --- 見た目の状態 -------------------------------------------------------
  // リフトの営業状況がわからないスキー場では、「営業中のみ」でもリフトを止めない
  const liftOpenOnly = showOpenOnly && hasLiftOperatingData(finalizedMapData);
  const styleState: FinalizedStyleState = useMemo(
    () => ({
      courseColorMode,
      showOpenOnly: liftOpenOnly,
      showUngroomed: mapDisplaySettings.showUngroomed,
      flowStoppedLifts: mapDisplaySettings.flowStoppedLifts,
      selectedFeature: displayedFinalizedFeature,
      isFocusMode: isFinalizedFocusMode,
      tileVariant: mapTileVariant,
      showCommunityPosts:
        showCommunityPosts && !embedded && interactionMode !== "compare",
    }),
    [
      courseColorMode,
      embedded,
      interactionMode,
      showCommunityPosts,
      mapDisplaySettings.showUngroomed,
      mapDisplaySettings.flowStoppedLifts,
      isFinalizedFocusMode,
      mapTileVariant,
      displayedFinalizedFeature,
      liftOpenOnly,
    ],
  );

  useEffect(() => {
    if (!map || !isReady) return;
    applyFinalizedStyleState(map, styleState);
  }, [isReady, map, styleState]);

  // タイル種別と色味。
  //
  // useEffect ではなく useLayoutEffect にする。通常の useEffect はブラウザが
  // 描いたあとに走るので、スキー場を選んだ直後の 1〜2 フレームだけ
  // 切り替え前の色味（カラーのまま）が見えてしまう。
  useLayoutEffect(() => {
    if (!map || !isReady) return;

    const tone = getRasterTone({
      monochrome: mapDisplaySettings.monochrome,
      variant: mapTileVariant,
      // コースデータの到着を待たない。待つと一段遅れて色が抜けてちらつく
      isDetailView: isDetailMap,
      courseColorMode,
      hasCourses: hasFinalizedCourses,
    });
    for (const variant of ["pale", "photo"] as const) {
      const layerId = BASE_RASTER_LAYER_ID[variant];
      if (!map.getLayer(layerId)) continue;

      map.setLayoutProperty(
        layerId,
        "visibility",
        variant === mapTileVariant ? "visible" : "none",
      );
      map.setPaintProperty(layerId, "raster-saturation", tone.saturation);
      map.setPaintProperty(layerId, "raster-contrast", tone.contrast);
      map.setPaintProperty(
        layerId,
        "raster-brightness-min",
        tone.brightnessMin,
      );
    }
    applyResortPointTileVariant(map, mapTileVariant);
  }, [
    courseColorMode,
    mapDisplaySettings.monochrome,
    hasFinalizedCourses,
    isDetailMap,
    isReady,
    map,
    mapTileVariant,
  ]);

  // 回転はプレビュー地図以外（ホーム・詳細）で有効。コンパスも同じ条件で常時表示する
  const canRotate = !isPreviewMap;
  useEffect(() => {
    if (!map || !isReady) return;

    if (canRotate) {
      map.dragRotate.enable();
      map.touchZoomRotate.enableRotation();
      map.keyboard.enableRotation();
      return;
    }

    map.dragRotate.disable();
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    if (!isDetailMap && map.getBearing() !== 0) map.setBearing(0);
  }, [canRotate, isDetailMap, isReady, map]);

  // --- 操作の通知 ---------------------------------------------------------
  useEffect(() => {
    if (!map || !isReady) return;

    const handleMoveStart = () => setIsInteracting(true);
    const handleMoveEnd = () => {
      setIsInteracting(false);
      const bounds = map.getBounds();
      const center = map.getCenter();
      onBoundsChange?.({
        south: bounds.getSouth(),
        west: bounds.getWest(),
        north: bounds.getNorth(),
        east: bounds.getEast(),
      });
      onViewChange?.({
        center: { lat: center.lat, lng: center.lng },
        zoom: map.getZoom(),
        bearing: map.getBearing(),
      });
    };
    const handleDragStart = () => onUserMapInteraction?.();
    const handleZoomEnd = () => onUserMapZoomInteraction?.();
    // ピンチ・ダブルタップ・ホイールでの拡大縮小と回転。プログラムからの移動
    // （スキー場へ寄せるなど）には originalEvent が無いので、指の操作だけを拾う
    const handleUserGestureStart = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) onUserMapInteraction?.();
    };
    const handleUserZoomStart = (event: { originalEvent?: unknown }) => {
      if (!event.originalEvent) return;
      onUserMapInteraction?.();
      onUserMapZoomStart?.();
    };

    handleMoveEnd();
    map.on("movestart", handleMoveStart);
    map.on("moveend", handleMoveEnd);
    map.on("dragstart", handleDragStart);
    map.on("zoomstart", handleUserZoomStart);
    map.on("rotatestart", handleUserGestureStart);
    map.on("zoomend", handleZoomEnd);
    return () => {
      map.off("movestart", handleMoveStart);
      map.off("moveend", handleMoveEnd);
      map.off("dragstart", handleDragStart);
      map.off("zoomstart", handleUserZoomStart);
      map.off("rotatestart", handleUserGestureStart);
      map.off("zoomend", handleZoomEnd);
    };
  }, [
    isReady,
    map,
    onBoundsChange,
    onUserMapInteraction,
    onUserMapZoomStart,
    onUserMapZoomInteraction,
    onViewChange,
  ]);

  const shouldShowCompareActions = interactionMode === "compare";

  // --- スキー場の点のタップ ------------------------------------------------
  useEffect(() => {
    if (!map || !isReady) return;

    const layer = RESORT_POINT_LAYER.hit;
    const handleClick = (event: MapLayerMouseEvent) => {
      const resortId = event.features?.[0]?.properties?.resortId;
      if (typeof resortId !== "string") return;

      // 下のレイヤー（コース・リフト）まで届かないようにする
      event.preventDefault();
      if (shouldShowCompareActions) {
        setOpenActionPopupResortId(resortId);
        return;
      }
      onSelectResort(resortId);
    };
    const setPointer = (cursor: string) => () => {
      map.getCanvas().style.cursor = cursor;
    };
    const showPointer = setPointer("pointer");
    const hidePointer = setPointer("");

    map.on("click", layer, handleClick);
    map.on("mouseenter", layer, showPointer);
    map.on("mouseleave", layer, hidePointer);
    return () => {
      map.off("click", layer, handleClick);
      map.off("mouseenter", layer, showPointer);
      map.off("mouseleave", layer, hidePointer);
    };
  }, [isReady, map, onSelectResort, shouldShowCompareActions]);

  // --- コース・リフトの選択 ------------------------------------------------
  useEffect(() => {
    if (!map || !isReady || !communityComposeActive || embedded) return;
    const canvas = map.getCanvas();
    const pointers = new Set<number>();
    let pointerId: number | null = null;
    let start: { x: number; y: number } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let triggered = false;
    let restoreDragPan = false;
    let restoreTouchZoom = false;

    const clearTimer = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const restoreHandlers = () => {
      if (restoreDragPan) map.dragPan.enable();
      if (restoreTouchZoom) map.touchZoomRotate.enable();
      restoreDragPan = false;
      restoreTouchZoom = false;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      pointers.add(event.pointerId);
      if (pointers.size > 1) {
        if (!triggered) clearTimer();
        return;
      }
      pointerId = event.pointerId;
      start = { x: event.clientX, y: event.clientY };
      timer = setTimeout(() => {
        if (pointers.size !== 1 || pointerId !== event.pointerId || !start)
          return;
        const rect = canvas.getBoundingClientRect();
        const screenPoint: [number, number] = [
          event.clientX - rect.left,
          event.clientY - rect.top,
        ];
        const lngLat = map.unproject(screenPoint);
        const coordinates: [number, number] = [lngLat.lng, lngLat.lat];
        triggered = true;
        restoreDragPan = map.dragPan.isEnabled();
        restoreTouchZoom = map.touchZoomRotate.isEnabled();
        map.dragPan.disable();
        map.touchZoomRotate.disable();
        map.stop();
        suppressCommunityClick.current = true;
        if (suppressCommunityClickTimer.current)
          clearTimeout(suppressCommunityClickTimer.current);
        suppressCommunityClickTimer.current = null;
        setPickedCommunityPoint(coordinates);
        if (selectedResortId)
          selectCommunityMapTarget(selectedResortId, {
            kind: "POINT",
            coordinates,
            courseId: nearestCourseId(
              coordinates,
              (finalizedMapData?.courses?.features ?? []).map(feature => ({
                id: feature.groupId,
                coordinates: feature.coordinates,
                lines: [feature.coordinates],
              })),
            ),
          });
      }, 600);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerId !== pointerId || !start || triggered) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12)
        clearTimer();
    };
    const onPointerEnd = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      if (event.pointerId === pointerId) {
        clearTimer();
        pointerId = null;
        start = null;
      }
      if (pointers.size === 0 && triggered) {
        triggered = false;
        restoreHandlers();
        suppressCommunityClickTimer.current = setTimeout(() => {
          suppressCommunityClick.current = false;
          suppressCommunityClickTimer.current = null;
        }, 1200);
      }
    };
    const onContextMenu = (event: MouseEvent) => {
      if (triggered) event.preventDefault();
    };

    canvas.addEventListener("pointerdown", onPointerDown, true);
    canvas.addEventListener("pointermove", onPointerMove, true);
    canvas.addEventListener("pointerup", onPointerEnd, true);
    canvas.addEventListener("pointercancel", onPointerEnd, true);
    canvas.addEventListener("contextmenu", onContextMenu, true);
    return () => {
      clearTimer();
      restoreHandlers();
      canvas.removeEventListener("pointerdown", onPointerDown, true);
      canvas.removeEventListener("pointermove", onPointerMove, true);
      canvas.removeEventListener("pointerup", onPointerEnd, true);
      canvas.removeEventListener("pointercancel", onPointerEnd, true);
      canvas.removeEventListener("contextmenu", onContextMenu, true);
    };
  }, [
    communityComposeActive,
    embedded,
    finalizedMapData,
    isReady,
    map,
    selectedResortId,
  ]);

  useEffect(() => {
    if (!map || !isReady) return;

    const hitLayers = [FINALIZED_LAYER.courseHit, FINALIZED_LAYER.liftHit];
    const handleClick = (event: MapMouseEvent) => {
      if (event.defaultPrevented) return;
      if (suppressCommunityClick.current) {
        suppressCommunityClick.current = false;
        if (suppressCommunityClickTimer.current)
          clearTimeout(suppressCommunityClickTimer.current);
        suppressCommunityClickTimer.current = null;
        event.preventDefault();
        return;
      }
      if (onCommunityPointPick || (!embedded && communityPointMode)) {
        const coordinates: [number, number] = [
          event.lngLat.lng,
          event.lngLat.lat,
        ];
        setPickedCommunityPoint(coordinates);
        if (onCommunityPointPick) onCommunityPointPick(coordinates);
        else if (selectedResortId)
          selectCommunityMapTarget(selectedResortId, {
            kind: "POINT",
            coordinates,
            courseId: nearestCourseId(
              coordinates,
              (finalizedMapData?.courses?.features ?? []).map(feature => ({
                id: feature.groupId,
                coordinates: feature.coordinates,
                lines: [feature.coordinates],
              })),
            ),
          });
        return;
      }

      const features = map.queryRenderedFeatures(event.point, {
        layers: hitLayers.filter(layer => map.getLayer(layer)),
      });
      const feature = features[0];
      if (!feature) {
        // 空白をタップしたら選択を解除する（FR-6.2）
        if (isDetailMap && selectedFinalizedFeature) {
          setSelectedFinalizedFeature(null);
        }
        return;
      }

      const sourceId = feature.properties?.sourceId;
      if (typeof sourceId !== "string") return;

      if (feature.layer.id === FINALIZED_LAYER.liftHit) {
        setSelectedFinalizedFeature({ kind: "lift", id: sourceId });
        return;
      }
      // 別ルートがあるコースは、押した1本だけを選ぶ
      const routeId = feature.properties?.routeId;
      setSelectedFinalizedFeature({
        kind: "course",
        id: sourceId,
        ...(typeof routeId === "string" ? { routeId } : {}),
      });
    };
    const setPointer = (cursor: string) => () => {
      map.getCanvas().style.cursor = cursor;
    };
    const showPointer = setPointer("pointer");
    const hidePointer = setPointer("");

    map.on("click", handleClick);
    for (const layer of hitLayers) {
      map.on("mouseenter", layer, showPointer);
      map.on("mouseleave", layer, hidePointer);
    }
    return () => {
      map.off("click", handleClick);
      for (const layer of hitLayers) {
        map.off("mouseenter", layer, showPointer);
        map.off("mouseleave", layer, hidePointer);
      }
    };
  }, [
    isDetailMap,
    isReady,
    map,
    selectedFinalizedFeature,
    setSelectedFinalizedFeature,
    onCommunityPointPick,
    communityPointMode,
    selectedResortId,
    finalizedMapData,
    embedded,
  ]);

  useEffect(() => {
    if (!isDetailMap || !selectedFinalizedFeature) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setSelectedFinalizedFeature(null);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isDetailMap, selectedFinalizedFeature, setSelectedFinalizedFeature]);

  // --- スキー場名ラベルの配置 ---------------------------------------------
  const labelShowZoom = isMobile
    ? MOBILE_LABEL_SHOW_ZOOM
    : DESKTOP_LABEL_SHOW_ZOOM;
  const hasFinalizedCourseData =
    (finalizedMapData?.courses?.features.length ?? 0) > 0;
  const { labelLayouts, mapZoom, updateLabelLayout } = useJapanMapLabelLayout({
    resorts,
    displayNameById,
    filteredResortIdSet,
    hideLabelsMinZoom: hasFinalizedCourseData
      ? FINALIZED_RESORT_LABEL_HIDE_MIN_ZOOM
      : null,
    hoveredResortId,
    interactionMode,
    isFilterActive,
    isMobileMapZoom: isMobile,
    labelAdvancedLayoutZoom: isMobile
      ? MOBILE_LABEL_ADVANCED_LAYOUT_ZOOM
      : DESKTOP_LABEL_ADVANCED_LAYOUT_ZOOM,
    labelShowZoom,
    selectedCompareIdSet,
    selectedResortId,
  });

  useEffect(() => {
    if (!map || !isReady) return;

    const projection: MapProjection = {
      getZoom: () => map.getZoom(),
      getSize: () => {
        const container = map.getContainer();
        return { x: container.clientWidth, y: container.clientHeight };
      },
      project: (latitude, longitude) => {
        const point = map.project([longitude, latitude]);
        return { x: point.x, y: point.y };
      },
      unproject: (x, y) => {
        const lngLat = map.unproject([x, y]);
        return { lat: lngLat.lat, lng: lngLat.lng };
      },
    };
    const layout = () => updateLabelLayout(projection);

    layout();
    map.on("moveend", layout);
    map.on("resize", layout);
    return () => {
      map.off("moveend", layout);
      map.off("resize", layout);
    };
  }, [isReady, map, updateLabelLayout]);

  const selectedResortIdSet = useMemo(() => {
    const next =
      interactionMode === "compare"
        ? new Set(selectedCompareIdSet ?? [])
        : selectedResortId
          ? new Set([selectedResortId])
          : new Set<string>();
    if (hoveredResortId) next.add(hoveredResortId);
    return next;
  }, [
    hoveredResortId,
    interactionMode,
    selectedCompareIdSet,
    selectedResortId,
  ]);

  const renderedResorts = useMemo(
    () =>
      [...resorts].sort((a, b) => {
        const rank =
          getResortPriorityRank(
            getResortPriority({
              resortId: a.id,
              filteredResortIdSet,
              isFilterActive,
              selectedResortIdSet,
            }),
          ) -
          getResortPriorityRank(
            getResortPriority({
              resortId: b.id,
              filteredResortIdSet,
              isFilterActive,
              selectedResortIdSet,
            }),
          );
        return rank !== 0 ? rank : a.numberOfCourses - b.numberOfCourses;
      }),
    [filteredResortIdSet, isFilterActive, resorts, selectedResortIdSet],
  );

  const resortDisplayNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const resort of resorts) {
      names.set(resort.id, getResortDisplayName(resort, displayNameById));
    }
    return names;
  }, [displayNameById, resorts]);

  useEffect(() => {
    if (shouldShowCompareActions) return;
    setOpenActionPopupResortId(null);
  }, [shouldShowCompareActions]);

  const openActionPopupResort = useMemo(
    () =>
      openActionPopupResortId
        ? (resorts.find(resort => resort.id === openActionPopupResortId) ??
          null)
        : null,
    [openActionPopupResortId, resorts],
  );

  useResortMarkers({
    map,
    isReady,
    state: useMemo(
      () => ({
        resorts: renderedResorts,
        labelLayouts,
        displayNameById: resortDisplayNames,
        labelSuffixById: resortLabelSuffixById,
        selectedResortIdSet,
        filteredResortIdSet,
        isFilterActive,
        tileVariant: mapTileVariant,
        interactionMode,
        mapZoom,
        labelShowZoom,
        shouldHideLabels:
          hasFinalizedCourses &&
          mapZoom >= FINALIZED_RESORT_LABEL_HIDE_MIN_ZOOM,
        shouldShowCompareActions,
        openActionPopupResortId,
        onSelectResort,
        onOpenActionPopup: setOpenActionPopupResortId,
      }),
      [
        filteredResortIdSet,
        hasFinalizedCourses,
        interactionMode,
        isFilterActive,
        labelLayouts,
        labelShowZoom,
        mapTileVariant,
        mapZoom,
        onSelectResort,
        openActionPopupResortId,
        renderedResorts,
        resortDisplayNames,
        resortLabelSuffixById,
        selectedResortIdSet,
        shouldShowCompareActions,
      ],
    ),
  });

  const contextSelectedLines = useMemo(
    () => [...(selectedCourses ?? []), ...(selectedLift ? [selectedLift] : [])],
    [selectedCourses, selectedLift],
  );
  useLineLabelMarkers({
    map,
    isReady,
    courses: finalizedCourses,
    lifts: finalizedLifts,
    selectedFeature: displayedFinalizedFeature,
    showCourseNames: mapDisplaySettings.showCourseNames,
    showLiftNames: mapDisplaySettings.showLiftNames,
    showCourseStatusMarks: hasCourseOperatingData(finalizedMapData),
    showLiftArrows: !mapDisplaySettings.flowStoppedLifts,
    showContextLabels,
    selectedLines: contextSelectedLines,
    onSelectFeature: setSelectedFinalizedFeature,
  });

  useLiftAnimation({
    map,
    isReady,
    isInteracting,
    prefersReducedMotion,
    styleState,
    pausesForSheet: followsSheet,
  });

  const elevationProfilePoints = useMemo(
    () =>
      selectedLift
        ? createLiftElevationProfile(selectedLift.coordinates)
        : createConnectedCourseElevationProfile(selectedCourses ?? []),
    [selectedCourses, selectedLift],
  );
  useElevationProfileMarker({
    map,
    isReady,
    point: selectedElevationProfilePoint,
    profilePoints: elevationProfilePoints,
    onPointChange: onSelectedElevationProfilePointChange,
  });

  // --- 表示範囲の調整 -----------------------------------------------------
  const finalizedBounds = useMemo(
    () =>
      getCoordinateBounds([
        ...allFinalizedCourses.flatMap(course => course.coordinates),
        ...allFinalizedLifts.flatMap(lift => lift.coordinates),
      ]),
    [allFinalizedCourses, allFinalizedLifts],
  );
  canSaveViewportRef.current = !isDetailMap || finalizedBounds !== null;

  useResortViewport({
    map,
    isReady,
    initialZoom,
    resorts,
    finalizedBounds,
    selectedResortId,
    selectedCompareIdSet: selectedCompareIdSet ?? new Set<string>(),
    interactionMode,
    detailViewportMode,
    selectedViewportBottomPaddingRatio,
    labelShowZoom,
    animate: viewportMotion,
    skipCompareRecenterRef,
    viewportResetKey: detailViewportResetKey,
    preserveViewport,
    getSheetInset,
  });
  useSearchViewport({
    map,
    isReady,
    enabled: interactionMode === "default",
    resorts,
    searchResultResortIds,
    searchViewportRequestKey,
    searchViewportBottomPaddingRatio,
    labelShowZoom,
    animate: viewportMotion,
    getSheetInset,
  });
  useRestoreViewport({
    map,
    isReady,
    restoreViewRequest,
    animate: viewportMotion,
  });
  // コース・リフトがない投稿（場所だけのコブ・パーク）や、投稿のコースが今の地図データに
  // ないときは、投稿の場所へ寄せる。選択中のものがあるときは動かさない。
  const highlightFeatureFound =
    communityHighlight?.feature?.kind === "course"
      ? Boolean(selectedCourses?.length)
      : communityHighlight?.feature?.kind === "lift"
        ? Boolean(selectedLift)
        : false;
  useEffect(() => {
    const point = communityHighlight?.point;
    if (
      !map ||
      !isReady ||
      !point ||
      selectedFinalizedFeature ||
      highlightFeatureFound
    )
      return;
    map.easeTo({
      center: point,
      zoom: Math.max(map.getZoom(), 15),
      offset: [0, -getSheetInset() / 2],
      duration: viewportMotion ? 500 : 0,
    });
  }, [
    viewportMotion,
    getSheetInset,
    communityHighlight,
    highlightFeatureFound,
    isReady,
    map,
    selectedFinalizedFeature,
  ]);
  useSelectedFeatureViewport({
    map,
    isReady,
    selectedFeature: displayedFinalizedFeature,
    selectedCourses: selectedCourses ?? [],
    selectedLift: selectedLift ?? null,
    // モバイルは詳細を開くと表示領域が変わるため、保存位置より全体表示を優先する。
    // 保存した表示範囲を保つのは詳細を開いた直後だけ。投稿を押したときは必ず寄せる
    preserveViewport: preserveViewport && !isMobile && !communityHighlight,
    fitKey: communityHighlight ? String(communityHighlight.seq) : "",
    bottomPaddingRatio: selectedViewportBottomPaddingRatio,
    animate: viewportMotion,
    getSheetInset,
  });
  // 写真の位置情報から入った場所を、シートを避けた見えている範囲の真ん中へ寄せる。
  // 場所から近いコース・リフトが自動で選ばれると、少し遅れてそのコースへ寄せる
  // 動きが入る。直後に選択が変わったときは、もう一度この場所へ寄せ直す
  // （上の useSelectedFeatureViewport より後に置き、こちらの動きを残す）
  // biome-ignore lint/correctness/useExhaustiveDependencies: 選択が変わったら寄せ直す
  useEffect(() => {
    if (!map || !isReady || !communityFocus) return;
    if (performance.now() - communityFocus.at > COMMUNITY_FOCUS_HOLD_MS) return;
    const points = communityFocus.points ?? [];
    const west = Math.min(...points.map(point => point[0]));
    const east = Math.max(...points.map(point => point[0]));
    const south = Math.min(...points.map(point => point[1]));
    const north = Math.max(...points.map(point => point[1]));
    if (points.length > 1 && (west !== east || south !== north)) {
      // 選んだ写真が全部見える範囲。写真の印は地点の上に立つので、上を広めに空ける
      map.fitBounds(
        [
          [west, south],
          [east, north],
        ],
        {
          padding: {
            top: 80,
            bottom: getSheetInset() + 32,
            left: 40,
            right: getDetailPanelOverlapRightWidth(map) + 40,
          },
          maxZoom: 16,
          duration: viewportMotion ? 500 : 0,
        },
      );
      return;
    }
    map.easeTo({
      center: communityFocus.point,
      zoom: Math.max(map.getZoom(), 15),
      offset: [-getDetailPanelOverlapRightWidth(map) / 2, -getSheetInset() / 2],
      duration: viewportMotion ? 500 : 0,
    });
  }, [
    communityFocus,
    displayedFinalizedFeature,
    getSheetInset,
    isReady,
    map,
    viewportMotion,
  ]);

  const showCommunityControls =
    !!selectedResortId &&
    !embedded &&
    !isPreviewMap &&
    !hasFixedCommunityEntries &&
    interactionMode !== "compare";
  // 詳細の地図が、いまどの画面の後ろにあるか。地図の上に出す操作をこれで決める
  // （docs/d0010_ui-guidelines.md の 0.5 章の表）。
  //   browse  … 探す（一覧・スキー場詳細のタブ）。すべて出す
  //   feature … 見る（コース・リフトの詳細）。「投稿」「＋投稿」だけ出す
  //   post    … 見る（投稿1件）。縮尺・出典・方位だけ
  //   camera  … 見る（ライブカメラ1台）。縮尺・出典・方位と、ほかのカメラの印
  //   write   … 書く（投稿・修正の入力）。縮尺・出典・方位だけ
  const mapScreen: "browse" | "feature" | "post" | "camera" | "write" =
    !showCommunityControls
      ? "browse"
      : communityComposeActive || detailEditing
        ? "write"
        : openCommunityPosts
          ? "post"
          : selectedFinalizedFeature
            ? "feature"
            : openLiveCameraId
              ? "camera"
              : "browse";
  const isBrowseScreen = mapScreen === "browse";
  // コース・リフトを選んでいる間は、そのコース・リフトの投稿だけを印にする。
  // 期間は最後に選んだまま、表示項目では絞らない（絞り込みの欄を出さないので）
  const screenCommunityPosts = useMemo(() => {
    if (mapScreen !== "feature" || !selectedFinalizedFeature)
      return communityPosts;
    const { kind, id } = selectedFinalizedFeature;
    return communityLayer.entries.filter(post =>
      kind === "lift" ? post.liftId === id : post.courseId === id,
    );
  }, [
    communityLayer.entries,
    communityPosts,
    mapScreen,
    selectedFinalizedFeature,
  ]);
  const communityComposeTarget = useMemo(
    () =>
      mapScreen === "feature" && selectedFinalizedFeature
        ? {
            kind:
              selectedFinalizedFeature.kind === "lift"
                ? ("LIFT" as const)
                : ("COURSE" as const),
            id: selectedFinalizedFeature.id,
          }
        : undefined,
    [mapScreen, selectedFinalizedFeature],
  );
  const hasBottomToolbar =
    !isPreviewMap &&
    showMapToolbar &&
    (hasFinalizedFeatures || (showCommunityControls && showCommunityPosts));
  const showBottomToolbar = hasBottomToolbar && isReady;
  const showBottomPreviewStatus =
    isMobile &&
    isPreviewMap &&
    !embedded &&
    showMapOpenOnlyControl &&
    Boolean(hasFinalizedCourses || mapTopControls);
  const toolbarRightOverlap = useDetailPanelRightOverlap(
    surfaceRef,
    showBottomToolbar,
  );
  const locationRightOverlap = useDetailPanelRightOverlap(
    surfaceRef,
    isReady &&
      !embedded &&
      showLocationControl &&
      isBrowseScreen &&
      interactionMode !== "compare" &&
      !isPreviewMap,
  );

  useEffect(() => {
    if (map && isReady) onMapReady?.(map);
  }, [map, isReady, onMapReady]);

  // 凡例のカード（スマホは色の凡例の1段と、リフトの線の見方の細い1行）
  const finalizedToolbar = (
    <FinalizedMapToolbar
      presentation={followsSheet ? "compact" : undefined}
      showOpenOnly={showOpenOnly && hasCourseOperatingData(finalizedMapData)}
      communityFilters={
        showCommunityControls && showCommunityPosts
          ? settings => (
              <CommunityMapFilters
                period={communityLayer.period}
                onPeriodChange={communityLayer.setPeriod}
                kinds={communityLayer.kinds}
                onKindsChange={communityLayer.setKinds}
                count={communityPosts.length}
                periodCount={communityLayer.entries.length}
                loading={communityLayer.loading}
                error={communityLayer.error}
                onRetry={communityLayer.retry}
                latestObservedOn={
                  communityLayer.summary?.latestObservedOn ?? null
                }
                settings={settings}
              />
            )
          : undefined
      }
      mode={courseColorMode}
      onModeChange={setCourseColorMode}
      hasCourses={hasFinalizedCourses}
      hasLifts={hasFinalizedLifts}
      mapDisplaySettings={mapDisplaySettings}
      onMapDisplaySettingsChange={setMapDisplaySettings}
      onShowOpenOnlyChange={setShowOpenOnly}
      mapTileVariant={mapTileVariant}
      onMapTileVariantChange={setMapTileVariant}
    />
  );
  return (
    <div
      ref={surfaceRef}
      data-map-tile-variant={mapTileVariant}
      data-map-course-color-mode={courseColorMode}
      data-map-finalized-focus={isFinalizedFocusMode ? "true" : "false"}
      data-map-presentation={mapPresentation}
      className="relative z-0 h-full w-full"
    >
      <div ref={containerRef} className="h-full w-full" />
      {/* 地図に重ねる操作。箱を作らない枠（contents）にまとめ、下シートの高さを
          この枠だけに伝える。位置の基準は外側の枠のまま */}
      <div ref={controlsRef} className="contents">
        {isReady &&
          !embedded &&
          showLocationControl &&
          isBrowseScreen &&
          interactionMode !== "compare" && (
            <MapLocationControl
              map={map}
              interactive={!isPreviewMap}
              expanded={mapPresentation === "expanded"}
              rightOffset={locationRightOverlap}
              getSheetInset={getSheetInset}
            />
          )}
        {failed && (
          <div
            role="status"
            className="absolute inset-0 z-[800] flex items-center justify-center bg-white/70"
          >
            <button
              type="button"
              onClick={retry}
              className="rounded-md border bg-white px-5 py-3 shadow"
            >
              地図を再表示
            </button>
          </div>
        )}
        {shouldShowCompareActions && openActionPopupResort && (
          <MapLibreResortActionPopup
            key={openActionPopupResort.id}
            map={map}
            resort={openActionPopupResort}
            isCompareSelected={
              selectedCompareIdSet?.has(openActionPopupResort.id) ?? false
            }
            onClose={() => setOpenActionPopupResortId(null)}
            onSelectResort={onSelectResort}
            onToggleCompare={
              onToggleCompare
                ? (id, selected) => {
                    skipCompareRecenterRef.current = true;
                    onToggleCompare(id, selected);
                  }
                : undefined
            }
          />
        )}
        {!isPreviewMap && (
          <MapLibreControls
            map={map}
            initialZoom={initialZoom}
            mapTileVariant={mapTileVariant}
            onMapTileVariantChange={setMapTileVariant}
            // 表示設定を外に出しているとき（比較のゲレンデ一覧）は、
            // 同じ切替を地図の中にも出さない
            showTileVariantControl={
              !hasFinalizedFeatures && !hasControlledStyleState
            }
            showHomeButton={!isDetailMap}
            canRotate={canRotate}
            compact={embedded || compactControls}
            followsSheet={followsSheet}
            getSheetInset={getSheetInset}
            onUserMapInteraction={onUserMapInteraction}
            onUserMapZoomInteraction={onUserMapZoomInteraction}
            // 縮尺・出典は +/- の下部へ（スキー場選択の有無で位置が変わらないようにする）。
            // ツールバーが無い小さな地図（compact・embedded）は既存の右下配置のまま。
            // スマホは +/- が出ないため、選択中は操作行・非選択中は右下に出す
            scaleAttribution={
              (showBottomToolbar || (!compactControls && !embedded)) &&
              !isMobile ? (
                <>
                  {/* 左カラムなので縮尺バーは左揃え（短いバーでも左に余白が出ない） */}
                  <MapScaleSlot map={isReady ? map : null} align="start" />
                  <MapAttributionSlot map={isReady ? map : null} />
                </>
              ) : undefined
            }
            // 一覧の地図の右下に出す設定ボタン。標準/航空写真と白黒/カラーの切替が
            // 選択中と同じ場所（右下）からできるようにする
            settingsControl={
              <MapSettingsDialog
                scope="overview"
                settings={mapDisplaySettings}
                variant={mapTileVariant}
                onBackgroundChange={changeOverviewBackground}
              />
            }
          />
        )}
        {hasBottomToolbar || showBottomPreviewStatus
          ? mapTopControls && (
              <div
                {...{ [MAP_TOP_CONTROLS_ATTRIBUTE]: "true" }}
                className="pointer-events-none absolute top-2 left-2 z-[760]"
              >
                <div className="pointer-events-auto">{mapTopControls}</div>
              </div>
            )
          : (hasFinalizedCourses || mapTopControls) &&
            showMapOpenOnlyControl &&
            !embedded && (
              <MapCourseStatusControl
                courseStatusKnown={hasCourseOperatingData(finalizedMapData)}
                checked={showOpenOnly}
                settings={mapDisplaySettings}
                onCheckedChange={setShowOpenOnly}
                onSettingsChange={setMapDisplaySettings}
                shared={mapStatusFilterShared}
                leading={mapTopControls}
                stacked={linkedAreaControl}
                compact={isPreviewMap}
                className={
                  isDetailMap && mapPresentation === "default"
                    ? "top-3 left-16"
                    : mapPresentation === "expanded"
                      ? "top-[calc(env(safe-area-inset-top,0px)+0.75rem)]"
                      : undefined
                }
              />
            )}
        {compactControls && !showBottomToolbar && !showBottomPreviewStatus && (
          // 比較のゲレンデ一覧（下の操作行が無い地図）でも、詳細と同じ縮尺を
          // 右下の出典の上に出し、スキー場の大きさを見比べられるようにする
          <div className="pointer-events-none absolute right-1.5 bottom-6 z-[760]">
            <MapScaleSlot map={isReady ? map : null} />
          </div>
        )}
        {isMobile &&
          !isPreviewMap &&
          !showBottomToolbar &&
          !showBottomPreviewStatus &&
          !compactControls &&
          !embedded && (
            // 非選択のスマホ地図には操作行が無いので、選択中と同じ右下に
            // 縮尺・出典を出す。設定ボタン（h-6=24px）の上 4px に置く。
            // 下シートを重ねる地図では、シートの上端のすぐ上まで下げる
            <div
              className={cn(
                "map-sheet-lift pointer-events-none absolute right-2 z-[750] flex flex-col items-end gap-0.5",
                followsSheet
                  ? "bottom-[calc(env(safe-area-inset-bottom,0px)+2.25rem)]"
                  : "bottom-[calc(env(safe-area-inset-bottom,0px)+5.75rem)]",
              )}
            >
              <MapScaleSlot map={isReady ? map : null} />
              <MapAttributionSlot map={isReady ? map : null} />
            </div>
          )}
        {showBottomPreviewStatus && (
          // 拡大地図の下部パネルと同じ「営業中のみ・投稿・＋投稿」と出典の行。
          // 狭い幅では出典だけを1段上の右端へ逃がし、ボタンに重ねない。
          <div
            {...{ [MAP_BOTTOM_TOOLBAR_ATTRIBUTE]: "true" }}
            className="pointer-events-none absolute inset-x-2 bottom-2 z-[760] flex flex-wrap-reverse items-start justify-between gap-1"
          >
            <MapCourseStatusControl
              placement="bottom"
              compact
              className="static"
              courseStatusKnown={hasCourseOperatingData(finalizedMapData)}
              checked={showOpenOnly}
              settings={mapDisplaySettings}
              onCheckedChange={setShowOpenOnly}
              onSettingsChange={setMapDisplaySettings}
              stacked={linkedAreaControl}
              trailing={
                selectedResortId &&
                !hasFixedCommunityEntries &&
                interactionMode !== "compare" ? (
                  <CommunityMapControls
                    resortId={selectedResortId}
                    enabled={showCommunityPosts}
                    onEnabledChange={communityLayer.setEnabled}
                    available={communityLayer.available}
                    error={communityLayer.summaryError}
                    onRetry={communityLayer.retry}
                  />
                ) : undefined
              }
            />
            <div className="pointer-events-auto ml-auto flex flex-col items-end gap-0.5">
              <MapScaleSlot map={isReady ? map : null} />
              <MapAttributionSlot map={isReady ? map : null} />
            </div>
          </div>
        )}
        {isReady &&
          map &&
          selectedResortId &&
          !embedded &&
          (!isPreviewMap || showBottomPreviewStatus) &&
          interactionMode !== "compare" && (
            <CommunityMapOverlay
              map={map}
              resortId={selectedResortId}
              enabled={showCommunityPosts && mapScreen !== "write"}
              posts={screenCommunityPosts}
              mapData={finalizedMapData}
              filterKey={
                hasFixedCommunityEntries
                  ? "fixed"
                  : `${communityLayer.period}:${communityLayer.kinds.join(",")}`
              }
              highlightOpen={hasFixedCommunityEntries}
            />
          )}
        {isReady &&
          map &&
          selectedResortId &&
          !embedded &&
          isDetailMap &&
          (isBrowseScreen || mapScreen === "camera") && (
            <LiveCameraMapOverlay map={map} resortId={selectedResortId} />
          )}
        {showBottomToolbar && (
          <div
            // 高さは地図側が「コースを潜らせない余白」として読み取る
            {...{ [MAP_BOTTOM_TOOLBAR_ATTRIBUTE]: "true" }}
            className="map-sheet-lift pointer-events-none absolute inset-x-0 bottom-0 z-[750] flex justify-end pb-[calc(env(safe-area-inset-bottom,0px)+0.5rem)] pl-2"
            style={{ paddingRight: `${toolbarRightOverlap + 8}px` }}
          >
            <div
              className="pointer-events-auto flex w-full max-w-[27rem] flex-col gap-1"
              data-map-bottom-panel="true"
            >
              <div
                // PC は、地図の右下に置いた凡例カードの右辺にボタン群を揃える。
                // スマホは凡例カードが画面幅いっぱいなので、ボタン群を左に寄せ、
                // 右端には縮尺・出典を置く（PC の縮尺・出典は +/- の下部）
                className="flex w-full min-w-0 items-end gap-1"
                data-map-action-row="true"
              >
                <div
                  className={cn(
                    "flex min-w-0 flex-1 flex-col gap-1.5",
                    isMobile ? "items-start" : "items-end",
                  )}
                >
                  {linkedAreaControl && isBrowseScreen && (
                    <div
                      className={cn(
                        "flex min-w-0",
                        isMobile ? "justify-start" : "justify-end",
                      )}
                    >
                      {linkedAreaControl}
                    </div>
                  )}
                  <div className="flex min-h-7 min-w-0 flex-nowrap items-center gap-1">
                    {showMapOpenOnlyControl && !embedded && isBrowseScreen && (
                      <MapCourseStatusControl
                        inline
                        courseStatusKnown={hasCourseOperatingData(
                          finalizedMapData,
                        )}
                        checked={showOpenOnly}
                        settings={mapDisplaySettings}
                        onCheckedChange={setShowOpenOnly}
                        onSettingsChange={setMapDisplaySettings}
                      />
                    )}
                    {showCommunityControls &&
                      selectedResortId &&
                      (isBrowseScreen || mapScreen === "feature") && (
                        <CommunityMapControls
                          resortId={selectedResortId}
                          target={communityComposeTarget}
                          enabled={showCommunityPosts}
                          onEnabledChange={communityLayer.setEnabled}
                          available={communityLayer.available}
                          error={communityLayer.summaryError}
                          onRetry={communityLayer.retry}
                        />
                      )}
                  </div>
                </div>
                {isMobile && (
                  <div className="ml-auto flex shrink-0 flex-col items-end gap-0.5">
                    <MapScaleSlot map={isReady ? map : null} />
                    <MapAttributionSlot map={isReady ? map : null} />
                  </div>
                )}
              </div>
              {isBrowseScreen && finalizedToolbar}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
