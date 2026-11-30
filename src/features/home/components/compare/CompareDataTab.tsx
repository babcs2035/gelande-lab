"use client";

import { type ReactNode, useEffect, useState } from "react";
import { formatKm } from "@/features/resort-detail/components/DistributionChart";
import {
  DonutChart,
  type DonutSegment,
} from "@/features/resort-detail/components/DonutChart";
import {
  buildLevelColumns,
  buildSlopeColumns,
  type CourseStatusFilter,
  MUTED_LEVEL_COLORS,
} from "@/features/resort-detail/utils/courseChartColumns";
import { hasSourceUrl } from "@/features/resort-detail/utils/currentConditions";
import {
  buildLiftChartRows,
  liftChartInputsFromFeatures,
} from "@/features/resort-detail/utils/liftChartRows";
import {
  LIFT_TYPE_COLORS,
  type LiftTypeLabel,
} from "@/features/resort-detail/utils/liftTypes";
import { mutedColor } from "@/features/resort-detail/utils/mutedColor";
import { useBreakpointValue } from "@/hooks/use-breakpoint-value";
import { getResortLabelName } from "@/lib/resortAliases";
import { LoadingSpinner } from "@/shared/components/LoadingSpinner";
import { UnderlineTabs } from "@/shared/components/UnderlineTabs";
import { COMPARE_CARD_GRID_CLASS } from "./constants";
import type { Resort } from "./types";

const sumOf = (segments: DonutSegment[]) =>
  segments.reduce((sum, segment) => sum + segment.value, 0);

/**
 * 比較の「データ」タブ。詳細のコース・リフトタブと同じチャートを、
 * 項目（難易度・斜度・リフト）ごとの節に分けてスキー場のカードを並べる。
 * 項目名は節の見出しに 1 回だけ出し、チャート左上のマスにはスキー場名を入れて
 * 同じ見出しを繰り返さない。棒の長さは節の中で共通の目盛りにする。
 * 「営業中のみ」はゲレンデタブと同じ設定（statusFilter）を使い、効く項目
 * （難易度・斜度）の見出しの中に置く。スマホは項目をタブで 1 つずつ出す。
 */
