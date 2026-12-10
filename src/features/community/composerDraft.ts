import { z } from "zod";
import { MAX_COMPOSER_PHOTOS } from "./composerItems";
import { reportEntrySchema } from "./contract";

// Drafts accept incomplete required fields, but never arbitrary persisted data.
const draftItemSchema = z.object({
  entry: z.object(reportEntrySchema.shape),
  observedOn: z.string().max(10),
  observedTime: z.string().max(5).nullable(),
  timeEdited: z.boolean(),
  locationEdited: z.boolean(),
  targetEdited: z.boolean(),
  pinOnly: z.boolean().default(false),
  idempotencyKey: z.string().uuid(),
});
const draftBaseShape = {
  version: z.number().int().positive().nullable(),
  removedPhotoIds: z.array(z.string().min(1).max(200)).max(6),
  liftSpeedText: z.string().max(10),
  kmhText: z.string().max(10),
  rideMinutesText: z.string().max(4).default(""),
  rideSecondsText: z.string().max(2).default(""),
  photosMissing: z.boolean().default(false),
};
const currentDraftSchema = z.object({
  ...draftBaseShape,
  /** 写真1枚（または写真なしの1件）ごとの入力 */
  items: z.array(draftItemSchema).max(MAX_COMPOSER_PHOTOS),
  /** 入力していた項目の clientKey */
  activeKey: z.string().uuid().nullable(),
  /** 保存した写真の並び順に対応する、項目の clientKey */
  photoKeys: z.array(z.string().uuid()).max(MAX_COMPOSER_PHOTOS),
});
// 写真が1枚だけだったころの下書き。24時間は残るので、今の形に読み替える。
const legacyDraftSchema = z
  .object({
    ...draftBaseShape,
    report: z.object({
      observedOn: z.string().max(10),
      observedTime: z.string().max(5).nullable(),
      entries: z.array(z.object(reportEntrySchema.shape)).max(1),
    }),
    idempotencyKey: z.string().uuid(),
    timeEdited: z.boolean(),
    locationEdited: z.boolean(),
    targetEdited: z.boolean(),
    pinOnly: z.boolean().default(false),
  })
  .transform(({ report, idempotencyKey, ...rest }) => {
    const { timeEdited, locationEdited, targetEdited, pinOnly, ...base } = rest;
    const [entry] = report.entries;
    return {
      ...base,
      items: entry
        ? [
            {
              entry,
              observedOn: report.observedOn,
              observedTime: report.observedTime,
              timeEdited,
              locationEdited,
              targetEdited,
              pinOnly,
              idempotencyKey,
            },
          ]
        : [],
      activeKey: entry?.clientKey ?? null,
      photoKeys: entry ? [entry.clientKey] : [],
    };
  });
export const composerDraftSchema = z.union([
  currentDraftSchema,
  legacyDraftSchema,
]);

export function currentTokyoDateTime(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return {
    observedOn: `${values.year}-${values.month}-${values.day}`,
    observedTime: `${values.hour}:${values.minute}`,
  };
}

export function geolocationMessage(code: number) {
  if (code === 1)
    return "位置情報の利用が許可されていません。ブラウザの設定を確認するか、地図で場所を選んでください。";
  if (code === 3)
    return "現在位置の取得がタイムアウトしました。もう一度試すか、地図で場所を選んでください。";
  return "現在位置を取得できませんでした。電波状況を確認するか、地図で場所を選んでください。";
}
