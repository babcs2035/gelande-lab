"use client";

import type { ReactNode } from "react";
import type { CourseStatusSummary } from "@/lib/courseStatusSummary";
import {
  formatDistanceKm,
  knownCourseDistance,
} from "@/shared/course-lift/courseDistance";
import type { CourseDistance } from "../utils/courseChartColumns";
import { NotFetchedBadge, StatusMark } from "./CompactInfo";
import { StatusLegendDialog } from "./CourseStatusTable";

/**
 * 「営業中/全体」を1つの値として出す。一覧カードの数字と同じく全体を青の太字にし、
 * 単位は小さく添える。距離は分子にも付ける（一覧の「39km/40km」と同じ書き方）。
 */
function ActiveOfTotal({
  active,
  total,
  unit,
  unitOnActive = false,
}: {
  active: ReactNode | null;
  total: ReactNode;
  unit: string;
  /** 分子にも単位を付ける（距離。一覧の「12km/37km」と同じ） */
  unitOnActive?: boolean;
}) {
  return (
    <span className="inline-flex items-baseline whitespace-nowrap">
      {active !== null && (
        <>
          {active}
          {unitOnActive && (
            <span className="ml-px text-xs font-semibold">{unit}</span>
          )}
          <span className="mx-px">/</span>
        </>
      )}
      {total}
      <span className="ml-px text-xs font-semibold">{unit}</span>
    </span>
  );
}

/**
 * 詳細の距離は小数1桁（11.9km/37.1km）。一覧より幅に余裕があるので、
 * 一覧の「10km 以上は整数」にはせず、内訳・不明と桁をそろえる。
 * 数字の枠が狭い（パネル幅 346px など）ときだけ一覧と同じ書き方に戻し、
 * 1行目（距離と ○△ の内訳）が折り返さないようにする
 */
const roundTo100m = (meters: number) => Math.round(meters / 100) * 100;

function DetailKm({ meters }: { meters: number }) {
  return (
    <>
      <span className="hidden @min-[16.5rem]/operation:inline">
        {(meters / 1000).toFixed(1)}
      </span>
      <span className="@min-[16.5rem]/operation:hidden">
        {formatDistanceKm(meters)}
      </span>
    </>
  );
}

const DETAIL_VALUE_CLASS =
  "inline-flex items-center text-sm leading-none font-bold tabular-nums whitespace-nowrap text-primary [&_[role=img]]:size-3.5 [&_svg]:size-3.5";

/** 「○10km」のように、状況の印と距離を1つの塊にする */
function MarkedKm({ symbol, meters }: { symbol: "○" | "△"; meters: number }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      <StatusMark symbol={symbol} size="sm" />
      <DetailKm meters={meters} />
      <span className="text-xs font-semibold">km</span>
    </span>
  );
}

/** 状況が不明で分母から外した距離・本数。「＋不明 0.9km」「＋不明 0.9km · 2本」 */
function UnknownCourses({
  meters,
  count,
}: {
  meters: number;
  /** 本数も添えるとき（一覧を開いているとき） */
  count?: number;
}) {
  return (
    <span className="inline-flex items-baseline gap-0.5">
      <span className="text-xs font-semibold text-gray-500">＋不明</span>
      {meters > 0 && (
        <>
          <DetailKm meters={meters} />
          <span className="text-xs font-semibold">km</span>
        </>
      )}
      {meters > 0 && count !== undefined && (
        <span className="mx-0.5 text-xs font-semibold text-gray-500">·</span>
      )}
      {count !== undefined && (
        <>
          {count}
          <span className="text-xs font-semibold">本</span>
        </>
      )}
    </span>
  );
}

/**
 * 概要タブの先頭に置く、コース・リフトの営業状況の1行。
 * コースは「滑走できる距離/状況が分かる距離」（一覧カードと同じ数字）を主役にする。
 * 一覧を畳んでいる間は距離だけにし、内訳（○ と △ の距離）と、分母から外した
 * 状況が不明な距離を「＋不明0.9km」と添える（分母の外にある分。入らなければこの塊から次の行へ送る）。
 * 一覧を開いている間は本数（滑走できる本数/状況が分かる本数）も並べる。
 * リフトは「運行中/全基数」を主役にし、△・不明の数はその後ろに添える。
 * コースの△（一部滑走可）は滑走できる数に含める（一覧・地図の「営業中のみ」と同じ）。
 * リフトの△（待機）は運行中に含めない（一覧の運行数と同じ）。
 */