export function CompareDataTab({
  resorts,
  statusFilter,
  courseStatusControl,
  onMapResortsNeeded,
}: {
  resorts: Resort[];
  /** 「営業中のみ」で残す営業状況。null なら絞り込まない */
  statusFilter: CourseStatusFilter | null;
  /** 「営業中のみ」の操作。コースの項目（難易度・斜度）の見出しに添える */
  courseStatusControl?: ReactNode;
  onMapResortsNeeded?: (ids: string[]) => void;
}) {
  const isMobile = !(useBreakpointValue({ base: false, md: true }) ?? false);
  const [mobileSection, setMobileSection] = useState<
    "難易度" | "斜度" | "リフト"
  >("難易度");
  const idKey = resorts.map(resort => resort.id).join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: IDの並びが変わったときだけ呼ぶ
  useEffect(() => {
    onMapResortsNeeded?.(idKey ? idKey.split("\n") : []);
  }, [idKey]);

  const items = resorts.map(resort => {
    const map = resort.finalizedMapData;
    const courses = map?.courses?.features ?? [];
    // 営業状況の出典が無いスキー場は絞り込めないので、全体のまま出す
    const filter =
      statusFilter && hasSourceUrl(map?.courses?.sourceUrls)
        ? statusFilter
        : null;
    const filtered = filter !== null;
    const levels = buildLevelColumns(courses, filter);
    const slope = buildSlopeColumns(courses, filter);
    const liftRows = buildLiftChartRows(
      liftChartInputsFromFeatures(map?.lifts?.features ?? []),
    );
    // ドーナツのセグメント。色はゲレンデタブと揃える（難易度=減色、斜度=減彩、種別=固定パレット）
    const levelSegments: DonutSegment[] = levels.map(column => ({
      label: column.label,
      value: filtered ? (column.openDistance ?? 0) : column.distance,
      color: MUTED_LEVEL_COLORS[column.key] ?? column.color,
    }));
    const slopeSegments: DonutSegment[] = slope.columns.map(column => ({
      label: column.label,
      value: filtered ? (column.openDistance ?? 0) : column.distance,
      color: mutedColor(column.color),
    }));
    const hasLiftDistance = liftRows.some(row => row.distance != null);
    const liftSegments: DonutSegment[] = liftRows.map(row => ({
      label: row.label,
      value: hasLiftDistance ? (row.distance ?? 0) : row.summary.total,
      color: LIFT_TYPE_COLORS[row.label as LiftTypeLabel] ?? "#6B7280",
    }));
    return {
      resort,
      name: getResortLabelName(resort.id, resort.nameJa, resort.shortName),
      loading: !map,
      filtered,
      slopeOmitted: slope.omitted,
      hasLiftDistance,
      levelSegments,
      slopeSegments,
      liftSegments,
    };
  });
  type Item = (typeof items)[number];

  const sections: Array<{
    title: "難易度" | "斜度" | "リフト";
    /** 「営業中のみ」が効く項目か（コースの集計だけ） */
    course: boolean;
    render: (item: Item) => ReactNode;
  }> = [
    {
      title: "難易度",
      course: true,
      render: item => (
        <DonutChart
          title={item.name}
          segments={item.levelSegments}
          emptyText="難易度データなし"
          centerLabel={formatKm(sumOf(item.levelSegments))}
          centerSublabel={item.filtered ? "営業中" : "km"}
          frameless
        />
      ),
    },
    {
      title: "斜度",
      course: true,
      render: item => (
        <DonutChart
          title={item.name}
          note={
            item.slopeOmitted > 0
              ? `標高不明の${item.slopeOmitted}区間を除く`
              : undefined
          }
          segments={item.slopeSegments}
          emptyText="標高付きのコースデータがないため集計できません。"
          centerLabel={formatKm(sumOf(item.slopeSegments))}
          centerSublabel={item.filtered ? "営業中" : "km"}
          frameless
        />
      ),
    },
    {
      title: "リフト",
      course: false,
      render: item => (
        <DonutChart
          title={item.name}
          segments={item.liftSegments}
          emptyText="リフトデータがありません"
          centerLabel={
            item.hasLiftDistance
              ? formatKm(sumOf(item.liftSegments))
              : String(sumOf(item.liftSegments))
          }
          centerSublabel={item.hasLiftDistance ? "km" : "本"}
          formatValue={
            item.hasLiftDistance
              ? value => `${formatKm(value)}km`
              : value => `${value}本`
          }
          frameless
        />
      ),
    },
  ];

  const shown = isMobile
    ? sections.filter(section => section.title === mobileSection)
    : sections;

  return (
    <div className="@container w-full space-y-4">
      {isMobile && (
        <UnderlineTabs
          tabs={sections.map(section => section.title)}
          activeTab={mobileSection}
          onTabChange={setMobileSection}
          compact
          fit
          className="-mt-2"
        />
      )}
      {shown.map(section => (
        <section key={section.title} className="space-y-2">
          {/* 見出し行。項目名と、効く項目には「営業中のみ」を同じ行に置く
              （装飾の帯は使わず、ゲレンデタブの見出しと同じプレーンな形に統一） */}
          <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-base font-semibold text-slate-900 font-heading">
              {section.title}
            </h2>
            {section.course && courseStatusControl}
          </div>
          <div className={COMPARE_CARD_GRID_CLASS}>
            {items.map(item => (
              <div
                key={item.resort.id}
                className="min-w-0 rounded-xl border border-gray-200 bg-white p-2.5 shadow-sm"
              >
                {item.loading ? (
                  <div className="space-y-1">
                    <p className="text-sm leading-tight font-bold break-words text-gray-900 font-heading">
                      {item.name}
                    </p>
                    <div className="relative min-h-36 rounded bg-gray-50">
                      <LoadingSpinner
                        text=""
                        className="absolute inset-0 gap-0 [&_p]:hidden [&_svg]:size-6"
                      />
                    </div>
                  </div>
                ) : (
                  section.render(item)
                )}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
