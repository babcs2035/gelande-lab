import ledgerJson from "@/private/data/resorts-temporary/latest_status_after_hours.json";
import type { AfterHoursBasis } from "@/shared/course-lift/afterHours";

export {
  type AfterHoursBasis,
  businessDay,
  businessDayStart,
  isAfterHoursWindow,
} from "@/shared/course-lift/afterHours";

/**
 * 営業時間が終わると公式がコース・リフトを「運休」「閉鎖中」へ戻すスキー場の扱い。
 *
 * 状態（○・△・×）はクローラーが取得のときに決め切る。ここで公式の文言や備考を読み直さない。
 * 台帳（latest_status_after_hours.json）に「戻す」と登録したスキー場だけ、
 * 15時から翌朝9時までの取得で、その日（朝9時から）に一度でも ○ だった行を ○ のまま出す
 * （basis: "day"）。登録していないスキー場には何もしない。
 *
 * 公式が次の営業の予定を出しているとき（運行待ちなど。クローラーが ○ の行に scheduled を付ける）は、
 * その取得を持ち越さず、公式のまま出す。予定の ○ は「その日に動いた」にも数えない。
 */

type LedgerEntry = { afterHours?: unknown };
const ledger = ledgerJson as { resorts?: Record<string, LedgerEntry> };

/** 営業時間が終わると公式が状態を戻す、と台帳に登録したスキー場か。 */
export const resetsAfterHours = (resortId: string): boolean =>
  ledger.resorts?.[resortId]?.afterHours === "resets";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isOpen = (status: unknown) =>
  typeof status === "string" && ["○", "〇", "◯"].includes(status.trim());

/** 動かすと決まっているだけで、いまは動いていない行か（クローラーが付ける印）。 */
const isScheduled = (item: Record<string, unknown>) => item.scheduled === true;

/** 取得結果に、次の営業の予定の行（scheduled）が1つでもあるか。 */
export const hasScheduledRows = (data: unknown): boolean =>
  Array.isArray(data) && data.some(item => isRecord(item) && isScheduled(item));

/**
 * その日に ○ だった行の名前（正規化済み）を、取得結果の並びから集める。
 * 予定の ○（scheduled）は動いた実績ではないので数えない。
 */
export const collectOpenedNames = (
  snapshots: readonly unknown[],
  normalizeName: (name: string) => string,
): Set<string> => {
  const names = new Set<string>();
  for (const data of snapshots) {
    if (!Array.isArray(data)) continue;
    for (const item of data) {
      if (!isRecord(item) || typeof item.name !== "string") continue;
      if (isOpen(item.status) && !isScheduled(item)) {
        names.add(normalizeName(item.name));
      }
    }
  }
  return names;
};

/**
 * 1行ぶんの表示用の状態。公式の状態を変えたときだけ basis が付く。
 *
 * その日に動いたリフトは、夜に公式が ×（運休・本日営業終了）でも △（待機・準備中）でも ○ で出す。
 * コースの △ は「一部滑走可」で滑れる状態なので、そのまま出す。
 */
export const projectAfterHoursStatus = (input: {
  kind: "course" | "lift";
  officialStatus: "○" | "△" | "×" | null;
  /** その日に一度でも ○ だったか */
  openedToday: boolean;
}): { status: "○" | "△" | "×" | null; basis: AfterHoursBasis | null } => {
  const { officialStatus } = input;
  if (officialStatus === "○") return { status: officialStatus, basis: null };
  if (officialStatus === "△" && input.kind === "course") {
    return { status: officialStatus, basis: null };
  }
  return input.openedToday
    ? { status: "○", basis: "day" }
    : { status: officialStatus, basis: null };
};
