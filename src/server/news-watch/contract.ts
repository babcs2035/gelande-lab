import { z } from "zod";
import { isOperatingDay } from "@/features/operating-status/model";
import { RESORT_NEWS_KINDS } from "@/features/resort-news/model";
import { SOCIAL_PLATFORMS, type SocialPlatform } from "./socialPlatforms";

/**
 * 一言ニュースの材料の変化（変化の箱、resort_news_changes）の受け渡し。
 *
 * - 機械（このアプリの定期実行）が、クローラーのコメント・お知らせの項目・公式SNSの投稿を
 *   前回と比べて、営業に関わる変化を pending で入れる。
 * - AI（スキル write-ski-resort-news-brief）が pending を読み、判断（載せる一言・営業する期間）を返す。
 */
export const NEWS_WATCH_PLACES = ["comment", "news"] as const;
export const NEWS_WATCH_STATUSES = ["pending", "done", "dropped"] as const;
export const NEWS_WATCH_TONES = ["bright", "dark", "neutral"] as const;

export const NEWS_WATCH_MAX_BODY_BYTES = 128 * 1024;
export const NEWS_WATCH_PENDING_LIMIT_DEFAULT = 20;
export const NEWS_WATCH_PENDING_LIMIT_MAX = 100;
/** 見回りを重ねて走らせないためのDBの鍵（同じDBを見る本番と検証の間で使う） */
export const NEWS_WATCH_LOCK_NAMESPACE = 0x4e57_4348;
export const NEWS_WATCH_DETECT_LOCK_KEY = 1;
export const NEWS_WATCH_SOCIAL_LOCK_KEY = 2;

const daySchema = z
  .string()
  .refine(isOperatingDay, "日付を確認してください")
  .nullable();

const changeItemSchema = z.object({
  title: z.string(),
  url: z.string(),
  date: z.string().nullable(),
  text: z.string().optional(),
  source: z.enum(SOCIAL_PLATFORMS).optional(),
});

/** AIへ渡す1件。スキルの変化ファイルの元になる */
export const newsWatchChangeSchema = z.object({
  changeId: z.string(),
  /** 読んだ時点の版。判断を返すときに付け、その間に材料が足されていたら読み直す */
  revision: z.iso.datetime({ offset: true }),
  resortId: z.string(),
  resortName: z.string(),
  shortName: z.string().nullable(),
  place: z.string(),
  status: z.string(),
  firstLook: z.boolean(),
  before: z.string().nullable(),
  after: z.string().nullable(),
  newItems: z.array(changeItemSchema),
  sourceUrls: z.array(z.string()),
  detectedAt: z.iso.datetime({ offset: true }),
});
export type NewsWatchChange = z.infer<typeof newsWatchChangeSchema>;

const periodSchema = z.object({
  startDate: daySchema,
  endDate: daySchema,
  label: z.string().trim().max(40).nullable().default(null),
  sourceUrl: z.string().trim().max(2000).nullable().optional(),
  evidence: z.string().trim().max(2000).nullable().optional(),
});
export type NewsWatchPeriod = z.infer<typeof periodSchema>;

/**
 * AIが返す判断（スキルの判断ファイル）。検査はスキルの道具（brief.mjs check）が済ませている。
 * ここでは保存に使う項目の形だけを確かめ、ほかの項目（reason・pageCheck など）はそのまま記録する。
 */
export const newsWatchJudgmentSchema = z
  .looseObject({
    publish: z.boolean(),
    reason: z.string().max(2000).optional(),
    kind: z.enum(RESORT_NEWS_KINDS).optional(),
    tone: z.enum(NEWS_WATCH_TONES).optional(),
    title: z.string().trim().min(1).max(40).optional(),
    summary: z.string().trim().min(1).max(200).optional(),
    sourceUrl: z.string().trim().max(2000).nullable().optional(),
    eventDate: daySchema.optional(),
    evidence: z.string().max(8000).nullable().optional(),
    operatingPeriods: z.array(periodSchema).max(40).nullable().optional(),
  })
  .superRefine((value, context) => {
    if (!value.publish) return;
    for (const key of ["kind", "tone", "title", "summary"] as const)
      if (!value[key])
        context.addIssue({
          code: "custom",
          path: [key],
          message: "載せる判断には必要です",
        });
  });
export type NewsWatchJudgment = z.infer<typeof newsWatchJudgmentSchema>;

const basePeriodSchema = z.object({
  startDate: daySchema,
  endDate: daySchema,
  label: z.string().nullable().default(null),
});

export const newsWatchActionSchema = z.discriminatedUnion("action", [
  /** いますぐ比べ直す（定期実行と同じ処理） */
  z.object({ action: z.literal("detect") }),
  /** いますぐ公式SNSを取りに行く（1回ぶん） */
  z.object({ action: z.literal("fetch-social") }),
  /** 判断を返す */
  z.object({
    action: z.literal("judge"),
    changeId: z.string().min(1).max(100),
    revision: z.iso.datetime({ offset: true }),
    judgment: newsWatchJudgmentSchema,
    /** 判断を書いたときに見ていた、今季の営業する期間。いまと違えば期間は書かない */
    basePeriods: z.array(basePeriodSchema).max(40).nullable().default(null),
  }),
  /** 読まずに外す（同じ材料の重なりなど） */
  z.object({
    action: z.literal("drop"),
    changeId: z.string().min(1).max(100),
    reason: z.string().trim().min(1).max(500),
  }),
]);
export type NewsWatchAction = z.infer<typeof newsWatchActionSchema>;

/** 判断を返した結果。news は一言、periods は営業する期間をどうしたか */
export type NewsWatchJudgeResult =
  | {
      status: "saved";
      news: "published" | "expired" | "none";
      resortNewsId: string | null;
      periods:
        | "none"
        | "unchanged"
        | "saved"
        // 人が入れた期間があるので書かなかった
        | "kept_human"
        // 判断を書いたあとに期間が変わっていたので書かなかった
        | "stale";
    }
  // 読んだあとに材料が足された。読み直して判断し直す
  | { status: "stale" }
  | { status: "not_found" }
  | { status: "already_done" };

export type NewsWatchDetectResult = {
  /** 比べたスキー場の数 */
  checked: number;
  created: number;
  merged: number;
  firstLook: number;
  consumedPosts: number;
};

export type NewsWatchSocialResult = {
  configured: boolean;
  /** 設定（環境変数）のあるSNS */
  platforms: SocialPlatform[];
  fetched: number;
  newPosts: number;
  failed: number;
  /** 途中でやめた理由（回数の上限・認証の失敗） */
  stopped: string | null;
};

export class NewsWatchBusyError extends Error {
  constructor() {
    super("news watch is already running");
    this.name = "NewsWatchBusyError";
  }
}
