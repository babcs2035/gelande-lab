"use client";

import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import {
  MapCourseStatusControl,
  MapCourseStatusOptions,
} from "@/features/map/components/MapCourseStatusControl";
import type { SelectedMapFeature } from "@/features/map/types";
import {
  getDetailCourseStatusFilter,
  requestDetailCourseStatus,
  useDetailCourseStatus,
} from "@/features/map/utils/detailCourseStatusFilter";
import { ResortQuickLinks } from "@/features/resort-links/ResortLinksTab";
import { ResortNewsNotices } from "@/features/resort-news/ResortNewsLine";
import { NotFetchedBadge, SourceLine } from "../components/CompactInfo";
import {
  CurrentOverview,
  createMapCourseSummary,
} from "../components/CurrentOverview";
import { ObservationTimes } from "../components/ObservationTimes";
import { OperationHeadline } from "../components/OperationHeadline";
import { ResortElevation } from "../components/ResortElevation";
import { useDisplayedResortMapData } from "../components/SimultaneousToggle";
import { TrailMapPanel } from "../components/TrailMapPanel";
import type { Resort } from "../types";
import { createCourseDistance } from "../utils/courseChartColumns";
import { createMapCourseStatusSummary } from "../utils/courseStatusSummary";
import { hasSourceUrl } from "../utils/currentConditions";
import { createLiftStatusSummary } from "../utils/liftStatusSummary";
import { CoursesTab } from "./CoursesTab";
import { LiftsTab } from "./LiftsTab";

/**
 * 閉じた見出しが、送った先から上へ外れていたら、見出しが見える位置まで戻す。
 * 開いている間は見出しを上端に貼り付けているので、閉じた瞬間に中身が消えて
 * 下の別の場所が出るのを防ぐ。シート（transform で動く）には触れず、
 * 詳細の中身を送る領域（data-session-scroll）だけを動かす。
 */
const keepSummaryInView = (details: HTMLDetailsElement) => {
  const summary = details.querySelector("summary");
  const container = details.closest<HTMLElement>("[data-session-scroll]");
  if (!summary || !container) return;
  // 貼り付く位置（タブ・同時表示の帯の下）は scroll-margin-top に持たせている
  const margin = Number.parseFloat(getComputedStyle(summary).scrollMarginTop);
  const offset =
    summary.getBoundingClientRect().top -
    (container.getBoundingClientRect().top + (margin || 0));
  if (offset < 0) container.scrollTop += offset;
};

/**
 * 見出し（件数・距離・出典を含む）を押して中身を開閉する畳み込みセクション。
 * <details> を使うので、閉じても中身（絞り込み・並び順の状態）は保持される。
 * 中身は左の罫線で「見出しの内側」であることを示す。
 *
 * 開いている間は見出しを送る領域の上端（タブ・同時表示の帯の下。
 * 親が --detail-sticky-top で渡す）に貼り付け、長い一覧の途中からでもすぐ閉じられるようにする。
 *
 * 開閉は親が制御する（open / onToggle）。<details> はブラウザがネイティブに
 * 開閉を管理するため、summary クリックで発火する toggle イベントで親 state
 * を同期させている。親が state を保持することで、このセクションがアンマウント
 * されても（詳細パネル表示など）開閉状態が失われない。
 *
 * summary の aria-label は、中身（件数・記号・出典）を name-from-content で
 * 羅列した脆い名に頼らず、開閉対象を一意に示す安定した名前にする。
 */
function CollapsibleSection({
  summary,
  children,
  open,
  onToggle,
  ariaLabel,
}: {
  summary: ReactNode;
  children: ReactNode;
  open: boolean;
  onToggle: (open: boolean) => void;
  /** 開閉対象を示す安定なアクセシブル名（例:「コース一覧」） */
  ariaLabel: string;
}) {
  return (
    <details
      className="group"
      open={open}
      onToggle={event => {
        const details = event.currentTarget;
        onToggle(details.open);
        if (!details.open) keepSummaryInView(details);
      }}
    >
      <summary
        aria-label={ariaLabel}
        className="flex scroll-mt-[var(--detail-sticky-top,0px)] cursor-pointer list-none items-center gap-1.5 bg-white py-0.5 select-none group-open:sticky group-open:top-[var(--detail-sticky-top,0px)] group-open:z-[5] [&::-webkit-details-marker]:hidden"
      >
        <ChevronDown className="size-4 shrink-0 text-slate-500 transition-transform group-not-open:-rotate-90" />
        {summary}
      </summary>
      <div className="mt-1.5 mb-3 ml-[5px] border-l-2 border-slate-200 pl-3">
        {children}
      </div>
    </details>
  );
}

/**
 * 「概要」タブ。上から、公式のゲレンデマップ → 営業状況（コース・リフト）→
 * 公式サイト・SNS のリンク → コンディション → コメントの順に並べる。
 * コース・リフトは見出しに距離・本数を出し、押すと一覧が開く（既定は畳む）。
 * 一覧の名前を押すと詳細が開き、× で一覧へ戻る。
 */
