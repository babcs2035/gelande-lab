import { z } from "zod";
import {
  internalApiError,
  internalApiJson,
  logInternalApiFailure,
  requireInternalApiRequest,
} from "@/server/internalApiHttp";
import {
  NEWS_WATCH_MAX_BODY_BYTES,
  NEWS_WATCH_PENDING_LIMIT_DEFAULT,
  newsWatchActionSchema,
} from "@/server/news-watch/contract";
import {
  applyNewsJudgmentDirect,
  detectNewsChangesDirect,
  dropNewsChangeDirect,
  findPendingNewsChangesDirect,
  readNewsWatchStatusDirect,
} from "@/server/news-watch/repository";
import {
  configuredSocialPlatforms,
  fetchSocialPostsDirect,
  isInstagramConfigured,
} from "@/server/news-watch/social";
import { RequestBodyError, readRequestJson } from "@/server/readRequestBody";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 一言ニュースの材料の変化（変化の箱）。
 * - view=pending[&limit=n]: AIの判断を待っている変化
 * - view=status: 箱の件数と、公式SNSの取得の様子
 */
export async function GET(request: Request) {
  const denied = requireInternalApiRequest(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const view = params.get("view");
  try {
    if (view === "pending") {
      const limit = Number(params.get("limit") ?? "");
      return internalApiJson({
        changes: await findPendingNewsChangesDirect(
          Number.isInteger(limit) && limit > 0
            ? limit
            : NEWS_WATCH_PENDING_LIMIT_DEFAULT,
        ),
      });
    }
    if (view === "status")
      return internalApiJson({
        ...(await readNewsWatchStatusDirect()),
        instagramConfigured: isInstagramConfigured(),
        socialPlatforms: configuredSocialPlatforms(),
      });
    return internalApiError(400, "INVALID_QUERY", "Unknown query parameter");
  } catch (error) {
    logInternalApiFailure("Failed to read news watch", error);
    return internalApiError(500, "INTERNAL_ERROR", "Unable to read data");
  }
}

/** 比べ直す・公式SNSを取りに行く・判断を返す・読まずに外す */
export async function POST(request: Request) {
  const denied = requireInternalApiRequest(request);
  if (denied) return denied;
  try {
    const action = newsWatchActionSchema.parse(
      await readRequestJson(request, NEWS_WATCH_MAX_BODY_BYTES),
    );
    if (action.action === "detect")
      return internalApiJson(await detectNewsChangesDirect());
    if (action.action === "fetch-social")
      return internalApiJson(await fetchSocialPostsDirect());
    if (action.action === "drop")
      return internalApiJson({
        status: await dropNewsChangeDirect(action.changeId, action.reason),
      });
    return internalApiJson(await applyNewsJudgmentDirect(action));
  } catch (error) {
    if (error instanceof z.ZodError)
      return internalApiError(
        422,
        "INVALID_NEWS_WATCH",
        error.issues
          .map(issue => `${issue.path.join(".")}: ${issue.message}`)
          .slice(0, 12)
          .join("\n"),
      );
    if (error instanceof RequestBodyError)
      return internalApiError(error.status, error.code, error.message);
    logInternalApiFailure("News watch write failed", error);
    return internalApiError(500, "INTERNAL_ERROR", "保存できませんでした。");
  }
}
