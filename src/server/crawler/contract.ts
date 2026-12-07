// 専用クローラーの内部 API で受け渡すデータを定義する．
import { z } from "zod";
import {
  resortLinkInputSchema,
  resortLinkSourceSchema,
} from "@/server/resort-links/contract";

export const CRAWLER_API_PATH = "/api/admin/crawler";
export const CRAWLER_API_MAX_BODY_BYTES = 4 * 1024 * 1024;
export const crawlerDateSchema = z.iso.datetime({ offset: true });
export const crawlerReportJobs = [
  "liftTicketSourceCheck",
  "yukiMagi",
  "tourLinks",
  "skiAreas",
  "gelendes",
  "weathers",
  "forecasts",
  "snowDepths",
  "snowFalls",
  "latestReports",
  "amedas",
] as const;

const httpUrl = z.url({ protocol: /^https?$/u }).max(2_000);
const run = { startedAt: crawlerDateSchema, slot: crawlerDateSchema };
const observation = z.strictObject({
  url: httpUrl,
  amounts: z.array(z.number().int().nonnegative()).max(10_000).nullable(),
});
const yukiMagiShop = z.strictObject({
  name: z.string().min(1).max(200),
  tag: z.string().max(2_000),
  href: httpUrl,
  benefit: z.string().max(16_000),
  period: z.string().max(8_000).nullable(),
  exclusionDate: z.string().max(8_000).nullable(),
});

export const crawlerMutationSchema = z.discriminatedUnion("operation", [
  z.strictObject({
    operation: z.literal("lift-ticket-source-check"),
    ...run,
    observations: z.array(observation).max(10_000),
  }),
  z.strictObject({
    operation: z.literal("yukimaji"),
    ...run,
    shops: z.array(yukiMagiShop).min(1).max(2_000),
  }),
  z.strictObject({
    operation: z.literal("tour-links"),
    ...run,
    source: resortLinkSourceSchema,
    links: z.array(resortLinkInputSchema).max(5_000),
  }),
  z.strictObject({
    operation: z.literal("report"),
    ...run,
    job: z.enum(crawlerReportJobs),
    status: z.enum(["success", "failed"]),
    message: z.string().max(500).optional(),
  }),
]);

export type CrawlerMutation = z.input<typeof crawlerMutationSchema>;