export function OperationHeadline({
  kind,
  summary,
  distance,
  unavailable,
  collapsed = false,
  source,
}: {
  kind: "course" | "lift";
  summary: CourseStatusSummary | null;
  /** コースの滑走距離（m）。リフトと、距離を測れない地図では null */
  distance?: CourseDistance | null;
  /** 出典が未登録で、営業状況そのものが取得できていない */
  unavailable: boolean;
  /** 一覧を畳んでいる。コースは距離だけを出す */
  collapsed?: boolean;
  source?: ReactNode;
}) {
  const isLift = kind === "lift";
  const name = isLift ? "リフト" : "コース";
  const total = summary?.total ?? 0;
  const active =
    summary && !unavailable
      ? String(isLift ? summary.open : summary.open + summary.partial)
      : null;
  // コースは、状況が不明なものを分母から外す（一覧カードと同じ）
  const unknownCount = !isLift && active !== null ? (summary?.unknown ?? 0) : 0;
  const knownCount = total - unknownCount;
  const countActive = unknownCount > 0 && knownCount <= 0 ? null : active;
  const countTotal = countActive === null ? total : knownCount;
  const known =
    distance && !unavailable
      ? knownCourseDistance(distance)
      : distance
        ? { open: null, total: distance.total }
        : null;
  const unknownDistance =
    distance && known && known.total < distance.total
      ? distance.total - known.total
      : 0;
  // 畳んでいる間のコースは距離だけ（距離が出ないスキー場は本数のまま）
  const distanceOnly = !isLift && collapsed && known !== null;
  const partialDistance = distance?.partial ?? 0;
  // 分母から外したコース。距離か本数のどちらかがあれば「＋不明」を出す
  const hasUnknownCourses =
    !isLift &&
    active !== null &&
    (unknownDistance > 0 || (summary?.unknown ?? 0) > 0);
  // 内訳は 0.1km に丸めて出す。○ は丸めた分子から丸めた △ を引き、○＋△ が分子と合うようにする
  const openKm = known?.open != null ? roundTo100m(known.open) : 0;
  const partialKm = Math.min(roundTo100m(partialDistance), openKm);
  const circleKm = openKm - partialKm;
  // 滑れる距離が 0km なら内訳は出さない。距離のある印だけを並べる（○ だけ・△ だけでも出す）
  const showBreakdown = distanceOnly && openKm > 0;
  return (
    <div className="flex min-w-0 flex-1 items-baseline gap-x-1 rounded-lg bg-slate-50 px-1.5 py-1">
      <h3 className="shrink-0 text-sm font-semibold whitespace-nowrap text-slate-900">
        {name}
      </h3>
      {/* 値は名前の右の枠で折り返す。2行目は名前の下ではなく、数字の頭にそろえる */}
      {/* 行の間は詰める（2行目の「出典」は上下を少しはみ出させ、行の高さを決めさせない） */}
      <div className="@container/operation flex min-w-0 flex-1 flex-wrap items-center gap-x-1">
        {(known || total > 0) && (
          <span className="inline-flex h-5 items-center gap-2 text-base leading-none font-bold tabular-nums text-primary">
            {known && (
              <ActiveOfTotal
                active={
                  active !== null && known.open !== null ? (
                    <DetailKm meters={known.open} />
                  ) : null
                }
                total={<DetailKm meters={known.total} />}
                unit="km"
                unitOnActive
              />
            )}
            {total > 0 && !distanceOnly && (
              <ActiveOfTotal
                active={countActive}
                total={String(countTotal)}
                unit={isLift ? "基" : "本"}
              />
            )}
          </span>
        )}
        {unavailable ? (
          <NotFetchedBadge
            title={`${name}の営業状況はまだ取得できていません`}
          />
        ) : (
          summary &&
          (distanceOnly
            ? showBreakdown && (
                // 括弧で、分子（滑走できる距離）の内訳だと分かるようにする
                <span className={DETAIL_VALUE_CLASS}>
                  <span className="mr-px font-normal text-gray-400">(</span>
                  {circleKm > 0 && <MarkedKm symbol="○" meters={circleKm} />}
                  {partialKm > 0 && (
                    <span className={circleKm > 0 ? "ml-1" : undefined}>
                      <MarkedKm symbol="△" meters={partialKm} />
                    </span>
                  )}
                  <span className="ml-px font-normal text-gray-400">)</span>
                </span>
              )
            : summary.partial > 0 && (
                <span className={DETAIL_VALUE_CLASS}>
                  <span className="inline-flex items-center gap-0.5">
                    <StatusMark symbol="△" lift={isLift} size="sm" />
                    {summary.partial}
                  </span>
                </span>
              ))
        )}
        {!unavailable && isLift && (summary?.unknown ?? 0) > 0 && (
          <span className={DETAIL_VALUE_CLASS}>
            <span className="inline-flex items-baseline gap-0.5">
              <span className="text-xs font-semibold text-gray-500">不明</span>
              {summary?.unknown}
            </span>
          </span>
        )}
        {/* 「＋不明」・説明・出典は1つの塊にする。入る幅があれば1行目に続け、
            入らなければ塊ごと2行目へ送る（「＋不明」が行頭に来て、分母の外の分だと読める） */}
        <span className="flex grow items-center gap-x-1 whitespace-nowrap">
          {!unavailable && summary && (
            <>
              {hasUnknownCourses && (
                <span className={DETAIL_VALUE_CLASS}>
                  <UnknownCourses
                    meters={unknownDistance}
                    count={distanceOnly ? undefined : summary.unknown}
                  />
                </span>
              )}
              <StatusLegendDialog name={name} kind={kind} compact />
            </>
          )}
          {source && (
            <span className="-my-0.5 ml-auto min-w-0 shrink-0">{source}</span>
          )}
        </span>
      </div>
    </div>
  );
}
