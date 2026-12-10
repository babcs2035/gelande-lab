/**
 * コースの滑走距離（m）。詳細の「滑走距離」と、一覧の並び替えに使う保存済み集計の
 * 両方がこの計算を使い、同じスキー場で数字が食い違わないようにする。
 */

const isLength = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

/**
 * 1本の線の長さ。標高を取得済みなら斜面距離、まだなら線の保存時に必ず計算される
 * 水平距離で代える（水平距離は斜面距離より数%短い）。どちらも無ければ null。
 */
export const courseLengthMeters = (
  slopeDistance: number | null | undefined,
  horizontalDistance: number | null | undefined,
) =>
  isLength(slopeDistance)
    ? slopeDistance
    : isLength(horizontalDistance)
      ? horizontalDistance
      : null;

/** ○・△は滑走できる区間として数える（地図の「営業中のみ」と同じ） */
export const isSkiable = (status: string | null | undefined) =>
  Boolean(status && /[○〇◯△]/u.test(status));

/** ○△×のどれか（状況が分かる）。営業情報と対応付いていない・公式に載っていないコースは false */
const isStatusKnown = (status: string | null | undefined) =>
  Boolean(status && /[○〇◯△×✕✖]/u.test(status));

const isPartial = (status: string | null | undefined) =>
  Boolean(status?.includes("△"));

export type CourseDistanceLine = {
  slopeDistance: number | null | undefined;
  horizontalDistance: number | null | undefined;
  status: string | null | undefined;
};

export type CourseDistanceSummary = {
  /** 全コースの合計（m） */
  total: number;
  /** ○・△のコースの合計（m）。営業状況の出典が無いときは null */
  open: number | null;
  /** open のうち △ のコースの合計（m）。営業状況の出典が無いときは null */
  partial: number | null;
  /** 状況が分かる（○△×）コースの合計（m）。一覧の分母。営業状況の出典が無いときは null */
  known: number | null;
  /** 斜面距離が無く、水平距離で代えた線の本数 */
  fallbackLines: number;
  /** 斜面距離も水平距離も無く、合計に入らなかった線の本数 */
  missingLines: number;
};

export function summarizeCourseDistance(
  lines: readonly CourseDistanceLine[],
  hasStatusSource: boolean,
): CourseDistanceSummary | null {
  let total = 0;
  let open = 0;
  let partial = 0;
  let known = 0;
  let fallbackLines = 0;
  let missingLines = 0;
  for (const line of lines) {
    const length = courseLengthMeters(
      line.slopeDistance,
      line.horizontalDistance,
    );
    if (length === null) {
      missingLines++;
      continue;
    }
    if (!isLength(line.slopeDistance)) fallbackLines++;
    total += length;
    if (isSkiable(line.status)) open += length;
    if (isPartial(line.status)) partial += length;
    if (isStatusKnown(line.status)) known += length;
  }
  if (total <= 0) return null;
  return {
    total: Math.round(total),
    open: hasStatusSource ? Math.round(open) : null,
    partial: hasStatusSource ? Math.round(partial) : null,
    known: hasStatusSource ? Math.round(known) : null,
    fallbackLines,
    missingLines,
  };
}

/** 一覧・詳細・比較で使う滑走距離。known は古い集計・古いAPIでは届かない */
export type CourseDistanceValue = {
  total: number;
  open: number | null;
  known?: number | null;
};

/**
 * 「滑走できる距離/状況が分かる距離」。状況が不明なコースは分母から外す
 * （全部開いているのに、営業情報と対応付いていないコースの分だけ短く見えないように）。
 * 状況が分かるコースが無ければ open を null にし、分母は全コースの距離にする。
 */
export const knownCourseDistance = (
  distance: CourseDistanceValue,
): { open: number | null; total: number } => {
  const known = distance.known ?? distance.total;
  return distance.open === null || known <= 0
    ? { open: null, total: distance.total }
    : { open: Math.min(distance.open, known), total: known };
};

/** km の数字。10km 未満は小数1桁（4.5）、10km 以上は整数（39）にする */
export const formatDistanceKm = (meters: number) => {
  const km = meters / 1000;
  return km < 9.95 ? km.toFixed(1) : String(Math.round(km));
};
