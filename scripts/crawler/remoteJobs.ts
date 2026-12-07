// 内部 API を利用するクローラージョブの実行入口．
import { spawn } from "node:child_process";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { normalizeInternalDataApiBaseUrl } from "@/lib/internalDataApiBaseUrl";
import { observeLiftTicketPages } from "@/lib/liftTicketPageObservations";
import { redactSensitiveText } from "@/private/scripts/crawl_latest/shared/diagnostics";
import { HttpCrawlerRunFinalizer } from "@/private/scripts/crawl_latest/shared/http-run-finalizer";
import { fetchBoundedResponse } from "@/server/boundedResponse";
import {
  CRAWLER_API_PATH,
  type CrawlerMutation,
} from "@/server/crawler/contract";

const RESPONSE_LIMIT = 4 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 150_000;
const RETRY_DELAYS_MS = [0, 500, 2_000, 8_000, 20_000];
const SKIP_REPORT_STATUS = 2;
const MAX_MESSAGE_LENGTH = 500;
type Run = Pick<CrawlerMutation, "slot" | "startedAt">;
type ReportJob = Extract<CrawlerMutation, { operation: "report" }>["job"];

const reportNames: Readonly<Partial<Record<string, ReportJob>>> = {
  "lift-ticket-source-check": "liftTicketSourceCheck",
  yukimaji: "yukiMagi",
  "tour-links": "tourLinks",
  "ski-areas": "skiAreas",
  gelendes: "gelendes",
  weathers: "weathers",
  forecasts: "forecasts",
  "snow-depths": "snowDepths",
  "snow-falls": "snowFalls",
  "latest-reports": "latestReports",
  amedas: "amedas",
};

const responseSchema = z.object({
  skipped: z.boolean(),
  message: z.string().nullish(),
  result: z.unknown().optional(),
});
const errorSchema = z.object({
  code: z.string(),
  detail: z.string().optional(),
});
const resortSchema = z.object({
  id: z.string(),
  nameJa: z.string(),
  nameEn: z.string().nullable(),
  sources: z.array(z.string()),
});
const tourResortSchema = z.object({
  id: z.string(),
  nameJa: z.string(),
  shortName: z.string().nullable(),
  prefecture: z.string().nullable(),
  formerNames: z.array(z.object({ name: z.string() })),
});
const mappingSchema = z.object({
  matched: z.number(),
  updated: z.number(),
  unchanged: z.number(),
  unmatched: z.number(),
});

/** 渡された秘密をログに含めず，一時的な API の競合と障害を再試行する． */
async function requestData(
  baseUrl: string,
  token: string,
  query: URLSearchParams | null,
  body?: object,
): Promise<unknown> {
  let failure: unknown;
  for (const delay of RETRY_DELAYS_MS) {
    if (delay) await sleep(delay);
    let response: Response;
    try {
      response = await fetchBoundedResponse(
        `${baseUrl}${CRAWLER_API_PATH}${query ? `?${query}` : ""}`,
        {
          method: body ? "POST" : "GET",
          ...(body ? { body: JSON.stringify(body) } : {}),
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          redirect: "error",
        },
        { maxBytes: RESPONSE_LIMIT, timeoutMs: REQUEST_TIMEOUT_MS },
      );
    } catch (error) {
      failure = error;
      continue;
    }
    if (response.ok) return response.json();
    const problem = errorSchema.safeParse(
      await response.json().catch(() => null),
    );
    const code = problem.success ? problem.data.code : "UNKNOWN_ERROR";
    const detail =
      problem.success && problem.data.detail
        ? `: ${redactSensitiveText(problem.data.detail)}`
        : "";
    failure = new Error(
      `Crawler API HTTP ${response.status} (${code})${detail}`,
    );
    if (response.status < 500 && code !== "CRAWLER_WRITE_BUSY") throw failure;
  }
  throw new Error("Crawler API request failed after retrying", {
    cause: failure,
  });
}

/** 専用ホストの接続先と権限を，書き込みをせずに確認する． */
export async function checkCrawlerApi(): Promise<void> {
  const baseUrl = normalizeInternalDataApiBaseUrl(
    process.env.API_BASE_URL ?? "",
  );
  const token = process.env.CRAWLER_API_TOKEN?.trim();
  if (!token) throw new Error("CRAWLER_API_TOKEN is required");
  const result = await requestData(
    baseUrl,
    token,
    new URLSearchParams({ dataset: "readiness" }),
  );
  z.object({ ready: z.literal(true) }).parse(result);
  console.log("Crawler API is ready");
}

