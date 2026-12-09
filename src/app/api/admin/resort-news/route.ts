import { z } from "zod";
import {
  internalApiError,
  internalApiJson,
  logInternalApiFailure,
  requireInternalApiRequest,
} from "@/server/internalApiHttp";
import { RequestBodyError, readRequestJson } from "@/server/readRequestBody";
import {
  RESORT_NEWS_MAX_BODY_BYTES,
  resortNewsCreateSchema,
  resortNewsStatusChangeSchema,
  UnknownResortNewsResortError,
} from "@/server/resort-news/contract";
import {
  createResortNewsDirect,
  findActiveResortNewsDirect,
  findAdminResortNewsDirect,
  setResortNewsStatusDirect,
} from "@/server/resort-news/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const issuesOf = (error: z.ZodError) =>
  error.issues
    .map(issue => `${issue.path.join(".")}: ${issue.message}`)
    .slice(0, 12)
    .join("\n");

/**
 * - クエリなし: 管理画面の一覧（掲載中・確認待ち・過去分）
 * - view=active: 掲載中だけ（公開画面用）
 */
export async function GET(request: Request) {
  const denied = requireInternalApiRequest(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const keys = [...params.keys()].sort().join(",");
  try {
    if (keys === "")
      return internalApiJson({ news: await findAdminResortNewsDirect() });
    if (keys === "view" && params.get("view") === "active")
      return internalApiJson({ news: await findActiveResortNewsDirect() });
    return internalApiError(400, "INVALID_QUERY", "Unknown query parameter");
  } catch (error) {
    logInternalApiFailure("Failed to read resort news", error);
    return internalApiError(500, "INTERNAL_ERROR", "Unable to read data");
  }
}

const writeFailure = (error: unknown): Response => {
  if (error instanceof z.ZodError)
    return internalApiError(422, "INVALID_RESORT_NEWS", issuesOf(error));
  if (error instanceof RequestBodyError)
    return internalApiError(error.status, error.code, error.message);
  if (error instanceof UnknownResortNewsResortError)
    return internalApiError(
      422,
      "UNKNOWN_RESORT",
      `スキー場IDが存在しません: ${error.resortId}`,
    );
  logInternalApiFailure("Resort news write failed", error);
  return internalApiError(
    500,
    "INTERNAL_ERROR",
    "ニュースを保存できませんでした。",
  );
};

/** 1件を追加する（管理画面の投稿、自動取得） */
export async function POST(request: Request) {
  const denied = requireInternalApiRequest(request);
  if (denied) return denied;
  try {
    const write = resortNewsCreateSchema.parse(
      await readRequestJson(request, RESORT_NEWS_MAX_BODY_BYTES),
    );
    return internalApiJson(await createResortNewsDirect(write));
  } catch (error) {
    return writeFailure(error);
  }
}

/** 確認待ちを掲載する、または取り下げる */
export async function PATCH(request: Request) {
  const denied = requireInternalApiRequest(request);
  if (denied) return denied;
  try {
    const change = resortNewsStatusChangeSchema.parse(
      await readRequestJson(request, RESORT_NEWS_MAX_BODY_BYTES),
    );
    return internalApiJson(await setResortNewsStatusDirect(change));
  } catch (error) {
    return writeFailure(error);
  }
}
