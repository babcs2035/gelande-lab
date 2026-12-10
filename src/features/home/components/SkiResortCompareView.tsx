"use client";

import { Portal } from "@radix-ui/react-portal";
import { List } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { useEffect, useState } from "react";
import { EditCompareListButton } from "@/features/compare-lists/EditCompareListButton";
import { SaveCompareListButton } from "@/features/compare-lists/SaveCompareListButton";
import type { CompareSource } from "@/features/compare-lists/types";
import { EditFavoritesButton } from "@/features/favorites/EditFavoritesButton";
import { isLiftTicketFilterActive } from "@/features/filters/utils/filterLabels";
import { LiftTicketConditionsDialog } from "@/features/lift-ticket/components/LiftTicketConditionsDialog";
import type { LiftTicketSearchInput } from "@/features/lift-ticket/types";
import { conditionsLabel } from "@/features/lift-ticket/utils/priceText";
import { FinalizedMapToolbar } from "@/features/map/components/FinalizedMapToolbar";
import {
  MapCourseStatusControl,
  MapCourseStatusOptions,
} from "@/features/map/components/MapCourseStatusControl";
import { usePersistentMapSettings } from "@/features/map/hooks/usePersistentMapSettings";
import type { JapanResortMapProps } from "@/features/map/types";
import { hasCourseOperatingData } from "@/features/map/utils/mapDisplaySettings";
import { useBreakpointValue } from "@/hooks/use-breakpoint-value";
import { cn } from "@/lib/utils";
import { AnimatedPanel } from "@/shared/components/AnimatedPanel";
import { LoadingSpinner } from "@/shared/components/LoadingSpinner";
import { PanelCloseButton } from "@/shared/components/PanelCloseButton";
import { UnderlineTabs } from "@/shared/components/UnderlineTabs";
import type { MapSkiResort } from "@/types/skiResorts";
import { useHomeCompare } from "../compareContext";
import { ConditionChip } from "./ConditionChip";
import { CompareAccessTab } from "./compare/CompareAccessTab";
import { CompareDataTab } from "./compare/CompareDataTab";
import { CompareLiftTicketTab } from "./compare/CompareLiftTicketTab";
import { CompareLinksTab } from "./compare/CompareLinksTab";
import { CompareOverviewTab } from "./compare/CompareOverviewTab";
import type { CompareSlopeSelection } from "./compare/CompareSlopeMapBoard";
import {
  CompareSlopeFeatureDetail,
  CompareSlopeMapBoard,
  CompareSlopeMapTab,
} from "./compare/CompareSlopeMapBoard";
import { CompareWeatherTab } from "./compare/CompareWeatherTab";
import { CompareXTimelineLink } from "./compare/CompareXTimelineLink";
import { compareSortOptions, isReorderOnly } from "./compare/compareSort";
import type { Resort } from "./compare/types";
import { useCompareSort } from "./compare/useCompareSort";
import { ResortSortButton } from "./ResortSortButton";

type Props = {
  resorts: Resort[];
  isLoading: boolean;
  onClose: () => void;
  presentation?: "sheet" | "inline";
  canScrollContent?: boolean;
  /** 料金の計算条件。一覧・検索欄と同じもの */
  liftTicketInput: LiftTicketSearchInput;
  onLiftTicketInputChange: (input: LiftTicketSearchInput) => void;
  DynamicMap: ComponentType<JapanResortMapProps>;
  mapResorts: MapSkiResort[];
  onSelectResort: (id: string) => void;
  /** ゲレンデ・データで見えているスキー場。地図データを先に取るために知らせる */
  onMapResortsNeeded?: (ids: string[]) => void;
  /**
   * 比較から開いた詳細の裏に隠しているか。破棄せずに隠し、
   * 詳細を閉じたらタブ・スクロール・地図をそのまま出す（PC の sheet 表示だけ）
   */
  hidden?: boolean;
};

const TABS = [
  "概要",
  "ゲレンデ",
  "料金",
  "リンク",
  "天気",
  "アクセス",
  "データ",
] as const;

