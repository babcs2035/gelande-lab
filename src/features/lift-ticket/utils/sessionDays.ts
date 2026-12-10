/**
 * ナイター・早朝営業の実施日。リフト券データの operating_hours（night / early_morning）と
 * その calendars から、シーズン中の実施日を1日1ビットに詰めて一覧へ載せる。
 * 一覧には約150スキー場ぶん載るので、日付の列挙ではなくビット列にして小さくする。
 */
import type { LiftTicketData } from "../types";
import {
  addDays,
  calendarMatchesDate,
  findClosedCalendar,
} from "./ticketCalendar";

export const SESSION_KINDS = ["night", "earlyMorning"] as const;
export type SessionKind = (typeof SESSION_KINDS)[number];

export type SessionDays = {
  /** ビット列の先頭の日（YYYY-MM-DD）。null は「実施はあるが、日は公式から読めていない」 */
  from: string | null;
  /** from から1日1ビット。16進1文字に4日ぶん（上の桁が先の日） */
  bits: string;
};
export type ResortSessionDays = Partial<Record<SessionKind, SessionDays>>;

type SessionSource = Pick<LiftTicketData, "calendars" | "operating_hours"> & {
  season?: { start_date?: string | null; end_date?: string | null } | null;
};

const HOURS_TYPE: Record<SessionKind, string> = {
  night: "night",
  earlyMorning: "early_morning",
};
const DAY_MS = 86_400_000;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;
// 壊れた日付で何年ぶんも数えないための上限
const MAX_SCAN_DAYS = 400;

const dayIndex = (from: string, day: string) =>
  Math.round((Date.parse(day) - Date.parse(from)) / DAY_MS);

const encodeBits = (flags: readonly boolean[]) => {
  let bits = "";
  for (let i = 0; i < flags.length; i += 4) {
    bits += (
      (flags[i] ? 8 : 0) |
      (flags[i + 1] ? 4 : 0) |
      (flags[i + 2] ? 2 : 0) |
      (flags[i + 3] ? 1 : 0)
    ).toString(16);
  }
  return bits;
};

/**
 * 曜日だけの決まり（土日祝など）を数える範囲。シーズンの日付が無いデータでは、
 * どのスキー場も営業している 12/1〜3/31 に限る（10月の土曜までナイターと数えない）。
 */
const dayTypeWindow = (source: SessionSource, seasonId: string) => {
  const startYear = Number(seasonId.slice(0, 4));
  const start = source.season?.start_date;
  const end = source.season?.end_date;
  return {
    start: start && DAY_PATTERN.test(start) ? start : `${startYear}-12-01`,
    end: end && DAY_PATTERN.test(end) ? end : `${startYear + 1}-03-31`,
  };
};

/** 1シーズンぶんのリフト券データから、ナイター・早朝営業の実施日を求める */
export function computeSessionDays(
  source: SessionSource,
  seasonId: string,
): ResortSessionDays {
  const calendarById = new Map(
    (source.calendars ?? []).map(calendar => [calendar.id, calendar]),
  );
  const result: ResortSessionDays = {};
  for (const kind of SESSION_KINDS) {
    const entries = (source.operating_hours ?? []).filter(
      entry => entry.hours_type === HOURS_TYPE[kind],
    );
    if (entries.length === 0) continue;
    const calendars = entries
      .flatMap(entry => entry.calendar_ids ?? [])
      .flatMap(id => calendarById.get(id) ?? []);
    const window = dayTypeWindow(source, seasonId);
    // 日付で名指しされた日は、シーズンの外でも数える
    const named = calendars
      .flatMap(calendar => [
        ...(calendar.included_dates ?? []),
        ...(calendar.included_date_ranges ?? []).flatMap(range => [
          range.start,
          range.end,
        ]),
      ])
      .filter(day => DAY_PATTERN.test(day))
      .sort();
    const scanStart =
      named.length > 0 && named[0] < window.start ? named[0] : window.start;
    const lastNamed = named.at(-1);
    const scanEnd =
      lastNamed && lastNamed > window.end ? lastNamed : window.end;
    const length = Math.min(dayIndex(scanStart, scanEnd) + 1, MAX_SCAN_DAYS);
    const days: string[] = [];
    for (let offset = 0; offset < length; offset++) {
      const day = addDays(scanStart, offset);
      const inWindow = window.start <= day && day <= window.end;
      const held = calendars.some(calendar =>
        calendarMatchesDate(
          inWindow ? calendar : { ...calendar, included_day_types: [] },
          day,
        ),
      );
      // 定休日・休業日はナイターも無い
      if (held && !findClosedCalendar(source as LiftTicketData, day))
        days.push(day);
    }
    if (days.length === 0) {
      result[kind] = { from: null, bits: "" };
      continue;
    }
    const from = days[0];
    const flags = new Array<boolean>(
      dayIndex(from, days.at(-1) ?? from) + 1,
    ).fill(false);
    for (const day of days) flags[dayIndex(from, day)] = true;
    result[kind] = { from, bits: encodeBits(flags) };
  }
  return result;
}

/** その日に実施するか。日が読めていないデータ（from が null）は false */
export const isSessionDay = (days: SessionDays, day: string): boolean => {
  if (days.from === null || !DAY_PATTERN.test(day)) return false;
  const index = dayIndex(days.from, day);
  if (index < 0) return false;
  const digit = Number.parseInt(days.bits.charAt(index >> 2), 16);
  return !Number.isNaN(digit) && ((digit >> (3 - (index & 3))) & 1) === 1;
};

/** ビット列の最後の日（その日以降に実施日は無い）。日が読めていなければ null */
export const sessionDaysEnd = (days: SessionDays): string | null =>
  days.from === null ? null : addDays(days.from, days.bits.length * 4 - 1);
