"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/requireAdmin";
import { saveLiveCamerasByAdmin } from "@/server/live-cameras/client";
import {
  type LiveCameraRecord,
  liveCameraAdminSaveSchema,
} from "@/server/live-cameras/contract";

export type LiveCameraSaveResult =
  | { status: "saved"; cameras: LiveCameraRecord[] }
  | { status: "error"; message: string };

/** 管理画面から、1スキー場分のライブカメラを保存する（追加・変更・削除・並び替え・位置） */
export async function saveResortLiveCameras(
  input: unknown,
): Promise<LiveCameraSaveResult> {
  const actor = await requireAdmin();
  const parsed = liveCameraAdminSaveSchema.safeParse({
    ...(typeof input === "object" && input !== null ? input : {}),
    editorId: actor.id,
  });
  if (!parsed.success)
    return {
      status: "error",
      message: parsed.error.issues
        .slice(0, 3)
        .map(issue => {
          const index = issue.path[0] === "cameras" ? issue.path[1] : null;
          return `${typeof index === "number" ? `${index + 1}番: ` : ""}${issue.message}`;
        })
        .join(" / "),
    };
  try {
    const result = await saveLiveCamerasByAdmin(parsed.data);
    if (result.status === "saved") {
      revalidatePath("/", "layout");
      return result;
    }
    return {
      status: "error",
      message:
        result.status === "conflict"
          ? "別の操作で更新されました。再読み込みして内容を確認してください。"
          : "このスキー場が見つかりません。",
    };
  } catch (error) {
    console.error("Failed to save live cameras", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return {
      status: "error",
      message: "保存できませんでした。入力内容は残っています。",
    };
  }
}
