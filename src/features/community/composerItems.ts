// 投稿画面の「写真1枚（または写真なしの1件）ごとの入力」を、画面の部品から分けて持つ。
import type { CommunityMapData, ReportEntryDraft } from "./contract";
import { nearestCourseId, reportLocationError } from "./location";
import { reportResortId, resortReportMap } from "./mapData";

/** 1回に選べる写真の上限。投稿タブのまとめカードが 3×3 で並べる枚数と同じ */
export const MAX_COMPOSER_PHOTOS = 9;

type Kind = ReportEntryDraft["kind"];

/**
 * 保存するときの1件ぶん（写真1枚＝1か所＝1件）。写真を複数選ぶと、同じ種類の
 * 項目が写真の数だけ並び、1件ずつ順に送る。
 */
export type ComposerItem = {
  entry: ReportEntryDraft;
  observedOn: string;
  observedTime: string | null;
  /** 日時を手で直した（写真の撮影日時で上書きしない） */
  timeEdited: boolean;
  /** 場所を手で決めた（写真の位置情報で上書きしない） */
  locationEdited: boolean;
  /** コース・リフトを手で選んだ（場所からの補完で上書きしない） */
  targetEdited: boolean;
  /** 地図で点を置いた直後。コース・リフトの選択を地図へ送らない */
  pinOnly: boolean;
  /** 送り直しても二重に保存されないための、この1件の鍵 */
  idempotencyKey: string;
};

export const isPointKind = (kind: Kind) => kind === "MOGUL" || kind === "ITEM";

export const blankEntry = (kind: Kind): ReportEntryDraft => ({
  clientKey: crypto.randomUUID(),
  kind,
  courseId: null,
  liftId: null,
  body: "",
  snowQualities: [],
  status: null,
  crowding: null,
  latitude: null,
  longitude: null,
  itemType: null,
  size: null,
  waitMinutes: null,
  liftSpeed: null,
  liftSpeedLevel: null,
  depth: null,
});

export function blankItem(
  kind: Kind,
  observedOn: string,
  patch: Partial<ReportEntryDraft> = {},
): ComposerItem {
  return {
    entry: { ...blankEntry(kind), ...patch },
    observedOn,
    observedTime: null,
    timeEdited: false,
    locationEdited: false,
    targetEdited: Boolean(patch.courseId || patch.liftId),
    pinOnly: false,
    idempotencyKey: crypto.randomUUID(),
  };
}

/** 足りない必須項目。項目名 → 警告文 */
export function itemMissing(
  item: ComposerItem,
  hasPhoto: boolean,
  mapData: CommunityMapData,
  resortId: string,
  editing: boolean,
): Record<string, string> {
  const { entry } = item;
  const missing: Record<string, string> = {};
  if (!item.observedOn || !item.observedTime)
    missing.日時 = "日付と時刻を入力してください。";
  if (
    isPointKind(entry.kind) &&
    (entry.latitude == null || entry.longitude == null)
  )
    missing.場所 = "地図で場所を指定してください。";
  if (
    entry.kind === "COURSE" &&
    !mapData.courses.some(course => course.id === entry.courseId)
  )
    missing.コース = "コースを選択してください。";
  if (
    entry.kind === "LIFT" &&
    !mapData.lifts.some(lift => lift.id === entry.liftId)
  )
    missing.リフト = "リフトを選択してください。";
  // コース・リフトの状況は、写真があれば省ける
  if (
    (entry.kind === "COURSE" || entry.kind === "LIFT") &&
    !entry.status &&
    !hasPhoto
  )
    missing.状況 = "状況を選択してください。";
  if (entry.kind === "ITEM" && !entry.itemType)
    missing.アイテム = "アイテムを選択してください。";
  if (entry.longitude != null && entry.latitude != null) {
    const locationError = reportLocationError(
      [entry.longitude, entry.latitude],
      resortReportMap(
        mapData,
        editing ? resortId : reportResortId(mapData, entry, resortId),
      ),
    );
    if (locationError) missing.場所 = locationError;
  }
  return missing;
}

/** 足りないのが「どこの写真か」（場所・コース・リフト）だけかどうか */
export const missingPlace = (missing: Record<string, string>) =>
  Boolean(missing.場所 || missing.コース || missing.リフト);

/**
 * 写真の撮影日時と位置情報を、その写真の項目へ入れる。手で直した日時・場所・
 * 対象は上書きしない。位置情報があれば、近いコース（リフトの投稿はリフト）も入れる。
 */
export function withPhotoMeta(
  item: ComposerItem,
  takenAt: { observedOn: string; observedTime: string | null } | null,
  gps: [number, number] | null,
  mapData: Pick<CommunityMapData, "courses" | "lifts">,
): ComposerItem {
  let next = item;
  if (takenAt && !item.timeEdited)
    next = {
      ...next,
      observedOn: takenAt.observedOn,
      observedTime: takenAt.observedTime,
      timeEdited: true,
    };
  if (gps && !item.locationEdited && item.entry.latitude == null) {
    const entry = { ...next.entry, longitude: gps[0], latitude: gps[1] };
    if (!item.targetEdited) {
      if (entry.kind === "LIFT")
        entry.liftId = nearestCourseId(gps, mapData.lifts);
      else entry.courseId = nearestCourseId(gps, mapData.courses);
    }
    next = { ...next, entry };
  }
  return next;
}

/** 撮った時刻の順に並べる。時刻のない項目は、その日の最後に置く */
export function sortItemsByTime(items: readonly ComposerItem[]) {
  const key = (item: ComposerItem) =>
    `${item.observedOn || "9999-99-99"} ${item.observedTime ?? "99:99"}`;
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => key(a.item).localeCompare(key(b.item)) || a.index - b.index)
    .map(({ item }) => item);
}
