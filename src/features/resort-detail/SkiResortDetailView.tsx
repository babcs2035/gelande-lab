"use client";

import { Portal } from "@radix-ui/react-portal";
import type { CSSProperties, ReactNode } from "react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { z } from "zod";
import { CommunityComposer } from "@/features/community/CommunityComposer";
import { CommunityFeed } from "@/features/community/CommunityFeed";
import { CommunityMapPreview } from "@/features/community/CommunityMapPreview";
import {
  COMPOSE_EVENT,
  type ComposeMapPhoto,
  type ComposeRequest,
  focusCommunityMapPoint,
  MAP_TARGET_EVENT,
  peekPendingCompose,
  returnFromComposer,
  setCommunityComposeActive,
  setCommunityMapComposePhotos,
  setCommunityMapPickMode,
  setCommunityMapPoint,
  takePendingCompose,
} from "@/features/community/composerEvents";
import type {
  PublicMapEntry,
  ReportMapTarget,
} from "@/features/community/contract";
import {
  communityMapData,
  resortReportMap,
} from "@/features/community/mapData";
import {
  highlightCommunityMapEntry,
  type OpenCommunityPosts,
  openCommunityMapPosts,
  useCommunityMapPostHost,
  useOpenCommunityMapPosts,
} from "@/features/community/mapPostStore";
import {
  type CorrectionLayout,
  type CorrectionLineRef,
  CorrectionPanel,
} from "@/features/corrections/CorrectionPanel";
import {
  CORRECTION_EVENT,
  CORRECTION_QUERY_KEYS,
  type CorrectionRequest,
  correctionRequestFromUrl,
  setCorrectionActive,
} from "@/features/corrections/correctionEvents";
import type { LiftTicketSearchInput } from "@/features/lift-ticket/types";
import { LiveCameraDetail } from "@/features/live-cameras/LiveCameraDetail";
import { LiveCameraTab } from "@/features/live-cameras/LiveCameraTab";
import {
  openLiveCamera,
  revealLiveCameraInTab,
  useOpenLiveCameras,
} from "@/features/live-cameras/openCameraStore";
import { useResortLiveCameras } from "@/features/live-cameras/useResortLiveCameras";
import { useScreenState } from "@/features/map/session/useScreenState";
import type {
  ElevationProfileMapPoint,
  SelectedMapFeature,
} from "@/features/map/types";
import { setMapSheetInset } from "@/features/map/utils/mapSheetInset";
import { ResortLinksTab } from "@/features/resort-links/ResortLinksTab";
import { useBreakpointValue } from "@/hooks/use-breakpoint-value";
import {
  getResortSearchName,
  getResortSearchWordName,
} from "@/lib/resortAliases";
import { cn } from "@/lib/utils";
import { AnimatedPanel } from "@/shared/components/AnimatedPanel";
import { BottomSheet, type SheetSnap } from "@/shared/components/BottomSheet";
import { LoadingSpinner } from "@/shared/components/LoadingSpinner";
import { PanelHeader } from "@/shared/components/PanelHeader";
import { PanelResizeHandle } from "@/shared/components/PanelResizeHandle";
import type { MapSkiResort, NullableSkiResortDetail } from "@/types/skiResorts";
import { DetailTabs } from "./components/DetailTabs";
import { FacilityLinkChips } from "./components/FacilityLinkChips";
import { FinalizedFeatureDetail } from "./components/FinalizedFeatureDetail";
import { MobileDetailHeader } from "./components/MobileDetailHeader";
import { resortFeatureDataOf } from "./components/ResortFeatureChips";
import {
  SimultaneousToggle,
  useSimultaneousView,
} from "./components/SimultaneousToggle";
import { detailStateKey, openDetailOnTab } from "./detailTab";
import type { FacilityLinkTarget } from "./facilityLinks";
import { useBodyScrollLock } from "./hooks/useBodyScrollLock";
import {
  InfoSection,
  OverviewTab,
  TicketsTab,
  WeatherTab,
} from "./tabs/DetailTabContent";
import {
  createFinalizedCourseGroups,
  findSelectedCourseGroup,
} from "./utils/detailMetrics";

type Props = {
  resortData: NullableSkiResortDetail | null;
  /**
   * 一覧（地図用データ）側の同じスキー場。詳細の取得を待たずに
   * 名前と所在地を出すために使う。URL直打ちでも一覧はSSRで届いている。
   */
  resortSummary?: MapSkiResort | null;
  isLoading: boolean;
  isCompareSelected: boolean;
  onToggleCompare: (id: string, selected: boolean) => void;
  selectedFinalizedFeature: SelectedMapFeature | null;
  selectedElevationProfilePoint: ElevationProfileMapPoint | null;
  onSelectedFinalizedFeatureChange: (
    feature: SelectedMapFeature | null,
  ) => void;
  onSelectedElevationProfilePointChange: (
    point: ElevationProfileMapPoint | null,
  ) => void;
  onClose: () => void;
  /** つながっているスキー場・共通券のスキー場の名前を押したときに開く */
  onSelectResort?: (id: string) => void;
  /**
   * スマホの下シートの段。地図は画面いっぱいに出したまま、詳細をその上に重ねる。
   * 地図を動かしたら畳むなどの判断は呼び出し側が持つ。
   */
  mobileSheetSnap?: SheetSnap;
  onMobileSheetSnapChange?: (snap: SheetSnap) => void;
  /**
   * デスクトップで左の地図を全画面にしているか。
   * そのときは説明パネルを畳んで地図を見せ、コースを選んだときだけ
   * 右側に小さく重ねて出す。
   */
  isDesktopMapExpanded?: boolean;
  /** 検索画面で指定した料金計算の条件。料金タブの最初の入力にする */
  liftTicketInput?: LiftTicketSearchInput;
  /** 絞り込みで選んだ施設のうち、開く先があるもの。見出しにチップで出す */
  facilityTargets?: readonly FacilityLinkTarget[];
};

/**
 * 詳細のタブ。6つ並ぶので、名前は3文字までにする（320px のスマホでも1列に収める）。
 * 「カメラ」はカメラのあるスキー場にだけ出す
 */
const ALL_TABS = ["概要", "料金", "天気", "カメラ", "リンク", "投稿"] as const;
const tabSchema = z.enum(ALL_TABS);
const TABS_WITHOUT_CAMERA = ALL_TABS.filter(tab => tab !== "カメラ");
const detailTabs = (hasCameras: boolean): string[] =>
  hasCameras ? [...ALL_TABS] : TABS_WITHOUT_CAMERA;
