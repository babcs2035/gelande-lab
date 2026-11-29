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
import { CourseStatusTable } from "../components/CourseStatusTable";
import {
  CurrentOverview,
  createMapCourseSummary,
} from "../components/CurrentOverview";
import { ObservationTimes } from "../components/ObservationTimes";
import { useDisplayedResortMapData } from "../components/SimultaneousToggle";
import type { Resort } from "../types";
import { createMapCourseStatusSummary } from "../utils/courseStatusSummary";
import { hasSourceUrl } from "../utils/currentConditions";
import { createLiftStatusSummary } from "../utils/liftStatusSummary";
import { CoursesTab } from "./CoursesTab";
import { LiftsTab } from "./LiftsTab";

/**
 * 見出し（取得状況・件数を含む）を押して中身を開閉する畳み込みセクション。
 * <details> を使うので、閉じても中身（絞り込み・並び順の状態）は保持される。
 * 中身は左の罫線で「見出しの内側」であることを示す。
 */
function CollapsibleSection({
  summary,
  children,
}: {
  summary: ReactNode;
  children: ReactNode;
}) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 py-1 select-none [&::-webkit-details-marker]:hidden">
        <ChevronDown className="size-4 shrink-0 text-slate-500 transition-transform group-not-open:-rotate-90" />
        {summary}
      </summary>
      <div className="ml-[5px] mt-1.5 border-l-2 border-slate-200 pl-3">
        {children}
      </div>
    </details>
  );
}

/**
 * 「ゲレンデ」タブ。営業・気象の概要の下に、コース一覧とリフト一覧を
 * 畳み込みセクションで並べる。見出しは取得状況・件数を含み、
 * デフォルトでは畳み込まれている。一覧の名前を押すと詳細が開き、← で戻る。
 */
export function OverviewTab({
  resort: sourceResort,
  selectedFinalizedFeature,
  onSelectedFinalizedFeatureChange,
}: {
  resort: Resort;
  selectedFinalizedFeature: SelectedMapFeature | null;
  onSelectedFinalizedFeatureChange: (
    feature: SelectedMapFeature | null,
  ) => void;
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
  return (
    <div className="space-y-4">
      {/* 「営業中のみ」は地図の状態をそのまま使うので、一覧の上で切り替える */}
      {courseStatusState?.enabled && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <MapCourseStatusControl
            inline
            bare
            enabled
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
      <CurrentOverview resort={resort} />
      <CollapsibleSection
        summary={
          <CourseStatusTable
            inline
            summary={courseStatus}
            unavailable={!hasCourseSource}
            observedTime={
              hasCourseSource ? (
                <ObservationTimes
                  align="left"
                  entries={[
                    {
                      label: "コース",
                      time:
                        courseStatus?.observedAt ?? courseSection?.observedAt,
                    },
                  ]}
                />
              ) : undefined
            }
          />
        }
      >
        <CoursesTab {...listProps} hideStatusTable />
      </CollapsibleSection>
      <CollapsibleSection
        summary={
          <CourseStatusTable
            inline
            kind="lift"
            summary={liftStatus}
            unavailable={!hasLiftSource}
            observedTime={
              hasLiftSource ? (
                <ObservationTimes
                  align="left"
                  entries={[{ label: "リフト", time: liftSection?.observedAt }]}
                />
              ) : undefined
            }
          />
        }
      >
        <LiftsTab {...listProps} hideStatusTable />
      </CollapsibleSection>
    </div>
  );
}
