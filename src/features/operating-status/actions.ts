"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/requireAdmin";
import { replaceOperatingPeriods } from "@/server/operating-periods/client";
import {
  type OperatingPeriodRecord,
  operatingPeriodsWriteSchema,
} from "@/server/operating-periods/contract";

export type OperatingPeriodsActionResult =
  | { status: "saved"; periods: OperatingPeriodRecord[] }
  | { status: "error"; message: string };

/** 管理画面から、1スキー場ぶんの営業する期間をまとめて保存する */
export async function saveOperatingPeriods(
  input: unknown,
): Promise<OperatingPeriodsActionResult> {
  const actor = await requireAdmin();
  const parsed = operatingPeriodsWriteSchema.safeParse({
    ...(typeof input === "object" && input !== null ? input : {}),
    editorKind: "admin",
    editorId: actor.id,
    overwriteHuman: true,
  });
  if (!parsed.success)
    return {
      status: "error",
      message: parsed.error.issues
        .slice(0, 3)
        .map(issue => issue.message)
        .join(" / "),
    };
  try {
    const result = await replaceOperatingPeriods(parsed.data);
    // 一覧の営業状況・本数・絞り込みに効くので、公開画面を読み直させる
    revalidatePath("/", "layout");
    return { status: "saved", periods: result.periods };
  } catch (error) {
    console.error("Failed to save operating periods", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return {
      status: "error",
      message: "保存できませんでした。入力内容は残っています。",
    };
  }
}