/** 全開にしたスマホの下シートの上端。地図をわずかに残し、シートだと分かるようにする */
const MOBILE_SHEET_TOP = "calc(env(safe-area-inset-top, 0px) + 0.5rem)";
const noop = () => undefined;
const NO_FACILITY_TARGETS: readonly FacilityLinkTarget[] = [];

/**
 * 詳細データの取得待ちに出す中身（PC の右パネル）。
 * 一覧側のデータで名前が分かるので、見出し（名前・所在地・閉じる・比較に追加）は
 * 読み込み後と同じ InfoSection をそのまま出し、本文だけスピナーにする。
 * 別物のレイアウトを挟むと、詳細が届いた瞬間に見出しが動いてしまう。
 */
const DetailLoadingPanel = ({
  summary,
  isCompareSelected,
  onToggleCompare,
  onClose,
  onCancelCompose,
  facilityLinks,
}: {
  summary: MapSkiResort | null;
  isCompareSelected: boolean;
  onToggleCompare: (id: string, selected: boolean) => void;
  onClose: () => void;
  /**
   * 投稿・編集のURLで開いたとき。詳細の見出しを挟まず、投稿画面の読み込み中と
   * 同じ見出しを出す（届いたら投稿画面がそのまま引き継ぐ）。
   */
  onCancelCompose?: () => void;
  facilityLinks?: ReactNode;
}) => (
  <div
    className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-white"
    aria-live="polite"
    aria-busy="true"
  >
    {onCancelCompose && (
      <PanelHeader
        title="現地レポート"
        onClose={onCancelCompose}
        closeLabel="投稿を閉じる"
      />
    )}
    {!onCancelCompose && summary && (
      <InfoSection
        resort={{
          id: summary.id,
          nameJa: summary.nameJa,
          nameRuby: summary.nameRuby,
          formerNames: summary.formerNames,
          prefecture: summary.prefecture,
          town: summary.town,
          yukiMagi: Boolean(summary.yukiMagiId),
          hasEvCharger: Boolean(summary.evChargerSummary),
        }}
        isCompareSelected={isCompareSelected}
        onToggleCompare={onToggleCompare}
        onClose={onClose}
        facilityLinks={facilityLinks}
      />
    )}
    <LoadingSpinner className="min-h-0 flex-1 bg-white" />
  </div>
);

/**
 * スキー場の詳細情報を表示するレスポンシブ対応モーダル
 */
