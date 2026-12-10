import { z } from "zod";
import {
  isOperatingDay,
  isValidOperatingPeriod,
} from "@/features/operating-status/model";
import { skiResortIdSchema } from "@/server/ski-resorts/adminContract";

/**
 * スキー場が営業する期間の指定（resort_operating_periods）。
 * 保存は1スキー場ぶんをまとめて入れ替える。書き手は管理画面（人）と調査のスキル（AI）。
 */
export const OPERATING_PERIOD_EDITOR_KINDS = ["admin", "skill"] as const;
export type OperatingPeriodEditorKind =
  (typeof OPERATING_PERIOD_EDITOR_KINDS)[number];

export const OPERATING_PERIODS_MAX_BODY_BYTES = 64 * 1024;
/** 1スキー場に入れられる期間の数 */
export const OPERATING_PERIODS_MAX_PER_RESORT = 40;
export const OPERATING_PERIOD_LABEL_MAX = 40;

const emptyToNull = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? null : value;

const daySchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .refine(isOperatingDay, "日付を確認してください")
    .nullable()
    .default(null),
);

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

export const operatingPeriodInputSchema = z
  .object({
    startDate: daySchema,
    endDate: daySchema,
    label: z.preprocess(
      emptyToNull,
      z
        .string()
        .trim()
        .max(
          OPERATING_PERIOD_LABEL_MAX,
          `呼び名は${OPERATING_PERIOD_LABEL_MAX}字までです`,
        )
        .nullable()
        .default(null),
    ),
    sourceUrl: z.preprocess(
      emptyToNull,
      httpUrlSchema.nullable().default(null),
    ),
    evidence: z.preprocess(
      emptyToNull,
      z.string().trim().max(2000).nullable().default(null),
    ),
  })
  .refine(isValidOperatingPeriod, {
    message: "始まりの日と終わりの日を確認してください",
    path: ["endDate"],
  });
export type OperatingPeriodInput = z.infer<typeof operatingPeriodInputSchema>;

export const operatingPeriodsWriteSchema = z.object({
  resortId: skiResortIdSchema,
  /** このスキー場の指定の全部。空にすると指定を外し、クローラーの判定に戻す */
  periods: z
    .array(operatingPeriodInputSchema)
    .max(OPERATING_PERIODS_MAX_PER_RESORT),
  editorKind: z.enum(OPERATING_PERIOD_EDITOR_KINDS),
  editorId: z.string().max(100).nullable().default(null),
  /** AIの書き込みで、人が入れた指定があっても入れ替える */
  overwriteHuman: z.boolean().default(false),
});
export type OperatingPeriodsWrite = z.infer<typeof operatingPeriodsWriteSchema>;

export const operatingPeriodRecordSchema = z.object({
  id: z.string(),
  resortId: z.string(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  label: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  evidence: z.string().nullable(),
  editorKind: z.string(),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type OperatingPeriodRecord = z.infer<typeof operatingPeriodRecordSchema>;

export const operatingPeriodListResponseSchema = z.object({
  periods: z.array(operatingPeriodRecordSchema),
});

export const operatingPeriodsWriteResultSchema = z.discriminatedUnion(
  "status",
  [
    z.object({
      status: z.literal("saved"),
      periods: z.array(operatingPeriodRecordSchema),
    }),
    // 人が入れた指定があるので、AIの書き込みでは入れ替えなかった
    z.object({
      status: z.literal("kept_human"),
      periods: z.array(operatingPeriodRecordSchema),
    }),
  ],
);
export type OperatingPeriodsWriteResult = z.infer<
  typeof operatingPeriodsWriteResultSchema
>;

export class UnknownOperatingPeriodResortError extends Error {
  constructor(readonly resortId: string) {
    super(`Unknown resort: ${resortId}`);
    this.name = "UnknownOperatingPeriodResortError";
  }
}
