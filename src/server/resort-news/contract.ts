import { z } from "zod";
import {
  isResortNewsDate,
  RESORT_NEWS_BODY_MAX,
  RESORT_NEWS_BRIEF_TONES,
  RESORT_NEWS_KINDS,
  RESORT_NEWS_REASONS,
  RESORT_NEWS_TEXT_MAX,
  resortNewsKindOf,
} from "@/features/resort-news/model";
import { skiResortIdSchema } from "@/server/ski-resorts/adminContract";

/**
 * スキー場の一言ニュース（resort_news）の保存単位。1件=1行。
 *
 * 書き手は2つ。
 * - 管理画面: 投稿するとそのまま掲載する。取り下げと、確認待ちの掲載もここから行う。
 * - 自動取得: 確かなものは掲載、怪しいものは確認待ち（held）で入れる。
 */
export const RESORT_NEWS_STATUSES = [
  // 掲載中（期限を過ぎたら画面には出さない）
  "published",
  // 自動取得の確認待ち。公開しない
  "held",
  // 取り下げた
  "withdrawn",
  // 同じ系列の新しい投稿で置き換えた
  "replaced",
] as const;
export type ResortNewsStatus = (typeof RESORT_NEWS_STATUSES)[number];

export const RESORT_NEWS_ORIGINS = ["manual", "auto"] as const;
/** 自動取得の出どころ。コース・リフトの数、クローラーのコメント、お知らせ一覧、トップページ、公式SNS（Instagram・Facebook・Threads） */
export const RESORT_NEWS_DETECTORS = [
  "operation",
  "comment",
  "news",
  "top",
  "instagram",
  "facebook",
  "threads",
] as const;

export const RESORT_NEWS_MAX_BODY_BYTES = 32 * 1024;
/** 管理画面の一覧に出す件数（新しい順） */
export const RESORT_NEWS_ADMIN_LIMIT = 300;

const emptyToNull = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? null : value;

const httpUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .refine(value => {
    try {
      return ["http:", "https:"].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  }, "http か https のURLを入れてください");

export const resortNewsCreateSchema = z
  .object({
    resortId: skiResortIdSchema,
    kind: z.enum(RESORT_NEWS_KINDS),
    date: z.preprocess(
      emptyToNull,
      z
        .string()
        .refine(isResortNewsDate, "日付を確認してください")
        .nullable()
        .default(null),
    ),
    reason: z.preprocess(
      emptyToNull,
      z.enum(RESORT_NEWS_REASONS).nullable().default(null),
    ),
    text: z
      .string()
      .trim()
      .min(1, "一言を入れてください")
      .max(RESORT_NEWS_TEXT_MAX, `一言は${RESORT_NEWS_TEXT_MAX}字までです`),
    body: z.preprocess(
      emptyToNull,
      z
        .string()
        .trim()
        .max(RESORT_NEWS_BODY_MAX, `補足は${RESORT_NEWS_BODY_MAX}字までです`)
        .nullable()
        .default(null),
    ),
    sourceUrl: z.preprocess(
      emptyToNull,
      httpUrlSchema.nullable().default(null),
    ),
    /** AIが書いた一言の明暗。入れると text を題名、body を一文のまとめとして出す */
    tone: z.enum(RESORT_NEWS_BRIEF_TONES).nullable().default(null),
    status: z.enum(["published", "held"]).default("published"),
    origin: z.enum(RESORT_NEWS_ORIGINS),
    detector: z.enum(RESORT_NEWS_DETECTORS).nullable().default(null),
    confidence: z.number().min(0).max(1).nullable().default(null),
    evidence: z.string().max(8000).nullable().default(null),
    editorId: z.string().max(100).nullable().default(null),
  })
  .superRefine((value, context) => {
    const definition = resortNewsKindOf(value.kind);
    // AIの一言は日付を文に書くので、日付の欄が空でも受け取る（期限は掲載からの日数で決まる）
    if (definition.dateRequired && !value.date && value.tone === null)
      context.addIssue({
        code: "custom",
        path: ["date"],
        message: `${definition.dateLabel}を入れてください`,
      });
  });
export type ResortNewsCreate = z.infer<typeof resortNewsCreateSchema>;

export const resortNewsStatusChangeSchema = z.object({
  id: z.string().min(1).max(100),
  /** published は確認待ちを掲載する、withdrawn は取り下げる */
  status: z.enum(["published", "withdrawn"]),
  editorId: z.string().max(100).nullable().default(null),
});
export type ResortNewsStatusChange = z.infer<
  typeof resortNewsStatusChangeSchema
>;

export const resortNewsRecordSchema = z.object({
  id: z.string(),
  resortId: z.string(),
  kind: z.string(),
  date: z.string().nullable(),
  reason: z.string().nullable(),
  text: z.string(),
  body: z.string().nullable(),
  // tone を返さない古いデータAPIの応答も読めるようにする
  tone: z.string().nullable().default(null),
  sourceUrl: z.string().nullable(),
  status: z.string(),
  origin: z.string(),
  detector: z.string().nullable(),
  publishedAt: z.iso.datetime({ offset: true }).nullable(),
  expiresAt: z.iso.datetime({ offset: true }),
  createdAt: z.iso.datetime({ offset: true }),
});
export type ResortNewsRecord = z.infer<typeof resortNewsRecordSchema>;

export const resortNewsListResponseSchema = z.object({
  news: z.array(resortNewsRecordSchema),
});

export const resortNewsWriteResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("saved"), news: resortNewsRecordSchema }),
  // 日付が過ぎていて、掲載してもすぐ消える
  z.object({ status: z.literal("expired") }),
  z.object({ status: z.literal("not_found") }),
]);
export type ResortNewsWriteResult = z.infer<typeof resortNewsWriteResultSchema>;

export class UnknownResortNewsResortError extends Error {
  constructor(readonly resortId: string) {
    super(`Unknown resort: ${resortId}`);
    this.name = "UnknownResortNewsResortError";
  }
}
