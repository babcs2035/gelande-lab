"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/requireAdmin";
import {
  createResortNews,
  setResortNewsStatus,
} from "@/server/resort-news/client";
import {
  type ResortNewsRecord,
  type ResortNewsWriteResult,
  resortNewsCreateSchema,
  resortNewsStatusChangeSchema,
} from "@/server/resort-news/contract";

export type ResortNewsActionResult =
  | { status: "saved"; news: ResortNewsRecord }
  | { status: "error"; message: string };

const objectOf = (input: unknown) =>
  typeof input === "object" && input !== null ? input : {};

const finish = (
  result: ResortNewsWriteResult,
  expiredMessage: string,
): ResortNewsActionResult => {
  if (result.status === "saved") {
    // 一覧・詳細・比較に出すので、公開画面を読み直させる
    revalidatePath("/", "layout");
    return result;
  }
  return {
    status: "error",
    message:
      result.status === "expired"
        ? expiredMessage
        : "このニュースが見つかりません。再読み込みしてください。",
  };
};

const failed = (error: unknown): ResortNewsActionResult => {
  console.error("Failed to save resort news", {
    name: error instanceof Error ? error.name : "UnknownError",
  });
  return {
    status: "error",
    message: "保存できませんでした。入力内容は残っています。",
  };
};

/** 管理画面から1件を投稿する。承認は通さず、そのまま掲載する */
export async function postResortNews(
  input: unknown,
): Promise<ResortNewsActionResult> {
  const actor = await requireAdmin();
  const parsed = resortNewsCreateSchema.safeParse({
    ...objectOf(input),
    status: "published",
    origin: "manual",
    detector: null,
    confidence: null,
    evidence: null,
    editorId: actor.id,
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
    return finish(
      await createResortNews(parsed.data),
      "日付が過ぎています。日付を確認してください。",
    );
  } catch (error) {
    return failed(error);
  }
}

/** 掲載中・確認待ちを取り下げる、または確認待ちを掲載する */
export async function changeResortNewsStatus(
  input: unknown,
): Promise<ResortNewsActionResult> {
  const actor = await requireAdmin();
  const parsed = resortNewsStatusChangeSchema.safeParse({
    ...objectOf(input),
    editorId: actor.id,
  });
  if (!parsed.success)
    return { status: "error", message: "操作を受け付けられませんでした。" };
  try {
    return finish(
      await setResortNewsStatus(parsed.data),
      "日付が過ぎているため掲載できません。",
    );
  } catch (error) {
    return failed(error);
  }
}