export const SkiResortDetailView = ({
  resortData,
  resortSummary = null,
  isLoading,
  isCompareSelected,
  onToggleCompare,
  selectedFinalizedFeature,
  selectedElevationProfilePoint,
  onSelectedFinalizedFeatureChange,
  onSelectedElevationProfilePointChange,
  onClose,
  onSelectResort,
  mobileSheetSnap = "half",
  onMobileSheetSnapChange = noop,
  isDesktopMapExpanded = false,
  liftTicketInput,
  facilityTargets = NO_FACILITY_TARGETS,
}: Props) => {
  // 「〇〇も同時に表示」中は、地図と地図で選んだ線の詳細を組全体で扱う
  const simultaneous = useSimultaneousView(resortData ?? null);
  const displayedMapData = simultaneous.mapData;
  const stateKey = detailStateKey(resortData?.id);
  const [storedTab, setActiveTab] = useScreenState<string>(
    `${stateKey}:tab`,
    tabSchema,
    ALL_TABS[0],
  );
  const facilityLinks = (
    <FacilityLinkChips
      targets={facilityTargets}
      onOpenTab={tab => {
        // 読み込み中は「読み込み中」の画面状態なので、届いたスキー場の画面にも書いておく
        if (resortSummary?.id) openDetailOnTab(resortSummary.id, tab);
        setActiveTab(tab);
      }}
    />
  );
  // カメラの一覧は詳細と並んで読み始める。読み込み中のタブの行も、分かっていれば
  // 「カメラ」込みで出し、届いたときにタブが詰め直されないようにする
  const summaryCameraCount = useResortLiveCameras(
    resortData?.id ?? resortSummary?.id,
  ).length;
  const isSidePanel = useBreakpointValue({ base: false, md: true }) ?? false;
  // 右メニュー（詳細パネル）の幅をドラッグで変えたとき、CSS 変数を更新し
  // localStorage に保存する。リサイズハンドルはデスクトップのみ。
  const handlePanelResize = useCallback((width: number) => {
    const root = document.documentElement;
    root.style.setProperty("--desktop-detail-panel-width", `${width}px`);
    try {
      window.localStorage.setItem("rusutsu.detailPanelWidth.v1", String(width));
    } catch {
      // 保存できない環境（private mode 等）ではデフォルト幅のまま使う
    }
  }, []);
  // 初回マウント時に保存済み幅を復元する。未保存なら CSS 変数のデフォルト値を使う。
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem("rusutsu.detailPanelWidth.v1");
    } catch {
      stored = null;
    }
    if (stored !== null && /^\d+$/u.test(stored)) {
      document.documentElement.style.setProperty(
        "--desktop-detail-panel-width",
        `${stored}px`,
      );
    }
  }, []);
  // 概要タブのコース・リフト畳み込みの開閉状態。詳細パネル表示で
  // OverviewTab がアンマウントされても失われないよう、親（こちら）で保持する。
  const [slopeCollapsibleOpen, setSlopeCollapsibleOpen] = useState({
    course: false,
    lift: false,
  });
  const handleSlopeCollapsibleToggle = (
    key: "course" | "lift",
    open: boolean,
  ) => setSlopeCollapsibleOpen(prev => ({ ...prev, [key]: open }));
  const [composeRequest, setComposeRequest] = useState<ComposeRequest | null>(
    null,
  );
  const [composeTarget, setComposeTarget] = useState<ReportMapTarget | null>(
    null,
  );
  // 投稿・編集を頼まれて（URLまたは自分の投稿一覧から）、詳細の到着を
  // 待っている間。詳細画面を挟まずに投稿画面の読み込み中を出す。
  const [composePending, setComposePending] = useState(false);
  const summaryId = resortSummary?.id;
  // 描画前に決めて、詳細の見出しが一瞬出るのを防ぐ
  useLayoutEffect(() => {
    setComposePending(
      Boolean(peekPendingCompose(summaryId)) ||
        new URL(window.location.href).searchParams.get("compose") === "1",
    );
  }, [summaryId]);
  // 「情報を修正」。投稿と同じく、詳細パネルを入力画面に切り替える
  const [correctionRequest, setCorrectionRequest] =
    useState<CorrectionRequest | null>(null);
  const [correctionLayout, setCorrectionLayout] =
    useState<CorrectionLayout>("form");
  const [correctionMapHost, setCorrectionMapHost] =
    useState<HTMLElement | null>(null);
  const correctingRef = useRef(false);
  correctingRef.current = correctionRequest != null;
  const composeResortId = resortData?.id;
  const composeResortIds = useRef<string[]>([]);
  composeResortIds.current = [
    composeResortId ?? "",
    ...simultaneous.partners.map(partner => partner.id),
  ];
  const handlePickMode = useCallback(
    (mode: "POINT" | null) => {
      if (composeResortId) setCommunityMapPickMode(composeResortId, mode);
    },
    [composeResortId],
  );
  const handleMapPoint = useCallback(
    (point: [number, number] | null) => {
      if (composeResortId) setCommunityMapPoint(composeResortId, point);
    },
    [composeResortId],
  );
  const handleMapPointFocus = useCallback(
    (
      point: [number, number],
      reveal?: boolean,
      points?: [number, number][],
    ) => {
      if (composeResortId)
        focusCommunityMapPoint(composeResortId, point, reveal, points);
    },
    [composeResortId],
  );
  const handleMapPhotos = useCallback(
    (photos: ComposeMapPhoto[]) => {
      if (composeResortId)
        setCommunityMapComposePhotos(composeResortId, photos);
    },
    [composeResortId],
  );
  useEffect(() => {
    setComposeRequest(null);
    setComposeTarget(null);
    setCorrectionRequest(null);
    if (!composeResortId) return;
    const open = (event: Event) => {
      const request = (event as CustomEvent<ComposeRequest>).detail;
      if (!request || !composeResortIds.current.includes(request.resortId))
        return;
      event.preventDefault();
      if (correctingRef.current) return;
      if (request.target) setComposeTarget(request.target);
      setComposeRequest(current =>
        current && !request.postId ? current : request,
      );
    };
    const pick = (event: Event) => {
      const detail = (
        event as CustomEvent<{ resortId: string; target: ReportMapTarget }>
      ).detail;
      if (detail?.resortId === composeResortId) setComposeTarget(detail.target);
    };
    // 修正中に投稿を開くと入力した修正が消えるので、修正を閉じるまで受け付けない
    const openCorrection = (event: Event) => {
      const request = (event as CustomEvent<CorrectionRequest>).detail;
      if (request?.resortId !== composeResortId) return;
      event.preventDefault();
      setCorrectionRequest(current => current ?? request);
    };
    window.addEventListener(COMPOSE_EVENT, open);
    window.addEventListener(MAP_TARGET_EVENT, pick);
    window.addEventListener(CORRECTION_EVENT, openCorrection);
    const url = new URL(window.location.href);
    setCorrectionRequest(correctionRequestFromUrl(composeResortId, url));
    setComposePending(false);
    const pending = takePendingCompose(composeResortId);
    if (pending) setComposeRequest(pending);
    else if (url.searchParams.get("compose") === "1") {
      const courseId = url.searchParams.get("courseId");
      const liftId = url.searchParams.get("liftId");
      setComposeRequest({
        resortId: composeResortId,
        postId: url.searchParams.get("edit") ?? undefined,
        target: courseId
          ? { kind: "COURSE", id: courseId }
          : liftId
            ? { kind: "LIFT", id: liftId }
            : undefined,
      });
    }
    return () => {
      window.removeEventListener(COMPOSE_EVENT, open);
      window.removeEventListener(MAP_TARGET_EVENT, pick);
      window.removeEventListener(CORRECTION_EVENT, openCorrection);
      setCommunityMapPickMode(composeResortId, null);
      // 修正中に別のスキー場へ移ったら、移った先で修正パネルが開かないようURLの印を消す
      if (correctingRef.current) {
        const current = new URL(window.location.href);
        for (const key of CORRECTION_QUERY_KEYS)
          current.searchParams.delete(key);
        window.history.replaceState(
          window.history.state,
          "",
          current.pathname + current.search + current.hash,
        );
      }
    };
  }, [composeResortId]);
  // 投稿中に地図で選んだコース・リフトは投稿の対象にする。閉じたら、
  // 投稿を始める前の選択に戻して元の詳細を出す。
  const selectionBeforeCompose = useRef<SelectedMapFeature | null>(null);
  const composing = composeRequest != null;
  const latestSelection = useRef(selectedFinalizedFeature);
  latestSelection.current = selectedFinalizedFeature;
  useEffect(() => {
    if (composing) selectionBeforeCompose.current = latestSelection.current;
  }, [composing]);
  const composeFeatureKey =
    composing && selectedFinalizedFeature
      ? `${selectedFinalizedFeature.kind}:${selectedFinalizedFeature.id}`
      : null;
  const composeCourseFeatures = displayedMapData?.courses?.features;
  // 投稿で選べるコース・リフトは、詳細の地図で読み込み済みのものから作る
  const composeMapData = useMemo(
    () =>
      resortData
        ? {
            ...communityMapData(
              resortData.nameJa,
              [resortData.longitude, resortData.latitude],
              displayedMapData,
            ),
            resorts: simultaneous.communityResorts,
          }
        : null,
    [resortData, displayedMapData, simultaneous.communityResorts],
  );
  useEffect(() => {
    if (!composeFeatureKey) return;
    const feature = latestSelection.current;
    if (!feature) return;
    if (feature.kind === "lift") {
      setComposeTarget({ kind: "LIFT", id: feature.id });
      return;
    }
    const group = findSelectedCourseGroup(
      createFinalizedCourseGroups(composeCourseFeatures ?? []),
      feature,
    );
    if (group) setComposeTarget({ kind: "COURSE", id: group.id });
  }, [composeCourseFeatures, composeFeatureKey]);
  const handleComposeTargetChange = useCallback(
    (target: { kind: "COURSE" | "LIFT"; id: string } | null) => {
      const current = latestSelection.current;
      if (!target) {
        if (current) onSelectedFinalizedFeatureChange(null);
        return;
      }
      const kind = target.kind === "LIFT" ? "lift" : "course";
      if (current?.kind === kind && current.id === target.id) return;
      onSelectedFinalizedFeatureChange({ kind, id: target.id });
    },
    [onSelectedFinalizedFeatureChange],
  );
  const clearComposeUrl = () => {
    const url = new URL(window.location.href);
    for (const key of ["compose", "edit", "courseId", "liftId"])
      url.searchParams.delete(key);
    window.history.replaceState(
      window.history.state,
      "",
      url.pathname + url.search + url.hash,
    );
  };
  const closeComposer = () => {
    returnFromComposer(composeRequest?.returnTo);
    clearComposeUrl();
    handlePickMode(null);
    setComposeRequest(null);
    setComposeTarget(null);
    onSelectedFinalizedFeatureChange(selectionBeforeCompose.current);
  };
  const activeComposerResortId = composeRequest ? composeResortId : undefined;
  useEffect(() => {
    if (!composeRequest) return;
    const url = new URL(window.location.href);
    url.searchParams.set("compose", "1");
    for (const key of ["edit", "courseId", "liftId"])
      url.searchParams.delete(key);
    if (composeRequest.postId)
      url.searchParams.set("edit", composeRequest.postId);
    if (composeRequest.target)
      url.searchParams.set(
        composeRequest.target.kind === "COURSE" ? "courseId" : "liftId",
        composeRequest.target.id,
      );
    window.history.replaceState(
      window.history.state,
      "",
      url.pathname + url.search + url.hash,
    );
  }, [composeRequest]);
  // 読み込み中から投稿中として扱い、スマホ上部のスキー場見出しを出さない
  const pendingComposerResortId =
    composePending && !resortData ? resortSummary?.id : undefined;
  useLayoutEffect(() => {
    if (!pendingComposerResortId) return;
    const resortId = pendingComposerResortId;
    setCommunityComposeActive(resortId, true);
    return () => {
      setCommunityComposeActive(resortId, false);
    };
  }, [pendingComposerResortId]);
  useEffect(() => {
    if (!activeComposerResortId) return;
    const resortId = activeComposerResortId;
    setCommunityComposeActive(resortId, true);
    return () => {
      setCommunityComposeActive(resortId, false);
    };
  }, [activeComposerResortId]);

  // --- 情報を修正 ---------------------------------------------------------
  const correcting = correctionRequest != null;
  const correctionResortId = correcting ? composeResortId : undefined;
  // 修正を始める前の選択。閉じたら元の詳細に戻す
  const selectionBeforeCorrection = useRef<SelectedMapFeature | null>(null);
  useEffect(() => {
    if (correcting) selectionBeforeCorrection.current = latestSelection.current;
    else setCorrectionLayout("form");
  }, [correcting]);
  useEffect(() => {
    if (!correctionResortId) return;
    setCorrectionActive(correctionResortId, true);
    return () => setCorrectionActive(correctionResortId, false);
  }, [correctionResortId]);
  useEffect(() => {
    if (!correctionRequest) return;
    const url = new URL(window.location.href);
    for (const key of CORRECTION_QUERY_KEYS) url.searchParams.delete(key);
    url.searchParams.set("correct", "1");
    if (correctionRequest.target?.ids.length)
      url.searchParams.set(
        correctionRequest.target.kind === "slope"
          ? "correctCourse"
          : "correctLift",
        correctionRequest.target.ids.join(","),
      );
    window.history.replaceState(
      window.history.state,
      "",
      url.pathname + url.search + url.hash,
    );
  }, [correctionRequest]);
  const closeCorrection = () => {
    const url = new URL(window.location.href);
    for (const key of CORRECTION_QUERY_KEYS) url.searchParams.delete(key);
    window.history.replaceState(
      window.history.state,
      "",
      url.pathname + url.search + url.hash,
    );
    setCorrectionRequest(null);
    correctionLine.current = null;
    onSelectedFinalizedFeatureChange(selectionBeforeCorrection.current);
  };
  // 修正パネルが一覧で開いた線。分かれたコースのどの線かを覚えておく
  const correctionLine = useRef<CorrectionLineRef | null>(null);
  const correctionCourses = displayedMapData?.courses?.features;
  const selectedCorrectionLine = useMemo<CorrectionLineRef | null>(() => {
    if (!correcting || !selectedFinalizedFeature) return null;
    if (selectedFinalizedFeature.kind === "lift")
      return { kind: "lift", id: selectedFinalizedFeature.id };
    const group = findSelectedCourseGroup(
      createFinalizedCourseGroups(correctionCourses ?? []),
      selectedFinalizedFeature,
    );
    // 地図の選択はコースのまとまり。パネルが開いている線がその中にあればそれを指す
    const course =
      group?.courses.find(item => item.id === correctionLine.current?.id) ??
      group?.courses[0];
    return course ? { kind: "slope", id: course.id } : null;
  }, [correcting, correctionCourses, selectedFinalizedFeature]);
  const handleCorrectionLineChange = useCallback(
    (line: CorrectionLineRef | null) => {
      correctionLine.current = line;
      const current = latestSelection.current;
      if (!line) {
        if (current) onSelectedFinalizedFeatureChange(null);
        return;
      }
      if (line.kind === "lift") {
        if (current?.kind !== "lift" || current.id !== line.id)
          onSelectedFinalizedFeatureChange({ kind: "lift", id: line.id });
        return;
      }
      const course = correctionCourses?.find(item => item.id === line.id);
      if (!course) return;
      if (current?.kind !== "course" || current.id !== course.groupId)
        onSelectedFinalizedFeatureChange({
          kind: "course",
          id: course.groupId,
        });
    },
    [correctionCourses, onSelectedFinalizedFeatureChange],
  );

  // 地図で開いた投稿は、コースを選んだときと同じ場所（スマホは地図の下、
  // PCは右パネル）に出す。コースの選択・投稿の開始とは同時に開かない。
  const { open: openPosts } = useOpenCommunityMapPosts(composeResortId);
  useCommunityMapPostHost(composeResortId, true);
  const openPostsKey = openPosts?.key;
  // 投稿の「詳細」で開いたコース・リフト。その詳細を×で閉じたら、元の投稿へ戻す
  const postReturn = useRef<{
    open: OpenCommunityPosts;
    entryId: string;
    feature: SelectedMapFeature;
  } | null>(null);
  // 別のコース・リフトに選び直したら、戻り先は忘れる
  useEffect(() => {
    const back = postReturn.current;
    if (
      back &&
      (back.feature.kind !== selectedFinalizedFeature?.kind ||
        back.feature.id !== selectedFinalizedFeature.id)
    )
      postReturn.current = null;
  }, [selectedFinalizedFeature]);
  // コース・リフトの詳細から開いた投稿。投稿を×で閉じたら、その詳細へ戻す
  // （閉じたら開く前の画面に戻る）
  const featureReturn = useRef<SelectedMapFeature | null>(null);
  const hadOpenPosts = useRef(false);
  const restoringPost = useRef(false);
  useEffect(() => {
    const wasOpen = hadOpenPosts.current;
    hadOpenPosts.current = Boolean(openPostsKey);
    if (!openPostsKey) {
      // 投稿の「詳細」でコース・リフトへ移っている間は、戻り先を持ち続ける
      if (!postReturn.current) featureReturn.current = null;
      return;
    }
    const current = latestSelection.current;
    if (!wasOpen) {
      // 「詳細」から投稿へ戻ったときは、最初の戻り先のまま
      if (!restoringPost.current) featureReturn.current = current;
      restoringPost.current = false;
    }
    if (current) onSelectedFinalizedFeatureChange(null);
  }, [onSelectedFinalizedFeatureChange, openPostsKey]);
  useEffect(() => {
    if (
      composeResortId &&
      (selectedFinalizedFeature || composing || correcting)
    )
      openCommunityMapPosts(composeResortId, null);
  }, [composeResortId, composing, correcting, selectedFinalizedFeature]);

  // 地図の印で開いたライブカメラも、投稿1件と同じ場所に出す。
  // コース・投稿を選んだら・投稿や修正を始めたら閉じる。地図の印は「探す」画面にしか
  // 出ないので、閉じたらスキー場のタブへ戻る
  const openCameras = useOpenLiveCameras(composeResortId);
  const openCameraId = openCameras?.cameraIds.join(",") ?? null;
  useEffect(() => {
    if (
      composeResortId &&
      (selectedFinalizedFeature || composing || correcting || openPostsKey)
    )
      openLiveCamera(composeResortId, null);
  }, [
    composeResortId,
    composing,
    correcting,
    openPostsKey,
    selectedFinalizedFeature,
  ]);
  // 詳細を閉じた・別のスキー場へ移ったら閉じる（戻ってきたときに開き直さない）
  useEffect(() => {
    if (!composeResortId) return;
    return () => openLiveCamera(composeResortId, null);
  }, [composeResortId]);

  useBodyScrollLock();

  // --- スマホの下シート ----------------------------------------------------
  const [mobileSheetInset, setMobileSheetInset] = useState(0);
  const handleMobileSheetInset = useCallback(
    (inset: number, settled: boolean, covered: boolean) => {
      setMapSheetInset(inset, settled, covered);
      // 修正用の地図は、シートの上に見えている範囲に合わせて置く
      if (settled) setMobileSheetInset(inset);
    },
    [],
  );
  const latestSheet = useRef({ mobileSheetSnap, onMobileSheetSnapChange });
  latestSheet.current = { mobileSheetSnap, onMobileSheetSnapChange };
  // 修正は、入力が主役の画面では全開、地図で位置を直す画面では中段にして地図を出す
  useEffect(() => {
    if (isSidePanel || !correcting) return;
    latestSheet.current.onMobileSheetSnapChange(
      correctionLayout === "form" ? "full" : "half",
    );
  }, [correcting, correctionLayout, isSidePanel]);
  // 地図の印で開いた投稿は、畳んでいても全開でも中段にする。
  // 上半分の地図に印、下半分に投稿が出る (コースを選んだときと同じ)
  useEffect(() => {
    if (isSidePanel || !openPostsKey) return;
    if (latestSheet.current.mobileSheetSnap !== "half")
      latestSheet.current.onMobileSheetSnapChange("half");
  }, [isSidePanel, openPostsKey]);
  // 地図の印で開いたカメラも、投稿1件と同じく中段にする (上に地図の印、下に映像)
  useEffect(() => {
    if (isSidePanel || !openCameraId) return;
    if (latestSheet.current.mobileSheetSnap !== "half")
      latestSheet.current.onMobileSheetSnapChange("half");
  }, [isSidePanel, openCameraId]);
  // 投稿は、畳んだままでは入力欄が見えないので中段まで広げる
  useEffect(() => {
    if (isSidePanel || !composing) return;
    if (latestSheet.current.mobileSheetSnap === "peek")
      latestSheet.current.onMobileSheetSnapChange("half");
  }, [composing, isSidePanel]);
  // 読み込み中・読み込み後・投稿・修正のどれでも、同じシートの中身だけを差し替える。
  // 別の部品として描くと、詳細が届いた瞬間にシートが作り直され、下からもう一度
  // 出てきてしまう。key を揃えて、描く場所が変わっても同じシートを使い続ける
  // 位置の修正だけは、上の地図を見ながら下の一覧を送る（中段でも中身を送れる）。
  // 投稿の入力はほかの画面と同じく、上に払うとシートが広がる
  const mobileSheetScrollAtHalf = correcting && correctionLayout !== "form";
  const renderMobileSheet = (content: ReactNode) => (
    <BottomSheet
      key="mobile-detail-sheet"
      label="スキー場の詳細"
      snap={mobileSheetSnap}
      onSnapChange={onMobileSheetSnapChange}
      top={MOBILE_SHEET_TOP}
      scrollAtHalf={mobileSheetScrollAtHalf}
      onInsetChange={handleMobileSheetInset}
    >
      <div
        data-ski-resort-detail-panel="true"
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        {content}
      </div>
    </BottomSheet>
  );

  if (isLoading || !resortData) {
    const cancelPendingCompose = composePending
      ? () => {
          returnFromComposer(takePendingCompose(summaryId)?.returnTo);
          clearComposeUrl();
          setComposePending(false);
        }
      : undefined;
    if (!isSidePanel)
      // 読み込み中も本体と同じシート・同じ見出しを出し、届いたら本文だけ差し替える
      return (
        <>
          {renderMobileSheet(
            <div
              className="flex min-h-0 flex-1 flex-col"
              aria-live="polite"
              aria-busy="true"
            >
              {cancelPendingCompose ? (
                <PanelHeader
                  title="現地レポート"
                  onClose={cancelPendingCompose}
                  closeLabel="投稿を閉じる"
                />
              ) : (
                <MobileDetailHeader
                  resortId={resortSummary?.id ?? null}
                  name={resortSummary?.nameJa ?? "読み込み中"}
                  nameRuby={resortSummary?.nameRuby ?? null}
                  formerNames={resortSummary?.formerNames ?? []}
                  prefecture={resortSummary?.prefecture ?? ""}
                  town={resortSummary?.town ?? ""}
                  hasYukiMagi={Boolean(resortSummary?.yukiMagiId)}
                  hasEvCharger={Boolean(resortSummary?.evChargerSummary)}
                  features={null}
                  facilityLinks={facilityLinks}
                  onClose={onClose}
                />
              )}
              {/* 届く前からタブの行を出し、畳んだときの高さを変えない */}
              {!cancelPendingCompose && (
                <div data-sheet-peek="true" inert className="shrink-0">
                  <DetailTabs
                    tabs={detailTabs(summaryCameraCount > 0)}
                    activeTab={ALL_TABS[0]}
                    onTabChange={noop}
                  />
                </div>
              )}
              {/* シートは下が画面の外に出るので、縦の中央ではなく上に置く */}
              <LoadingSpinner className="h-40 shrink-0 bg-white" />
            </div>,
          )}
        </>
      );
    return (
      <Portal>
        <div className="fixed inset-0 z-[60] hidden md:flex md:justify-end pointer-events-none">
          <div
            className="absolute inset-0 bg-transparent pointer-events-none"
            aria-hidden="true"
          />
          <AnimatedPanel
            data-ski-resort-detail-panel="true"
            visible={isSidePanel}
            contentClassName="@container/resort-detail relative z-10 flex h-full max-h-none w-[var(--desktop-detail-panel-width)] max-w-none flex-col overflow-hidden bg-white border border-gray-200 pointer-events-auto shadow-2xl"
          >
            <DetailLoadingPanel
              summary={resortSummary}
              isCompareSelected={isCompareSelected}
              onToggleCompare={onToggleCompare}
              onClose={onClose}
              onCancelCompose={cancelPendingCompose}
              facilityLinks={facilityLinks}
            />
          </AnimatedPanel>
        </div>
      </Portal>
    );
  }

  const resort = resortData;
  const tabs = detailTabs((resort.liveCameraCount ?? summaryCameraCount) > 0);
  // 保存されたタブが今の一覧に無いときは先頭を出す
  const activeTab = tabs.includes(storedTab) ? storedTab : tabs[0];
  const resortInfo = {
    id: resort.id,
    nameJa: resort.nameJa,
    nameRuby: resort.nameRuby,
    formerNames: resort.formerNames,
    prefecture: resort.prefecture,
    town: resort.town,
    yukiMagi: Boolean(resort.yukiMagi),
    features: resortFeatureDataOf(resort),
  };
  // 「〇〇も同時に表示」は、地図（「営業中のみ」の上）と、効くタブの中に置く。
  // どちらも同じ選択を見ていて、片方を変えるともう片方も変わる。
  // タブの中では、本文を送っても見えるよう、タブのすぐ下に貼り付く帯にする。
  // 見出し（名前とタブの間）には置かない。スマホで畳んだシートの高さが増える
  const simultaneousControl = resort.simultaneousOptions?.length ? (
    <SimultaneousToggle
      resort={resort}
      onSelectResort={onSelectResort}
      size="header"
      className="shadow-none"
    />
  ) : null;
  // リンク・カメラは同時表示で中身が変わらないので出さない
  const showsSimultaneousBar =
    activeTab !== "リンク" &&
    activeTab !== "カメラ" &&
    Boolean(simultaneousControl);
  // 概要タブで開いたコース・リフトの見出しを貼り付ける位置（OverviewTab が読む）。
  // PC はタブ（40px）の下、スマホは送る領域の上端。「〇〇も同時に表示」の帯
  // （PC は h-8＋上下 6px＋線 1px で 45px、スマホは h-7 で 41px）があればその下にする
  const stickyTopStyle = (base: string, bar: string) =>
    ({
      "--detail-sticky-top": showsSimultaneousBar
        ? `calc(${base} + ${bar})`
        : base,
    }) as CSSProperties;
  const simultaneousBar = (stickyClassName: string) =>
    showsSimultaneousBar ? (
      <div
        className={cn(
          "sticky z-10 border-b border-gray-200 bg-white px-3 py-1.5",
          stickyClassName,
        )}
      >
        {simultaneousControl}
      </div>
    ) : null;
  const desktopDetailHeader = (
    <InfoSection
      resort={resortInfo}
      isCompareSelected={isCompareSelected}
      onToggleCompare={onToggleCompare}
      onClose={onClose}
      facilityLinks={facilityLinks}
    />
  );
  const finalizedCourseGroups = createFinalizedCourseGroups(
    displayedMapData?.courses?.features ?? [],
  );
  const selectedCourseGroup = findSelectedCourseGroup(
    finalizedCourseGroups,
    selectedFinalizedFeature,
  );
  const selectedLift =
    selectedFinalizedFeature?.kind === "lift"
      ? (displayedMapData?.lifts?.features.find(
          lift => lift.id === selectedFinalizedFeature.id,
        ) ?? null)
      : null;
  // 一覧は概要タブに常時表示されるので、詳細を閉じたら選択を解除するだけでよい
  const closeFeatureDetail = () => {
    const back = postReturn.current;
    postReturn.current = null;
    onSelectedFinalizedFeatureChange(null);
    onSelectedElevationProfilePointChange(null);
    // 投稿の「詳細」から来て、そのまま閉じたときは元の投稿へ戻す
    if (
      back &&
      back.feature.kind === selectedFinalizedFeature?.kind &&
      back.feature.id === selectedFinalizedFeature.id
    ) {
      restoringPost.current = true;
      openCommunityMapPosts(resort.id, {
        ...back.open,
        selectedId: back.entryId,
      });
    }
  };
  const renderFeatureDetail = () =>
    selectedCourseGroup || selectedLift ? (
      <FinalizedFeatureDetail
        resortId={resort.id}
        mapData={displayedMapData}
        courseGroup={selectedCourseGroup}
        lift={selectedLift}
        resortLabelName={getResortSearchName(
          resort.id,
          resort.nameJa,
          resort.shortName,
        )}
        resortSearchWordName={getResortSearchWordName(resort.id, resort.nameJa)}
        courseObservedAt={displayedMapData?.courses?.observedAt}
        liftObservedAt={displayedMapData?.lifts?.observedAt}
        courseSourceUrls={displayedMapData?.courses?.sourceUrls ?? []}
        courseVerificationStatus={displayedMapData?.courses?.verificationStatus}
        liftSourceUrls={displayedMapData?.lifts?.sourceUrls ?? []}
        selectedElevationProfilePoint={selectedElevationProfilePoint}
        onSelectedElevationProfilePointChange={
          onSelectedElevationProfilePointChange
        }
        onClose={closeFeatureDetail}
      />
    ) : null;
  const renderTabPanels = () => (
    <div className="relative">
      {activeTab === "概要" && (
        <OverviewTab
          resort={resort}
          selectedFinalizedFeature={selectedFinalizedFeature}
          onSelectedFinalizedFeatureChange={onSelectedFinalizedFeatureChange}
          collapsibleOpen={slopeCollapsibleOpen}
          onCollapsibleToggle={handleSlopeCollapsibleToggle}
        />
      )}
      {activeTab === "料金" && (
        <TicketsTab resort={resort} searchInput={liftTicketInput} />
      )}
      {activeTab === "天気" && <WeatherTab resort={resort} />}
      {activeTab === "カメラ" && <LiveCameraTab resortId={resort.id} />}
      {activeTab === "リンク" && <ResortLinksTab resort={resort} />}
      {/* 外側の余白はほかのタブと同じ（タブ本文の枠が持つ） */}
      {activeTab === "投稿" && (
        <CommunityFeed
          resortId={resort.id}
          resortIds={simultaneous.partners.map(partner => partner.id)}
          openOnMap
          correctable
        />
      )}
    </div>
  );

  const composer =
    composeRequest &&
    composeResortIds.current.includes(composeRequest.resortId) &&
    composeMapData ? (
      <div
        className="flex h-full min-h-0 flex-col"
        role="region"
        aria-label="現地レポートの投稿パネル"
      >
        <div className="min-h-0 flex-1">
          <CommunityComposer
            key={`${composeRequest.resortId}:${composeRequest.postId ?? "new"}`}
            resortId={composeRequest.resortId}
            mapData={
              composeRequest.postId
                ? resortReportMap(composeMapData, composeRequest.resortId)
                : composeMapData
            }
            postId={composeRequest.postId}
            embedded
            onClose={closeComposer}
            onStartNew={() => setComposeRequest({ resortId: resort.id })}
            initialTarget={composeRequest.target}
            selectedMapTarget={composeTarget}
            onMapPickModeChange={handlePickMode}
            onMapPointChange={handleMapPoint}
            onMapPhotosChange={handleMapPhotos}
            onMapPointFocus={handleMapPointFocus}
            onTargetChange={handleComposeTargetChange}
            allowPreview={process.env.NODE_ENV === "development"}
          />
        </div>
      </div>
    ) : null;
  const correction =
    correctionRequest && correctionRequest.resortId === resort.id ? (
      <CorrectionPanel
        key={`${resort.id}:${correctionRequest.target?.ids.join(",") ?? "all"}`}
        resortId={resort.id}
        center={[resort.longitude, resort.latitude]}
        target={correctionRequest.target}
        compact={!isSidePanel}
        mapHost={correctionMapHost}
        selectedLine={selectedCorrectionLine}
        onSelectedLineChange={handleCorrectionLineChange}
        onLayoutChange={setCorrectionLayout}
        onClose={closeCorrection}
      />
    ) : null;
  // 位置を直す間は、いつもの地図の上に編集用の地図を重ねる。
  // いつもの地図は作り直さず、閉じたら元の表示のまま戻る。
  const correctionMapActive =
    Boolean(correction) && correctionLayout !== "form";
  // 投稿の「詳細」は、そのコース・リフトの詳細を開く。詳細を×で閉じると投稿へ戻る
  const postTargetDetail = (entry: PublicMapEntry) => {
    const course = entry.courseId
      ? correctionCourses?.find(item => item.groupId === entry.courseId)
      : undefined;
    const lift =
      !course && entry.liftId
        ? displayedMapData?.lifts?.features.find(
            item => item.id === entry.liftId,
          )
        : undefined;
    const feature: SelectedMapFeature | null = course
      ? { kind: "course", id: course.groupId }
      : lift
        ? { kind: "lift", id: lift.id }
        : null;
    if (!feature) return null;
    return () => {
      if (openPosts)
        postReturn.current = { open: openPosts, entryId: entry.id, feature };
      onSelectedFinalizedFeatureChange(feature);
    };
  };
  const postDetail = openPosts ? (
    <CommunityMapPreview
      key={openPosts.key}
      posts={openPosts.posts}
      initialSelectedId={openPosts.selectedId}
      dayPosts={openPosts.day}
      onSelect={entry => highlightCommunityMapEntry(resort.id, entry)}
      onClose={() => {
        const feature = featureReturn.current;
        featureReturn.current = null;
        openCommunityMapPosts(resort.id, null);
        if (feature) onSelectedFinalizedFeatureChange(feature);
      }}
      targetDetail={postTargetDetail}
    />
  ) : null;
  const cameraDetail = openCameraId ? (
    <LiveCameraDetail
      key={openCameraId}
      resortId={resort.id}
      cameraIds={openCameras?.cameraIds ?? []}
      onClose={() => openLiveCamera(resort.id, null)}
      onShowAll={cameraId => {
        revealLiveCameraInTab(resort.id, cameraId);
        openLiveCamera(resort.id, null);
        setActiveTab("カメラ");
      }}
    />
  ) : null;
  // 地図は PC・スマホとも画面いっぱいの1枚をそのまま使い、詳細だけを差し替える。
  // コース・リフトを選んでいる間は、PC・スマホともスキー場の見出しを出さず、
  // コース・リフトの見出しと「×」だけにする。スキー場の「×」と並べると、
  // 選択を解除するつもりで詳細ごと閉じてしまう。
  const featureDetailContent = renderFeatureDetail();
  const detailPanelContent = isSidePanel ? (
    featureDetailContent ? (
      featureDetailContent
    ) : postDetail ? (
      postDetail
    ) : cameraDetail ? (
      cameraDetail
    ) : (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="min-w-0 shrink-0">{desktopDetailHeader}</div>
        <div
          data-session-scroll={`${stateKey}:desktop:${activeTab}`}
          className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
        >
          <DetailTabs
            tabs={tabs}
            activeTab={activeTab}
            onTabChange={setActiveTab}
          />
          {/* タブ（PC は高さ 40px）のすぐ下に貼り付ける */}
          {simultaneousBar("top-10 @min-[30rem]/resort-detail:px-4")}
          {/* 右下に浮く「＋比較」に最後の行が隠れないよう、その高さ分だけ下を空ける */}
          <div
            style={stickyTopStyle("2.5rem", "45px")}
            className="p-3 pb-[calc(0.75rem+var(--floating-actions-space,0px))] @min-[30rem]/resort-detail:p-4 @min-[30rem]/resort-detail:pb-[calc(1rem+var(--floating-actions-space,0px))] text-gray-700"
          >
            {renderTabPanels()}
          </div>
        </div>
      </div>
    )
  ) : (
    (composer ??
    correction ??
    featureDetailContent ??
    postDetail ??
    cameraDetail ?? (
      <div className="flex min-h-0 flex-1 flex-col">
        <MobileDetailHeader
          resortId={resort.id}
          name={resort.nameJa}
          nameRuby={resort.nameRuby}
          formerNames={resort.formerNames}
          prefecture={resort.prefecture}
          town={resort.town}
          hasYukiMagi={Boolean(resort.yukiMagi)}
          hasEvCharger={(resort.evChargers?.length ?? 0) > 0}
          features={resortInfo.features}
          facilityLinks={facilityLinks}
          onClose={onClose}
        />
        {/* シートを畳んでも、タブまでは残す。畳んだままタブを押したら、
            そのタブを開いて中段まで広げる（選択中のタブを押したときも） */}
        <div
          data-sheet-peek="true"
          data-sheet-raise="true"
          className="shrink-0"
        >
          <DetailTabs
            tabs={tabs}
            activeTab={activeTab}
            onTabChange={setActiveTab}
          />
        </div>
        <div
          data-session-scroll={`${stateKey}:mobile:${activeTab}`}
          className="min-h-0 flex-1 overflow-y-auto pb-[calc(env(safe-area-inset-bottom,0px)+var(--floating-actions-space,0px))]"
        >
          {/* スマホのタブは送る範囲の外にあるので、送る範囲の上端に貼り付ける */}
          {simultaneousBar("top-0")}
          <div
            style={stickyTopStyle("0px", "41px")}
            className="p-3 text-gray-700"
          >
            {renderTabPanels()}
          </div>
        </div>
      </div>
    ))
  );

  const desktopFeatureDetail =
    renderFeatureDetail() ?? postDetail ?? cameraDetail;
  // 全画面地図では、選択中のコースだけを右に重ねる。
  // 何も選んでいなければパネルごと畳んで地図を邪魔しない。
  const shouldRenderDesktopPanel =
    isSidePanel && (!isDesktopMapExpanded || Boolean(desktopFeatureDetail));

  if (correction && !composer && isSidePanel)
    return (
      <Portal>
        {correctionMapActive && (
          <div
            ref={setCorrectionMapHost}
            className="fixed inset-y-0 left-0 z-[410] bg-gray-200"
            style={{
              right: isDesktopMapExpanded
                ? 0
                : "var(--desktop-detail-panel-width)",
            }}
          />
        )}
        <div
          className={cn(
            "fixed inset-0 z-[420] flex justify-end pointer-events-none",
            isDesktopMapExpanded && "p-3",
          )}
        >
          <AnimatedPanel
            data-ski-resort-detail-panel="true"
            visible
            rootClassName="h-full w-full md:w-auto"
            contentClassName={cn(
              "@container/resort-detail relative flex h-full min-h-0 w-full flex-col overflow-hidden border border-gray-200 bg-white pointer-events-auto shadow-2xl md:w-[var(--desktop-detail-panel-width)]",
              isDesktopMapExpanded && "md:w-[min(400px,40vw)] rounded-xl",
            )}
          >
            {correction}
          </AnimatedPanel>
        </div>
      </Portal>
    );

  // 投稿作成は右メニュー（詳細パネル）そのものを置き換える。
  // 地図は隠れるが、composer 内の←（投稿の種類に戻る）と×（下書き保存して閉じる）で
  // 遷移を遡れる。詳細パネル（タブ）は composer 閉じるまで非表示になる。
  if (composer && isSidePanel)
    return (
      <Portal>
        <div
          className={cn(
            "fixed inset-0 z-[420] flex justify-end pointer-events-none",
            isDesktopMapExpanded && "p-3",
          )}
        >
          <AnimatedPanel
            // 地図がこのパネルの下に潜らせないもの（寄せる位置・凡例）を避けるための目印
            data-ski-resort-detail-panel="true"
            visible
            rootClassName="h-full w-full md:w-auto"
            contentClassName={cn(
              "@container/resort-detail relative flex h-full min-h-0 w-full flex-col overflow-hidden border border-gray-200 bg-white pointer-events-auto shadow-2xl md:w-[var(--desktop-detail-panel-width)]",
              isDesktopMapExpanded && "md:w-[min(400px,40vw)] rounded-xl",
            )}
          >
            {composer}
          </AnimatedPanel>
        </div>
      </Portal>
    );

  return (
    <>
      {shouldRenderDesktopPanel && (
        <Portal>
          <div
            className={cn(
              "fixed inset-0 hidden md:flex md:justify-end pointer-events-none",
              isDesktopMapExpanded ? "z-[420] p-3" : "z-[60]",
            )}
          >
            <div
              className="absolute inset-0 bg-transparent pointer-events-none"
              aria-hidden="true"
            />
            {/* リサイズグリップはパネル左端に中央配置し、半分をマップ側にはみ出させる。
                パネルの overflow-hidden 外（兄弟要素）に置くことでクリップされない。 */}
            {!isDesktopMapExpanded && (
              <PanelResizeHandle
                onResize={handlePanelResize}
                className="pointer-events-auto right-[var(--desktop-detail-panel-width)] translate-x-1/2"
              />
            )}
            <AnimatedPanel
              data-ski-resort-detail-panel="true"
              visible={isSidePanel}
              contentClassName={cn(
                "@container/resort-detail relative z-10 flex h-full max-h-none max-w-none flex-col overflow-hidden bg-white border border-gray-200 pointer-events-auto shadow-2xl",
                isDesktopMapExpanded
                  ? "w-[min(400px,40vw)] rounded-xl"
                  : "w-[var(--desktop-detail-panel-width)]",
              )}
            >
              {isDesktopMapExpanded ? desktopFeatureDetail : detailPanelContent}
            </AnimatedPanel>
          </div>
        </Portal>
      )}
      {!isSidePanel && correctionMapActive && (
        // 位置を直す間は、いつもの地図の上（シートより上に見えている範囲）に
        // 編集用の地図を重ねる。いつもの地図は作り直さず、閉じたら元の表示のまま戻る。
        // シートと同じ重なりの中に置く（body 直下へ出すと、全開のシートより手前に来る）
        <div
          ref={setCorrectionMapHost}
          className="fixed inset-x-0 top-0 z-[290] bg-gray-200"
          style={{ bottom: mobileSheetInset }}
        />
      )}
      {!isSidePanel && renderMobileSheet(detailPanelContent)}
    </>
  );
};
