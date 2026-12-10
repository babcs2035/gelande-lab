import { useSyncExternalStore } from "react";
import type { FinalizedResortMapData } from "@/lib/finalizedResortGeojsonShared";
import { businessDay } from "@/shared/course-lift/afterHours";
import { createMapCourseStatusSummary } from "./courseStatusSummary";

/**
 * 営業時間外の持ち越し（その日の営業）を出しているスキー場で、
 * 「公式のいまの状態」へ切り替えて見るための表示の切り替え。
 *
 * 地図のデータの status は表示用の状態で、持ち越した行だけ officialStatus と statusBasis を持つ。
 * 持ち越しの無いスキー場では何も起きない。
 */

export type HeldOperation = {
  /** 地図のボタンに出す短い名前（例: 「今日の営業」「昨日の営業」） */
  label: string;
  /** お知らせに出す文（例: 「今日(12/10)の営業状況を表示しています」） */
  message: string;
};

type Section =
  | FinalizedResortMapData["courses"]
  | FinalizedResortMapData["lifts"];

const bases = (section: Section) =>
  new Set(
    (section?.features ?? []).flatMap(feature =>
      feature.properties.statusBasis ? [feature.properties.statusBasis] : [],
    ),
  );

const DAY_MS = 24 * 60 * 60 * 1000;

/** その時刻のJSTの日付（YYYY-MM-DD）。 */
const jstDate = (date: Date) =>
  new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * 営業日の呼び方。見ている日と同じ日なら「今日」、前の日なら「昨日」、それより前は日付だけ。
 * お知らせには日付も添える（例: 「昨日(12/10)」）。
 */
const dayNames = (day: string, now: Date) => {
  const [month, date] = day.slice(5).split("-").map(Number);
  const daysAgo = Math.round(
    (Date.parse(jstDate(now)) - Date.parse(day)) / DAY_MS,
  );
  const word = daysAgo === 0 ? "今日" : daysAgo === 1 ? "昨日" : null;
  return word
    ? { short: word, long: `${word}(${month}/${date})` }
    : { short: `${month}/${date}`, long: `${month}月${date}日` };
};

/**
 * 持ち越しを出しているか。出していれば、何を出しているかの名前と文を返す。
 * now は見ている時刻（「今日」「昨日」の呼び分けに使う）。
 */
export function getHeldOperation(
  data: FinalizedResortMapData | null,
  now: Date = new Date(),
): HeldOperation | null {
  if (!data) return null;
  const dayTimes = [data.courses, data.lifts].flatMap(section =>
    bases(section).has("day")
      ? [section?.observedAt ? Date.parse(section.observedAt) : Number.NaN]
      : [],
  );
  if (dayTimes.length === 0) return null;
  const times = dayTimes.filter(Number.isFinite);
  if (times.length === 0) {
    return {
      label: "その日の営業",
      message: "その日の営業状況を表示しています",
    };
  }
  const names = dayNames(businessDay(new Date(Math.max(...times))), now);
  return {
    label: `${names.short}の営業`,
    message: `${names.long}の営業状況を表示しています`,
  };
}

const liveCache = new WeakMap<FinalizedResortMapData, FinalizedResortMapData>();

const toLiveSection = <S extends NonNullable<Section>>(
  section: S | null,
): S | null =>
  section
    ? ({
        ...section,
        features: section.features.map(feature =>
          feature.properties.statusBasis
            ? {
                ...feature,
                properties: {
                  ...feature.properties,
                  status: feature.properties.officialStatus ?? null,
                },
              }
            : feature,
        ),
      } as S)
    : null;

/** 持ち越した行を公式のいまの状態へ戻した地図のデータ。持ち越しが無ければ同じものを返す。 */
export function toLiveOperationData(
  data: FinalizedResortMapData | null,
): FinalizedResortMapData | null {
  if (!data || !getHeldOperation(data)) return data;
  const cached = liveCache.get(data);
  if (cached) return cached;
  const courses = toLiveSection(data.courses);
  const summary = createMapCourseStatusSummary(courses);
  const live: FinalizedResortMapData = {
    ...data,
    courses,
    lifts: toLiveSection(data.lifts),
    courseStatusSummary: summary
      ? { ...summary, sourceLabels: data.courseStatusSummary?.sourceLabels }
      : null,
  };
  liveCache.set(data, live);
  return live;
}

// ---- 公式のいまの状態を見ているスキー場（1つだけ。別のスキー場を開いたら持ち越しの表示へ戻る） ----

let liveResortId: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function setLiveOperationResort(resortId: string | null) {
  if (liveResortId === resortId) return;
  liveResortId = resortId;
  for (const listener of listeners) listener();
}

/** このスキー場で、公式のいまの状態を見ているか。 */
export const useIsLiveOperationView = (resortId: string | null) =>
  useSyncExternalStore(
    subscribe,
    () => resortId !== null && liveResortId === resortId,
    () => false,
  );

// ---- お知らせを今後出さない設定（このブラウザに保存） ----

const NOTICE_HIDDEN_KEY = "operationViewNoticeHidden";

export const isHeldNoticeHidden = () => {
  try {
    return window.localStorage.getItem(NOTICE_HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
};

export const hideHeldNotice = () => {
  try {
    window.localStorage.setItem(NOTICE_HIDDEN_KEY, "1");
  } catch {
    // 保存できない環境では、今回だけ閉じる
  }
};
