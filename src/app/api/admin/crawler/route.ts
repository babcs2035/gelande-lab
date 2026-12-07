// 専用クローラーに参照データを返し，巡回結果を保存する．
import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma, withPostgresAdvisoryLock } from "@/lib/prisma";
import { saveYukiMagiData } from "@/private/scripts/crawlYukiMagi";
import { SITES } from "@/private/scripts/tour-links/sites";
import {
  CRAWLER_API_MAX_BODY_BYTES,
  crawlerDateSchema,
  crawlerMutationSchema,
} from "@/server/crawler/contract";
import { legacyCrawlerMutationSchema } from "@/server/crawler/legacyContract";
import { saveLegacyCrawlerResult } from "@/server/crawler/legacyRepository";
import {
  internalApiError,
  internalApiJson,
  logInternalApiFailure,
  requireInternalApiRequest,
} from "@/server/internalApiHttp";
import {
  IncompleteLiftTicketSourceCheck,
  listLiftTicketSourcePages,
  saveLiftTicketSourceCheck,
} from "@/server/lift-tickets/sourceCheck";
import { RequestBodyError, readRequestJson } from "@/server/readRequestBody";
import {
  findResortLinksBySourceDirect,
  replaceResortLinksDirect,
} from "@/server/resort-links/repository";
import { findTourMatchingResortsDirect } from "@/server/ski-resorts/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CRAWLER_LOCK_NAMESPACE = 0x5255_4357;
const WRITE_KEYS_PREFIX = "crawler-write/";
const MAX_CLOCK_SKEW_MS = 60_000;
const tourSites = new Set(SITES.map(site => site.id));
const mutationSchema = z.union([
  crawlerMutationSchema,
  legacyCrawlerMutationSchema,
]);

/** 外部巡回の対象や名寄せに必要な項目を返す． */
export async function GET(request: Request): Promise<Response> {
  const denied = requireInternalApiRequest(request, true);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  try {
    switch (params.get("dataset")) {
      case "readiness":
        await prisma.crawlLog.findFirst({ select: { id: true } });
        return internalApiJson({ ready: true });
      case "lift-ticket-source-pages": {
        const now = crawlerDateSchema.parse(params.get("startedAt"));
        return internalApiJson({
          pages: await listLiftTicketSourcePages(new Date(now)),
        });
      }
      case "tour-resorts":
        return internalApiJson({
          resorts: await findTourMatchingResortsDirect(),
        });
      case "resorts":
        return internalApiJson({
          resorts: await prisma.skiResort.findMany({
            select: { id: true, nameJa: true, nameEn: true, sources: true },
          }),
        });
      default:
        return internalApiError(
          400,
          "INVALID_QUERY",
          "Unknown crawler dataset",
        );
    }
  } catch (error) {
    if (error instanceof z.ZodError)
      return internalApiError(
        400,
        "INVALID_QUERY",
        "Invalid crawler dataset parameters",
      );
    logInternalApiFailure("Failed to read crawler dataset", error);
    return internalApiError(
      500,
      "INTERNAL_ERROR",
      "Unable to read crawler dataset",
    );
  }
}

/** クロールの実行枠と既存の適用履歴を照合し，検証済みの結果を保存する． */
export async function POST(request: Request): Promise<Response> {
  const denied = requireInternalApiRequest(request, true);
  if (denied) return denied;
  try {
    const input = mutationSchema.parse(
      await readRequestJson(request, CRAWLER_API_MAX_BODY_BYTES),
    );
    const slot = new Date(input.slot);
    const startedAt = new Date(input.startedAt);
    if (
      slot > startedAt ||
      startedAt.getTime() > Date.now() + MAX_CLOCK_SKEW_MS
    )
      return internalApiError(
        422,
        "INVALID_CRAWLER_RUN",
        "Invalid crawler run dates",
      );
    if (input.operation === "tour-links" && !tourSites.has(input.source))
      return internalApiError(
        422,
        "INVALID_CRAWLER_SOURCE",
        "Unknown tour source",
      );
    const crawlerName =
      input.operation === "report"
        ? input.job
        : `${WRITE_KEYS_PREFIX}${input.operation}${input.operation === "tour-links" ? `/${input.source}` : input.operation === "legacy-result" ? `/${input.job}` : ""}`;
    const lockKey = createHash("sha256")
      .update(crawlerName)
      .digest()
      .readInt32BE(0);
    const lock = await withPostgresAdvisoryLock(
      CRAWLER_LOCK_NAMESPACE,
      lockKey,
      async () => {
        const lastRunAt = input.operation === "report" ? startedAt : slot;
        const previous = await prisma.crawlLog.findUnique({
          where: { crawlerName },
        });
        if (
          previous &&
          (input.operation === "legacy-result"
            ? previous.lastRunAt > lastRunAt
            : previous.lastRunAt >= lastRunAt)
        )
          return internalApiJson({ skipped: true, message: previous.message });

        let message: string | undefined;
        let result: unknown;
        switch (input.operation) {
          case "legacy-result":
            await saveLegacyCrawlerResult(input);
            message = `Saved ${input.results.length} ${input.job} results`;
            break;
          case "lift-ticket-source-check":
            message = await saveLiftTicketSourceCheck(
              slot,
              startedAt,
              input.observations,
            );
            return internalApiJson({ skipped: false, message });
          case "yukimaji":
            result = await saveYukiMagiData(input.shops);
            message = `Saved ${input.shops.length} YukiMagi entries`;
            break;
          case "tour-links": {
            const count = (await findResortLinksBySourceDirect(input.source))
              .length;
            if (
              (!input.links.length && count > 0) ||
              input.links.length < count / 2
            )
              return internalApiError(
                409,
                "CRAWLER_SNAPSHOT_SHRANK",
                "Tour snapshot shrank too much",
              );
            if (input.links.length)
              result = await replaceResortLinksDirect({
                scope: { kind: "source", source: input.source },
                editor: { kind: "crawler", id: "tour-links" },
                links: input.links,
              });
            message = `Saved ${input.links.length} ${input.source} links`;
            break;
          }
          case "report":
            message = input.message;
            break;
        }
        const data = {
          lastRunAt,
          status: input.operation === "report" ? input.status : "success",
          message: message ?? null,
        };
        await prisma.crawlLog.upsert({
          where: { crawlerName },
          create: { crawlerName, ...data },
          update: data,
        });
        return internalApiJson({ skipped: false, message, result });
      },
    );
    return lock.acquired
      ? lock.value
      : internalApiError(
          409,
          "CRAWLER_WRITE_BUSY",
          "Another crawler write is in progress",
        );
  } catch (error) {
    if (error instanceof RequestBodyError)
      return internalApiError(error.status, error.code, error.message);
    if (error instanceof IncompleteLiftTicketSourceCheck)
      return internalApiError(
        422,
        "INCOMPLETE_LIFT_TICKET_CHECK",
        error.message,
      );
    if (error instanceof z.ZodError)
      return internalApiError(
        422,
        "INVALID_CRAWLER_RESULT",
        "Invalid crawler result",
      );
    logInternalApiFailure("Failed to save crawler result", error);
    return internalApiError(
      500,
      "INTERNAL_ERROR",
      "Unable to save crawler result",
    );
  }
}