export function OverviewTab({
  resort: sourceResort,
  selectedFinalizedFeature,
  onSelectedFinalizedFeatureChange,
  collapsibleOpen,
  onCollapsibleToggle,
}: {
  resort: Resort;
  selectedFinalizedFeature: SelectedMapFeature | null;
  onSelectedFinalizedFeatureChange: (
    feature: SelectedMapFeature | null,
  ) => void;
  /** コース・リフト畳み込みの開閉状態。親が保持しアンマウントをまたぐ */
  collapsibleOpen: { course: boolean; lift: boolean };
  onCollapsibleToggle: (key: "course" | "lift", open: boolean) => void;
}) {
  // 「〇〇も同時に表示」中は、件数と一覧をつながったスキー場と合わせて出す
  const displayedMapData = useDisplayedResortMapData(sourceResort);
  const courseStatusState = useDetailCourseStatus(sourceResort.id);
  const courseStatusFilter = getDetailCourseStatusFilter(courseStatusState);
  const resort =
    displayedMapData === (sourceResort.finalizedMapData ?? null)
      ? sourceResort
      : { ...sourceResort, finalizedMapData: displayedMapData };
  const listProps = {
    resort,
    finalizedMapData: resort.finalizedMapData ?? null,
    selectedFinalizedFeature,
    onSelectedFinalizedFeatureChange,
  };
  // 見出しに出す営業状況。中身（一覧）では非表示にして重複を避ける
  const courseSection = resort.finalizedMapData?.courses;
  const courseStatus = createMapCourseStatusSummary(courseSection);
  const hasCourseSource = hasSourceUrl(
    courseStatus?.sourceUrls ?? courseSection?.sourceUrls,
  );
  const liftSection = resort.finalizedMapData?.lifts;
  const liftStatus =
    createLiftStatusSummary(liftSection) ??
    createMapCourseSummary(
      liftSection?.features?.length ?? resort.lifts?.length ?? 0,
    );
  const hasLiftSource = hasSourceUrl(liftSection?.sourceUrls);
  const courseDistance = createCourseDistance(courseSection);
  // 「営業状況」見出しに添えるコース・リフトの取得日時。
  // コンディションの取得日時は CurrentOverview のコンディション見出し側に出す。
  const operationEntries = [
    ...(hasCourseSource
      ? [
          {
            label: "コース",
            time: courseStatus?.observedAt ?? courseSection?.observedAt,
          },
        ]
      : []),
    ...(hasLiftSource
      ? [{ label: "リフト", time: liftSection?.observedAt }]
      : []),
  ];
  const trailMapLinks = sourceResort.trailMapLinks;
  const hasTrailMap = (trailMapLinks?.mapUrls.length ?? 0) > 0;
  const elevation = <ResortElevation resort={sourceResort} />;
  return (
    <div className="space-y-3">
      {/* 公式のゲレンデマップ（画像・PDF）。山頂・山麓の標高は見出しの右に添えて行を増やさない */}
      {trailMapLinks && hasTrailMap && (
        <section aria-label="ゲレンデマップ" className="space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <h2 className="text-base font-semibold text-slate-900 font-heading">
              ゲレンデマップ
            </h2>
            {elevation}
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <TrailMapPanel links={trailMapLinks} />
          </div>
        </section>
      )}
      <section aria-label="営業状況" className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="text-base font-semibold text-slate-900 font-heading">
            営業状況
          </h2>
          {operationEntries.length > 0 ? (
            <div className="min-w-0">
              <ObservationTimes align="left" entries={operationEntries} />
            </div>
          ) : (
            <NotFetchedBadge title="営業状況はまだ取得できていません" />
          )}
        </div>
        {/* オフライン用に保存した古い詳細には news が無い */}
        <ResortNewsNotices news={sourceResort.news ?? []} />
        <CollapsibleSection
          open={collapsibleOpen.course}
          onToggle={open => onCollapsibleToggle("course", open)}
          ariaLabel="コース一覧"
          summary={
            <OperationHeadline
              kind="course"
              summary={courseStatus}
              distance={courseDistance}
              unavailable={!hasCourseSource}
              collapsed={!collapsibleOpen.course}
              source={
                hasCourseSource && (
                  <SourceLine
                    compact
                    label="コース"
                    showLabel={false}
                    showFetched={false}
                    showPublished={false}
                    urls={courseStatus?.sourceUrls ?? courseSection?.sourceUrls}
                    urlLabels={
                      resort.finalizedMapData?.courseStatusSummary?.sourceLabels
                    }
                  />
                )
              }
            />
          }
        >
          {/* 「営業中のみ」は地図の状態をそのまま使い、コース一覧の集計にも効く。
              営業状況がわからないスキー場でも押せる（地図側で不明を知らせる） */}
          {courseStatusState && (courseSection?.features.length ?? 0) > 0 && (
            <div className="mb-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <MapCourseStatusControl
                inline
                bare
                courseStatusKnown={courseStatusState.enabled}
                checked={courseStatusState.showOpenOnly}
                settings={courseStatusState.settings}
                onCheckedChange={showOpenOnly =>
                  requestDetailCourseStatus(resort.id, { showOpenOnly })
                }
                onSettingsChange={settings =>
                  requestDetailCourseStatus(resort.id, { settings })
                }
              />
              {courseStatusFilter && (
                <MapCourseStatusOptions
                  className="w-auto justify-start gap-2"
                  settings={courseStatusState.settings}
                  onChange={settings =>
                    requestDetailCourseStatus(resort.id, { settings })
                  }
                />
              )}
            </div>
          )}
          <CoursesTab {...listProps} hideStatusTable />
        </CollapsibleSection>
        <CollapsibleSection
          open={collapsibleOpen.lift}
          onToggle={open => onCollapsibleToggle("lift", open)}
          ariaLabel="リフト一覧"
          summary={
            <OperationHeadline
              kind="lift"
              summary={liftStatus}
              unavailable={!hasLiftSource}
              source={
                hasLiftSource && (
                  <SourceLine
                    compact
                    label="リフト"
                    showLabel={false}
                    showFetched={false}
                    showPublished={false}
                    urls={liftSection?.sourceUrls}
                  />
                )
              }
            />
          }
        >
          <LiftsTab {...listProps} hideStatusTable />
        </CollapsibleSection>
      </section>
      <ResortQuickLinks resort={sourceResort} />
      {!hasTrailMap && elevation}
      <CurrentOverview resort={resort} />
    </div>
  );
}
