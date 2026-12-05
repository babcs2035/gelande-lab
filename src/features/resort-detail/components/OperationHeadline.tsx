"use client";

import type { ReactNode } from "react";
import type { CourseStatusSummary } from "@/lib/courseStatusSummary";
import type { CourseDistance } from "../utils/courseChartColumns";
import { NotFetchedBadge, StatusMark } from "./CompactInfo";
import { StatusLegendDialog } from "./CourseStatusTable";
import { formatKm } from "./DistributionChart";

/**
 * 「営業中/全体」を1つの値として出す。一覧カードの数字と同じく全体を青の太字にし、
 * 単位は最後に1回だけ小さく添える（一覧の「39/40km」と同じ書き方）。
 */
function ActiveOfTotal({
  active,
  total,
  unit,
}: {
  active: string | null;
  total: string;
  unit: string;
}) {
  return (
    <span className="inline-flex items-baseline whitespace-nowrap">
      {active !== null && (
        <>
          {active}
          <span className="mx-px">/</span>
        </>
      )}
      {total}
      <span className="ml-px text-xs font-semibold">{unit}</span>
    </span>
  );
}

/**
 * 概要タブの先頭に置く、コース・リフトの営業状況の1行。
 * コースは「滑走できる距離/総滑走距離」と「滑走できる本数/全本数」、
 * リフトは「運行中/全基数」を主役にし、△・不明の数はその後ろに小さく添える。
 * コースの△（一部滑走可）は滑走できる数に含める（一覧・地図の「営業中のみ」と同じ）。
 * リフトの△（待機）は運行中に含めない（一覧の運行数と同じ）。
 */
export function OperationHeadline({
  kind,
  summary,
  distance,
  unavailable,
  source,
}: {
  kind: "course" | "lift";
  summary: CourseStatusSummary | null;
  /** コースの滑走距離（m）。リフトと、距離を測れない地図では null */
  distance?: CourseDistance | null;
  /** 出典が未登録で、営業状況そのものが取得できていない */
  unavailable: boolean;
  source?: ReactNode;
}) {
  const isLift = kind === "lift";
  const name = isLift ? "リフト" : "コース";
  const total = summary?.total ?? 0;
  const active =
    summary && !unavailable
      ? String(isLift ? summary.open : summary.open + summary.partial)
      : null;
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-lg bg-slate-50 px-1.5 py-1">
      <h3 className="text-sm font-semibold whitespace-nowrap text-slate-900">
        {name}
      </h3>
      {(distance || total > 0) && (
        <span className="inline-flex h-6 items-center gap-2 text-base leading-none font-bold tabular-nums text-primary">
          {distance && (
            <ActiveOfTotal
              active={
                active !== null && distance.open !== null
                  ? formatKm(distance.open)
                  : null
              }
              total={formatKm(distance.total)}
              unit="km"
            />
          )}
          {total > 0 && (
            <ActiveOfTotal
              active={active}
              total={String(total)}
              unit={isLift ? "基" : "本"}
            />
          )}
        </span>
      )}
      {unavailable ? (
        <NotFetchedBadge title={`${name}の営業状況はまだ取得できていません`} />
      ) : (
        summary && (
          <span className="inline-flex items-center gap-1.5 text-sm leading-none font-bold tabular-nums whitespace-nowrap text-primary [&_[role=img]]:size-3.5 [&_svg]:size-3.5">
            {summary.partial > 0 && (
              <span className="inline-flex items-center gap-0.5">
                <StatusMark symbol="△" lift={isLift} size="sm" />
                {summary.partial}
              </span>
            )}
            {summary.unknown > 0 && (
              <span className="inline-flex items-baseline gap-0.5">
                <span className="text-xs font-semibold text-gray-500">
                  不明
                </span>
                {summary.unknown}
              </span>
            )}
            <StatusLegendDialog name={name} kind={kind} compact />
          </span>
        )
      )}
      {source && <div className="ml-auto min-w-0 shrink-0">{source}</div>}
    </div>
  );
}
