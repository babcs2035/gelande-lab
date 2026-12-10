import { z } from "zod";
import {
  internalApiError,
  internalApiJson,
  logInternalApiFailure,
  requireInternalApiRequest,
} from "@/server/internalApiHttp";
import {
  LIVE_CAMERA_MAX_BODY_BYTES,
  LIVE_CAMERA_MAX_RESORT_IDS,
  liveCameraAdminSaveSchema,
  liveCameraHealthWriteSchema,
  liveCameraReplaceSchema,
  UnknownLiveCameraResortError,
} from "@/server/live-cameras/contract";
import {
  applyLiveCameraHealthDirect,
  findAllLiveCamerasDirect,
  findLiveCamerasDirect,
  replaceLiveCamerasDirect,
  saveLiveCamerasByAdminDirect,
} from "@/server/live-cameras/repository";
import { RequestBodyError, readRequestJson } from "@/server/readRequestBody";
import { skiResortIdSchema } from "@/server/ski-resorts/adminContract";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const resortIdListSchema = z
  .string()
  .transform(value => value.split(","))
  .pipe(z.array(skiResortIdSchema).min(1).max(LIVE_CAMERA_MAX_RESORT_IDS));

const issuesOf = (error: z.ZodError) =>
  error.issues
    .map(issue => `${issue.path.join(".")}: ${issue.message}`)
    .slice(0, 12)
    .join("\n");

/**
 * - クエリなし: 全スキー場のカメラ（管理画面の一覧）
 * - resortIds（カンマ区切り）: 指定スキー場のカメラ
 */
export async function GET(request: Request) {
  const denied = requireInternalApiRequest(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const keys = [...params.keys()].sort().join(",");
  try {
    if (keys === "")
      return internalApiJson({ cameras: await findAllLiveCamerasDirect() });
    if (keys === "resortIds") {
      const resortIds = resortIdListSchema.safeParse(params.get("resortIds"));
      if (!resortIds.success)
        return internalApiError(400, "INVALID_QUERY", "Invalid resortIds");
      return internalApiJson({
        cameras: await findLiveCamerasDirect(resortIds.data),
      });
    }
    return internalApiError(400, "INVALID_QUERY", "Unknown query parameter");
  } catch (error) {
    logInternalApiFailure("Failed to read live cameras", error);
    return internalApiError(500, "INTERNAL_ERROR", "Unable to read data");
  }
}

const writeFailure = (error: unknown): Response => {
  if (error instanceof z.ZodError)
    return internalApiError(422, "INVALID_LIVE_CAMERAS", issuesOf(error));
  if (error instanceof RequestBodyError)
    return internalApiError(error.status, error.code, error.message);
  if (error instanceof UnknownLiveCameraResortError)
    return internalApiError(
      422,
      "UNKNOWN_RESORT",
      `スキー場IDが存在しません: ${error.resortId}`,
    );
  logInternalApiFailure("Live camera write failed", error);
  return internalApiError(
    500,
    "INTERNAL_ERROR",
    "ライブカメラを保存できませんでした。",
  );
};

/** 調査スキルの結果で、1スキー場分のカメラを入れ替える */
export async function PUT(request: Request) {
  const denied = requireInternalApiRequest(request);
  if (denied) return denied;
  try {
    const write = liveCameraReplaceSchema.parse(
      await readRequestJson(request, LIVE_CAMERA_MAX_BODY_BYTES),
    );
    return internalApiJson({ result: await replaceLiveCamerasDirect(write) });
  } catch (error) {
    return writeFailure(error);
  }
}

/** 管理画面からの、1スキー場分の保存 */
export async function PATCH(request: Request) {
  const denied = requireInternalApiRequest(request);
  if (denied) return denied;
  try {
    const write = liveCameraAdminSaveSchema.parse(
      await readRequestJson(request, LIVE_CAMERA_MAX_BODY_BYTES),
    );
    return internalApiJson(await saveLiveCamerasByAdminDirect(write));
  } catch (error) {
    return writeFailure(error);
  }
}

/** 点検スキル（check-ski-live-camera-health）の結果を書く。見られないカメラを画面から外し、見られれば戻す */
export async function POST(request: Request) {
  const denied = requireInternalApiRequest(request);
  if (denied) return denied;
  try {
    const write = liveCameraHealthWriteSchema.parse(
      await readRequestJson(request, LIVE_CAMERA_MAX_BODY_BYTES),
    );
    return internalApiJson({
      result: await applyLiveCameraHealthDirect(write),
    });
  } catch (error) {
    return writeFailure(error);
  }
}