type CompareTab = (typeof TABS)[number];

const SELECTION_SOURCE: CompareSource = { kind: "selection" };

/**
 * スキー場比較。
 *
 * PC・スマホとも同じタブ構成で、1 行目にタブ・タブ固有の操作・件数・閉じるを
 * まとめる（見出しだけの行は作らない）。タブ固有の操作（ゲレンデの色分けや
 * 料金の条件）は、行に収まる幅ではタブの右に、狭いときはタブの下の段に出す。
 * PC では画面全体を使い、ゲレンデで選んだコース・リフトの詳細は
 * スキー場詳細と同じ幅のパネルを右端に重ねて出す。
 */
export const SkiResortCompareView = ({
  resorts,
  isLoading,
  onClose,
  presentation = "sheet",
  canScrollContent,
  liftTicketInput,
  onLiftTicketInputChange,
  DynamicMap,
  mapResorts,
  onSelectResort,
  onMapResortsNeeded,
  hidden = false,
}: Props) => {
  const [activeTab, setActiveTab] = useState<CompareTab>("概要");
  const homeCompare = useHomeCompare();
  const source = homeCompare?.source ?? SELECTION_SOURCE;
  const compareIds = homeCompare?.ids ?? resorts.map(resort => resort.id);
  const handleTabChange = (tab: CompareTab) => {
    if (tab === activeTab) return;
    homeCompare?.onTabChange();
    setActiveTab(tab);
  };
  const isSidePanel = useBreakpointValue({ base: false, md: true }) ?? false;
  const isSheetContentScrollable = canScrollContent ?? isSidePanel;

  const [isConditionsOpen, setConditionsOpen] = useState(false);

  // 表示設定・タイル種別・コースの色分け・営業中のみはブラウザに保存する
  // （画面遷移でリセットされない。詳細画面の地図と共有する）
  const {
    mapDisplaySettings,
    setMapDisplaySettings,
    mapTileVariant,
    setMapTileVariant,
    courseColorMode,
    setCourseColorMode,
    showOpenOnly,
    setShowOpenOnly,
  } = usePersistentMapSettings("resort");
  // PC で選んだコース・リフト。詳細は右端に 1 枚だけ出すので比較全体で 1 つ
  const [slopeSelection, setSlopeSelection] =
    useState<CompareSlopeSelection | null>(null);
  useEffect(() => {
    if (activeTab !== "ゲレンデ") setSlopeSelection(null);
  }, [activeTab]);

  useEffect(() => {
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousBodyOverflow;
    };
  }, []);

  const hasCourses = resorts.some(
    resort => (resort.finalizedMapData?.courses?.features.length ?? 0) > 0,
  );
  const hasLifts = resorts.some(
    resort => (resort.finalizedMapData?.lifts?.features.length ?? 0) > 0,
  );

  // 「営業中のみ」はゲレンデとデータで同じ設定を使う（詳細画面の地図とチャートと同じ）
  const hasOperatingData = resorts.some(resort =>
    hasCourseOperatingData(resort.finalizedMapData ?? null),
  );
  const courseStatusFilter =
    hasOperatingData && showOpenOnly && mapDisplaySettings.showCourses
      ? mapDisplaySettings.courseStatuses
      : null;

  // 地図で埋めるタブと、中で縦横に送るリンク集は、外側でスクロールさせず高さいっぱいに使う
  const isFullHeightTab =
    activeTab === "アクセス" ||
    activeTab === "ゲレンデ" ||
    activeTab === "リンク";
  const fullHeightPadding = !isSidePanel
    ? "p-2"
    : activeTab === "ゲレンデ"
      ? ""
      : activeTab === "リンク"
        ? "p-3"
        : "p-4";

  // 並び替えは全タブに効く。保存済みリストの順は変えない
  const {
    sortedResorts,
    resetOrder,
    buttonProps: sortButtonProps,
  } = useCompareSort(resorts, mapResorts, liftTicketInput);
  const sortButton = (
    <ResortSortButton
      {...sortButtonProps}
      menuLayerClassName="z-[110]"
      options={compareSortOptions(
        source.kind === "selection" ? "選んだ順" : "並べた順",
      )}
    />
  );
  const conditionChip = (
    // トップの検索欄の料金のチップと同じ見た目・同じ色分けにする
    <ConditionChip
      active={isLiftTicketFilterActive(liftTicketInput)}
      open={isConditionsOpen}
      label={conditionsLabel(liftTicketInput)}
      title="料金の条件"
      ariaLabel={`日程と利用者、レンタルの料金条件を編集：${conditionsLabel(liftTicketInput)}`}
      className="shrink-0"
      onClick={() => setConditionsOpen(true)}
    />
  );
  // スマホは概要の一番上に「並び替え｜X」を並べる（X は文字の長さの幅。PC と同じ）
  const overviewHeader = (
    <div className="flex min-w-0 items-center gap-2">
      {sortButton}
      <CompareXTimelineLink resorts={resorts} className="shrink-0" />
    </div>
  );

  const toolbar: ReactNode = (() => {
    switch (activeTab) {
      case "ゲレンデ":
        return (
          <FinalizedMapToolbar
            presentation={isSidePanel ? "row" : "bar"}
            mode={courseColorMode}
            onModeChange={setCourseColorMode}
            hasCourses={hasCourses}
            hasLifts={hasLifts}
            mapDisplaySettings={mapDisplaySettings}
            onMapDisplaySettingsChange={setMapDisplaySettings}
            showOpenOnly={showOpenOnly}
            onShowOpenOnlyChange={setShowOpenOnly}
            mapTileVariant={mapTileVariant}
            onMapTileVariantChange={setMapTileVariant}
            openOnlyControl={{ courseStatusKnown: hasOperatingData }}
          />
        );
      case "概要":
        // PC は「日付・並び替え・X」を 1 列に（スマホと同じ順）。スマホは日付だけで、残りは概要の一番上
        return isSidePanel ? (
          <div className="flex min-w-0 items-center gap-2">
            {conditionChip}
            {sortButton}
            <CompareXTimelineLink resorts={resorts} className="shrink-0" />
          </div>
        ) : (
          conditionChip
        );
      case "料金":
        return conditionChip;
      default:
        return null;
    }
  })();

  const renderTabContent = () => {
    if (isLoading) {
      return (
        <div className="flex h-full min-h-64 items-center justify-center">
          <LoadingSpinner text="比較データを読み込み中..." />
        </div>
      );
    }

    if (source.kind !== "selection" && compareIds.length === 0) {
      return (
        <p className="p-3 text-sm text-gray-500">
          スキー場が登録されていません。「編集」から追加できます。
        </p>
      );
    }

    switch (activeTab) {
      case "概要":
        return (
          <CompareOverviewTab
            resorts={sortedResorts}
            header={isSidePanel ? null : overviewHeader}
            onSelectResort={onSelectResort}
            liftTicketInput={liftTicketInput}
          />
        );
      case "ゲレンデ":
        return isSidePanel ? (
          <CompareSlopeMapBoard
            resorts={sortedResorts}
            DynamicMap={DynamicMap}
            mapResorts={mapResorts}
            courseColorMode={courseColorMode}
            onCourseColorModeChange={setCourseColorMode}
            mapDisplaySettings={mapDisplaySettings}
            onMapDisplaySettingsChange={setMapDisplaySettings}
            showOpenOnly={showOpenOnly}
            onShowOpenOnlyChange={setShowOpenOnly}
            mapTileVariant={mapTileVariant}
            onMapTileVariantChange={setMapTileVariant}
            selection={slopeSelection}
            onSelectionChange={setSlopeSelection}
            onMapResortsNeeded={onMapResortsNeeded}
            onSelectResort={onSelectResort}
            className="h-full px-6 pt-4 pb-10"
          />
        ) : (
          <CompareSlopeMapTab
            resorts={sortedResorts}
            DynamicMap={DynamicMap}
            mapResorts={mapResorts}
            onMapResortsNeeded={onMapResortsNeeded}
            onSelectResort={onSelectResort}
            courseColorMode={courseColorMode}
            onCourseColorModeChange={setCourseColorMode}
            mapDisplaySettings={mapDisplaySettings}
            onMapDisplaySettingsChange={setMapDisplaySettings}
            showOpenOnly={showOpenOnly}
            onShowOpenOnlyChange={setShowOpenOnly}
            mapTileVariant={mapTileVariant}
            onMapTileVariantChange={setMapTileVariant}
          />
        );
      case "データ":
        return (
          <CompareDataTab
            resorts={sortedResorts}
            statusFilter={courseStatusFilter}
            // 詳細のコースタブと同じ「営業中のみ」と、絞り込み中の ○△ の選択
            courseStatusControl={
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <MapCourseStatusControl
                  inline
                  bare
                  courseStatusKnown={hasOperatingData}
                  checked={showOpenOnly}
                  settings={mapDisplaySettings}
                  onCheckedChange={setShowOpenOnly}
                  onSettingsChange={setMapDisplaySettings}
                />
                {courseStatusFilter && (
                  <MapCourseStatusOptions
                    className="w-auto justify-start gap-2"
                    settings={mapDisplaySettings}
                    onChange={setMapDisplaySettings}
                  />
                )}
              </div>
            }
            onMapResortsNeeded={onMapResortsNeeded}
          />
        );
      case "料金":
        return (
          <CompareLiftTicketTab
            resorts={sortedResorts}
            input={liftTicketInput}
            onSelectResort={onSelectResort}
          />
        );
      case "リンク":
        return (
          <CompareLinksTab
            resorts={sortedResorts}
            isSidePanel={isSidePanel}
            onSelectResort={onSelectResort}
          />
        );
      case "天気":
        return (
          <CompareWeatherTab
            resorts={sortedResorts}
            isSidePanel={isSidePanel}
            onSelectResort={onSelectResort}
          />
        );
      case "アクセス":
        return (
          <CompareAccessTab
            resorts={sortedResorts}
            DynamicMap={DynamicMap}
            mapResorts={mapResorts}
            onSelectResort={onSelectResort}
          />
        );
      default:
        return null;
    }
  };

  const selectedSlopeResort = slopeSelection
    ? (resorts.find(resort => resort.id === slopeSelection.resortId) ?? null)
    : null;

  // 保存済みリスト・お気に入りの比較は、その場で中身と並びを編集できる
  const editButton = (className?: string) =>
    source.kind === "list" ? (
      <EditCompareListButton
        listId={source.id}
        resorts={mapResorts}
        onSaved={list => {
          if (isReorderOnly(compareIds, list.resortIds)) resetOrder();
          homeCompare?.onListSaved(list);
        }}
        className={className}
      />
    ) : source.kind === "favorites" ? (
      <EditFavoritesButton
        resorts={mapResorts}
        onSaved={ids => {
          if (isReorderOnly(compareIds, ids)) resetOrder();
          homeCompare?.onFavoritesSaved(ids);
        }}
        className={className}
      />
    ) : null;

  // 通常の比較は「リストに保存」、保存済みリスト・お気に入りは「編集」。どちらも同じ場所に出す
  const listButton = (className?: string) =>
    source.kind === "selection" ? (
      <SaveCompareListButton
        resortIds={compareIds}
        source={source}
        onSaved={list => homeCompare?.onListSaved(list)}
        className={className}
      />
    ) : (
      editButton(className)
    );

  const comparePanelContent = (
    // タブ行は固定し、タブの中身だけスクロールさせる
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="@container/compare-header shrink-0 border-b border-gray-200 bg-white">
        <div className="flex items-center gap-2 pr-2 pl-1.5 md:gap-3 md:pr-3 md:pl-2">
          {/* UnderlineTabs の外側は w-full なので、幅はここで決める。
              PC はタブの幅だけを取り、残りをタブ固有の操作（料金の条件など）に回す */}
          <div className="min-w-0 flex-1 md:flex-initial">
            <UnderlineTabs
              tabs={TABS}
              activeTab={activeTab}
              onTabChange={handleTabChange}
              className="border-b-0"
              compact
              fill={false}
            />
          </div>
          {toolbar && (
            <div className="hidden min-w-0 flex-1 items-center justify-end @[80rem]/compare-header:flex">
              {toolbar}
            </div>
          )}
          {/* リスト名はPCで表示し、スマホは操作に幅を使う。 */}
          {source.kind === "list" && (
            <span
              className="ml-auto hidden max-w-60 min-w-0 items-center gap-1 text-sm font-semibold text-gray-900 md:flex"
              title={source.name}
            >
              <List className="size-4 shrink-0 text-blue-700" />
              {/* flex item は min-width: auto で内容幅までしか縮まらず、
                  min-w-0 を付けるとここで省略記号が出る */}
              <span className="min-w-0 truncate">{source.name}</span>
            </span>
          )}
          {/* 読み込み中も件数が 0 にならないよう、取得済みの数ではなく比較対象の数を出す */}
          <span
            className={cn(
              "hidden shrink-0 text-xs tabular-nums text-gray-500 md:block",
              source.kind !== "list" && "ml-auto",
            )}
          >
            {compareIds.length}件
          </span>
          {/* スマホは概要・料金の条件の行に置き、タブの行は×だけにする */}
          <div className="hidden shrink-0 md:block">{listButton()}</div>
          <PanelCloseButton label="比較画面を閉じる" onClose={onClose} />
        </div>
        {toolbar && (
          <div className="flex items-center gap-2 border-t border-gray-100 px-2 py-1.5 @[80rem]/compare-header:hidden md:px-3">
            <div className="flex min-w-0 flex-1 items-center">{toolbar}</div>
            {(activeTab === "概要" || activeTab === "料金") &&
              listButton("md:hidden")}
          </div>
        )}
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          className={cn(
            "min-h-0 flex-1",
            isFullHeightTab
              ? cn("overflow-hidden", fullHeightPadding)
              : cn(
                  "p-2 md:p-3",
                  isSheetContentScrollable
                    ? "overflow-y-auto"
                    : "overflow-y-hidden",
                ),
          )}
        >
          {renderTabContent()}
        </div>

        {isSidePanel && slopeSelection && selectedSlopeResort && (
          <div className="absolute inset-y-0 right-0 z-20 flex w-[var(--desktop-detail-panel-width)] flex-col overflow-hidden border-l border-gray-200 bg-white shadow-xl">
            <CompareSlopeFeatureDetail
              resort={selectedSlopeResort}
              selection={slopeSelection}
              onSelectionChange={setSlopeSelection}
            />
          </div>
        )}
      </div>

      <LiftTicketConditionsDialog
        open={isConditionsOpen}
        onOpenChange={setConditionsOpen}
        value={liftTicketInput}
        onChange={onLiftTicketInputChange}
      />
    </div>
  );

  if (presentation === "inline") {
    return (
      <div className="relative flex h-full min-h-0 flex-col overflow-hidden bg-white">
        {comparePanelContent}
      </div>
    );
  }

  // モバイルの比較表示は presentation="inline"（MobileResultsSheet）で描画されるため、
  // この sheet 表示はデスクトップだけ。背景の地図はぼかして見せ、中央のカードで出す（全画面にしない）
  return (
    isSidePanel && (
      <Portal>
        <div
          className={cn(
            "fixed inset-0 z-[100] hidden md:block",
            hidden && "invisible pointer-events-none",
          )}
          aria-hidden={hidden}
          inert={hidden}
        >
          {/* 背景は暗くせず軽くブラー（モーダルの統一仕様） */}
          <div className="absolute inset-0 bg-white/20 backdrop-blur-xs" />
          <AnimatedPanel
            data-ski-resort-compare-panel="true"
            visible={isSidePanel}
            animation="fade"
            rootClassName="absolute inset-4"
            contentClassName="flex h-full w-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            {comparePanelContent}
          </AnimatedPanel>
        </div>
      </Portal>
    )
  );
};
