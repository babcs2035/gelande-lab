/**
 * 営業時間外の持ち越しの時間の区切り。サーバー（保存時の判定）と画面（表示の文言）で同じ区切りを使う。
 * 15時から翌朝9時までの取得を「営業時間外」とし、「その日」は朝9時から数える。
 */

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** この時刻（JST）以降の取得から持ち越す */
export const AFTER_HOURS_START_HOUR = 15;
/** この時刻（JST）以降の取得は公式の表示へ戻す。「その日」もここから数える */
export const AFTER_HOURS_END_HOUR = 9;

/** 表示用の状態を公式から変えた理由。day = その日の営業の持ち越し */
export type AfterHoursBasis = "day";

const jstHour = (observedAt: Date) =>
  new Date(observedAt.getTime() + JST_OFFSET_MS).getUTCHours();

/** 15時から翌朝9時までの取得か。 */
export const isAfterHoursWindow = (observedAt: Date): boolean => {
  const hour = jstHour(observedAt);
  return hour >= AFTER_HOURS_START_HOUR || hour < AFTER_HOURS_END_HOUR;
};

/** 取得時刻が属する「その日」の始まり（直前の朝9時）。 */
export const businessDayStart = (observedAt: Date): Date => {
  const jst = new Date(observedAt.getTime() + JST_OFFSET_MS);
  const dayStart = Date.UTC(
    jst.getUTCFullYear(),
    jst.getUTCMonth(),
    jst.getUTCDate(),
    AFTER_HOURS_END_HOUR,
  );
  const start =
    jst.getUTCHours() >= AFTER_HOURS_END_HOUR
      ? dayStart
      : dayStart - 24 * HOUR_MS;
  return new Date(start - JST_OFFSET_MS);
};

/** 取得時刻が属する営業日（JSTの YYYY-MM-DD）。 */
export const businessDay = (observedAt: Date): string =>
  new Date(businessDayStart(observedAt).getTime() + JST_OFFSET_MS)
    .toISOString()
    .slice(0, 10);
