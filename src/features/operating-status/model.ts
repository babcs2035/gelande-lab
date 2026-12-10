import type { ResortOperatingCounts } from "@/features/home/utils/operatingCounts";

/**
 * スキー場が営業しているかどうかの決まり。状態は「営業」か「休業」の2つだけ。
 *
 * 1. 人またはAIが入れた「営業する期間」が今季に1件でもあるスキー場は、
 *    その期間の中の日だけ営業、外の日は休業にする。クローラーの本数は見ない。
 * 2. 期間の指定が無いスキー場は、営業情報クローラーの値で決める。
 *    コースかリフトが1本以上動いていれば営業。
 *
 * 公式の料金表に載る営業期間（リフト券データの season）は、この判定に使わない。
 * 雪が早く降って前倒しで開くことがあり、期間だけでは営業しているかを決められないため。
 */

/** 営業する期間。日付は日本時間の YYYY-MM-DD */
export type OperatingPeriodRange = {
  /** 営業を始める日。null は「以前から営業」 */
  startDate: string | null;
  /** この日まで営業。null は「終わりは未定」 */
  endDate: string | null;
};

export type OperatingBasis =
  // 人またはAIが入れた期間で決まった
  | "period"
  // 営業情報クローラーの本数で決まった
  | "crawler";

export type OperatingState = {
  open: boolean;
  basis: OperatingBasis;
  /** 期間の指定で休業のとき、次に営業が始まる日 */
  nextStartDate: string | null;
};

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;

/** 実在する日付の YYYY-MM-DD か */
export const isOperatingDay = (value: string): boolean => {
  if (!DAY_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
};

/** 日本時間の今日 */
export const operatingToday = (now: Date): string =>
  new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);

/**
 * 今季の始まりの日（直近の9月1日）。前のシーズンの指定を次のシーズンへ持ち越さないために使う。
 * 夏まで営業する場（月山など）も、秋に開く場（屋内・人工雪）も同じシーズンに入る。
 */
export const operatingSeasonStart = (today: string): string => {
  const year = Number(today.slice(0, 4));
  return today.slice(5) >= "09-01" ? `${year}-09-01` : `${year - 1}-09-01`;
};

/** 期間が今季のものか。終わりの日（未定なら始まりの日）が今季に入っていれば今季 */
export const isCurrentSeasonPeriod = (
  period: OperatingPeriodRange,
  today: string,
): boolean => {
  const anchor = period.endDate ?? period.startDate;
  return anchor !== null && anchor >= operatingSeasonStart(today);
};

export const isDayInPeriod = (
  period: OperatingPeriodRange,
  day: string,
): boolean =>
  (period.startDate === null || period.startDate <= day) &&
  (period.endDate === null || day <= period.endDate);

/** 始まりと終わりの前後が合っていて、どちらかは入っている */
export const isValidOperatingPeriod = (period: OperatingPeriodRange) =>
  (period.startDate !== null || period.endDate !== null) &&
  (period.startDate === null || isOperatingDay(period.startDate)) &&
  (period.endDate === null || isOperatingDay(period.endDate)) &&
  (period.startDate === null ||
    period.endDate === null ||
    period.startDate <= period.endDate);

/**
 * クローラーの値で営業しているか。不明の線が混ざって本数が出ないときも、
 * 滑走できる距離が出ていればコースが1本以上開いている。
 */
export const isOperatingByCounts = (counts: ResortOperatingCounts): boolean =>
  (counts.courses?.active ?? 0) > 0 ||
  (counts.lifts?.active ?? 0) > 0 ||
  (counts.courseDistance?.open ?? 0) > 0;

export const resolveOperatingState = (
  periods: readonly OperatingPeriodRange[],
  counts: ResortOperatingCounts,
  today: string,
): OperatingState => {
  const current = periods.filter(period =>
    isCurrentSeasonPeriod(period, today),
  );
  if (current.length === 0)
    return {
      open: isOperatingByCounts(counts),
      basis: "crawler",
      nextStartDate: null,
    };
  const open = current.some(period => isDayInPeriod(period, today));
  const upcoming = current
    .flatMap(period =>
      period.startDate !== null && period.startDate > today
        ? [period.startDate]
        : [],
    )
    .sort();
  return {
    open,
    basis: "period",
    nextStartDate: open ? null : (upcoming[0] ?? null),
  };
};

/**
 * 期間の指定で休業のスキー場は、公式に古い表示が残っていても、
 * 動いているコース・リフトを0として扱う（一覧・並び替え・規模の絞り込みが同じ値を見る）。
 */
export const closeOperatingCounts = (
  counts: ResortOperatingCounts,
): ResortOperatingCounts => ({
  ...counts,
  courses: counts.courses ? { ...counts.courses, active: 0 } : null,
  lifts: counts.lifts ? { ...counts.lifts, active: 0 } : null,
  courseDistance: counts.courseDistance
    ? { ...counts.courseDistance, open: 0 }
    : counts.courseDistance,
  openElevation: null,
});

/** 一覧に出す営業状況と、それに合わせた本数 */
export const applyOperatingState = (
  periods: readonly OperatingPeriodRange[],
  counts: ResortOperatingCounts,
  today: string,
): { operating: OperatingState; operatingCounts: ResortOperatingCounts } => {
  const operating = resolveOperatingState(periods, counts, today);
  return {
    operating,
    operatingCounts:
      operating.basis === "period" && !operating.open
        ? closeOperatingCounts(counts)
        : counts,
  };
};

/** 「12/12」。年は出さない */
export const formatOperatingDay = (day: string): string =>
  `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;

/** 「12/12〜」「〜3/31」「12/5〜12/6」「12/5」 */
export const formatOperatingPeriod = (period: OperatingPeriodRange): string => {
  const { startDate, endDate } = period;
  if (startDate !== null && endDate !== null)
    return startDate === endDate
      ? formatOperatingDay(startDate)
      : `${formatOperatingDay(startDate)}〜${formatOperatingDay(endDate)}`;
  if (startDate !== null) return `${formatOperatingDay(startDate)}〜`;
  return endDate !== null ? `〜${formatOperatingDay(endDate)}` : "";
};
