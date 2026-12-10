import { z } from "zod";
import {
  internalApiError,
  internalApiJson,
  logInternalApiFailure,
  requireInternalApiRequest,
} from "@/server/internalApiHttp";
import {
  OPERATING_PERIODS_MAX_BODY_BYTES,
  operatingPeriodsWriteSchema,
  UnknownOperatingPeriodResortError,
} from "@/server/operating-periods/contract";
import {
  findOperatingPeriodsDirect,
  replaceOperatingPeriodsDirect,
} from "@/server/operating-periods/repository";
import { RequestBodyError, readRequestJson } from "@/server/readRequestBody";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const issuesOf = (error: z.ZodError) =>
  error.issues
    .map(issue => `${issue.path.join(".")}: ${issue.message}`)
    .slice(0, 12)
    .join("\n");

/** 営業する期間の指定の全部（管理画面と、調査のスキルの差分確認が読む） */
export async function GET(request: Request) {
  const denied = requireInternalApiRequest(request);
  if (denied) return denied;
  if ([...new URL(request.url).searchParams.keys()].length > 0)
    return internalApiError(400, "INVALID_QUERY", "Unknown query parameter");
  try {
    return internalApiJson({ periods: await findOperatingPeriodsDirect() });
  } catch (error) {
    logInternalApiFailure("Failed to read operating periods", error);
    return internalApiError(500, "INTERNAL_ERROR", "Unable to read data");
  }
}

/** 1スキー場ぶんの指定をまとめて入れ替える（管理画面の保存、調査のスキル） */
export async function PUT(request: Request) {
  const denied = requireInternalApiRequest(request);
  if (denied) return denied;
  try {
    const write = operatingPeriodsWriteSchema.parse(
      await readRequestJson(request, OPERATING_PERIODS_MAX_BODY_BYTES),
    );
    return internalApiJson(await replaceOperatingPeriodsDirect(write));
  } catch (error) {
    if (error instanceof z.ZodError)
      return internalApiError(
        422,
        "INVALID_OPERATING_PERIODS",
        issuesOf(error),
      );
    if (error instanceof RequestBodyError)
      return internalApiError(error.status, error.code, error.message);
    if (error instanceof UnknownOperatingPeriodResortError)
      return internalApiError(
        422,
        "UNKNOWN_RESORT",
        `スキー場IDが存在しません: ${error.resortId}`,
      );
    logInternalApiFailure("Operating periods write failed", error);
    return internalApiError(
      500,
      "INTERNAL_ERROR",
      "営業期間を保存できませんでした。",
    );
  }
}