/** 手動用の既存 CLI を再利用し，差分ありを表す終了コードを扱う． */
async function runScript(
  script: string,
  args: string[],
  acceptsDiff = false,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", script, ...args],
      { stdio: "inherit" },
    );
    child.once("error", reject);
    child.once("close", code => {
      if (code === 0 || (acceptsDiff && code === SKIP_REPORT_STATUS)) resolve();
      else
        reject(new Error(`Crawler CLI ${script} exited with status ${code}`));
    });
  });
}

/** 外部サイトを巡回し，検証・保存はアプリの内部 API に委ねる． */
export async function runRemoteCrawlerJob(
  job: string,
  args: string[],
  run: Run,
): Promise<void> {
  if (job === "pass-programs") {
    await runScript("src/private/scripts/crawlPassPrograms.ts", args, true);
    return;
  }
  if (job === "weekly") {
    const directory = path.join(
      process.env.CRAWLER_ARTIFACT_ROOT || "src/private/data/resorts-temporary",
      "weekly",
      run.slot.replaceAll(":", "-"),
    );
    await runScript(
      ".shared/skills/maintain-ski-data-weekly/scripts/weekly.mjs",
      ["run", "--run", directory, ...args],
    );
    return;
  }
  const reportJob = reportNames[job];
  if (!reportJob) throw new Error("Unknown crawler job");
  const baseUrl = normalizeInternalDataApiBaseUrl(
    process.env.API_BASE_URL ?? "",
  );
  const token = process.env.CRAWLER_API_TOKEN?.trim();
  if (!token) throw new Error("CRAWLER_API_TOKEN is required");
  const read = (
    dataset: string,
    parameters: Record<string, string> = {},
  ): Promise<unknown> =>
    requestData(
      baseUrl,
      token,
      new URLSearchParams({ dataset, ...parameters }),
    );
  const write = async (input: CrawlerMutation) =>
    responseSchema.parse(await requestData(baseUrl, token, null, input));
  let message: string | undefined;
  try {
    if (args.length && job !== "tour-links")
      throw new Error("Unexpected crawler job arguments");
    if (job === "lift-ticket-source-check") {
      const { pages } = z
        .object({
          pages: z.array(
            z.object({ url: z.string(), expectedAmounts: z.array(z.number()) }),
          ),
        })
        .parse(
          await read("lift-ticket-source-pages", { startedAt: run.startedAt }),
        );
      const observations = await observeLiftTicketPages(pages);
      const result = await write({ operation: job, ...run, observations });
      message = result.message ?? undefined;
    } else if (job === "yukimaji") {
      const { runCrawlYukiMagi } = await import(
        "@/private/scripts/crawlYukiMagi"
      );
      const finalizer = new HttpCrawlerRunFinalizer({ baseUrl, token });
      const result = await runCrawlYukiMagi({
        save: async shops => {
          const response = await write({ operation: job, ...run, shops });
          // 同じ枠を再送した場合は保存済みであり，名寄せ件数を再計算しない．
          if (response.skipped)
            return { matched: 0, updated: 0, unchanged: 0, unmatched: 0 };
          return mappingSchema.parse(response.result);
        },
        finalize: submission => finalizer.finalize(submission),
      });
      message = `Saved ${result.saved} YukiMagi entries`;
    } else if (job === "tour-links") {
      const { runCrawlTourLinks } = await import(
        "@/private/scripts/crawlTourLinks"
      );
      const { resorts } = z
        .object({ resorts: z.array(tourResortSchema) })
        .parse(await read("tour-resorts"));
      await runCrawlTourLinks(
        resorts,
        async (source, links) => {
          const response = await write({
            operation: job,
            ...run,
            source,
            links,
          });
          if (response.message) console.log(response.message);
        },
        args,
      );
    } else {
      const { isLegacyJob, runLegacyCrawlerJob } = await import("./legacyJobs");
      if (!isLegacyJob(job)) throw new Error("Unknown legacy crawler job");
      await runLegacyCrawlerJob(
        job,
        run,
        async () =>
          z
            .object({ resorts: z.array(resortSchema) })
            .parse(await read("resorts")).resorts,
        async input => {
          await requestData(baseUrl, token, null, input);
        },
      );
    }
  } catch (error) {
    const failure = redactSensitiveText(
      error instanceof Error ? error.message : "Unknown crawler error",
    );
    try {
      await write({
        operation: "report",
        ...run,
        job: reportJob,
        status: "failed",
        message: failure.slice(0, MAX_MESSAGE_LENGTH),
      });
    } catch (reportError) {
      console.error("Crawler could not submit its failure report", {
        name: reportError instanceof Error ? reportError.name : "UnknownError",
      });
    }
    throw error;
  }
  await write({
    operation: "report",
    ...run,
    job: reportJob,
    status: "success",
    ...(message ? { message: message.slice(0, MAX_MESSAGE_LENGTH) } : {}),
  });
  if (message) console.log(message);
}
