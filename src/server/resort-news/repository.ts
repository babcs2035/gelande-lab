import "server-only";

import type { Prisma, ResortNews } from "@prisma/client";
import {
  isResortNewsKind,
  resortNewsExpiresAt,
  resortNewsReplacedKinds,
} from "@/features/resort-news/model";
import { prisma } from "@/lib/prisma";
import {
  RESORT_NEWS_ADMIN_LIMIT,
  type ResortNewsCreate,
  type ResortNewsRecord,
  type ResortNewsStatusChange,
  type ResortNewsWriteResult,
  UnknownResortNewsResortError,
} from "./contract";

const toRecord = (row: ResortNews): ResortNewsRecord => ({
  id: row.id,
  resortId: row.skiResortId,
  kind: row.kind,
  date: row.date,
  reason: row.reason,
  text: row.text,
  body: row.body,
  tone: row.tone,
  sourceUrl: row.sourceUrl,
  status: row.status,
  origin: row.origin,
  detector: row.detector,
  publishedAt: row.publishedAt?.toISOString() ?? null,
  expiresAt: row.expiresAt.toISOString(),
  createdAt: row.createdAt.toISOString(),
});

/** 掲載中（公開していて期限内）のニュース。新しい順 */
export async function findActiveResortNewsDirect(
  now = new Date(),
): Promise<ResortNewsRecord[]> {
  const rows = await prisma.resortNews.findMany({
    where: { status: "published", expiresAt: { gt: now } },
    orderBy: { publishedAt: "desc" },
  });
  return rows.map(toRecord);
}

/** 管理画面の一覧。掲載中・確認待ち・過去分を新しい順に返す */
export async function findAdminResortNewsDirect(): Promise<ResortNewsRecord[]> {
  const rows = await prisma.resortNews.findMany({
    orderBy: { createdAt: "desc" },
    take: RESORT_NEWS_ADMIN_LIMIT,
  });
  return rows.map(toRecord);
}

/** 掲載するときに、同じスキー場の同じ系列の掲載を外す（予定→決定→延期 など） */
const replaceOlderNews = async (
  tx: Prisma.TransactionClient,
  news: Pick<ResortNews, "id" | "skiResortId" | "kind">,
) => {
  if (!isResortNewsKind(news.kind)) return;
  const kinds = resortNewsReplacedKinds(news.kind);
  if (kinds.length === 0) return;
  await tx.resortNews.updateMany({
    where: {
      skiResortId: news.skiResortId,
      status: "published",
      kind: { in: kinds },
      id: { not: news.id },
    },
    data: { status: "replaced" },
  });
};

export async function createResortNewsDirect(
  write: ResortNewsCreate,
  now = new Date(),
): Promise<ResortNewsWriteResult> {
  const expiresAt = resortNewsExpiresAt(write.kind, write.date, now);
  if (expiresAt.getTime() <= now.getTime()) return { status: "expired" };
  return prisma.$transaction(async tx => {
    const resort = await tx.skiResort.findUnique({
      where: { id: write.resortId },
      select: { id: true },
    });
    if (!resort) throw new UnknownResortNewsResortError(write.resortId);
    const created = await tx.resortNews.create({
      data: {
        skiResortId: write.resortId,
        kind: write.kind,
        date: write.date,
        reason: write.reason,
        text: write.text,
        body: write.body,
        tone: write.tone,
        sourceUrl: write.sourceUrl,
        status: write.status,
        origin: write.origin,
        detector: write.detector,
        confidence: write.confidence,
        evidence: write.evidence,
        editorId: write.editorId,
        publishedAt: write.status === "published" ? now : null,
        expiresAt,
      },
    });
    if (created.status === "published") await replaceOlderNews(tx, created);
    return { status: "saved", news: toRecord(created) } as const;
  });
}

/** 確認待ちを掲載する、または掲載・確認待ちを取り下げる */
export async function setResortNewsStatusDirect(
  change: ResortNewsStatusChange,
  now = new Date(),
): Promise<ResortNewsWriteResult> {
  return prisma.$transaction(async tx => {
    const current = await tx.resortNews.findUnique({
      where: { id: change.id },
    });
    if (!current) return { status: "not_found" } as const;
    if (change.status === "withdrawn") {
      const updated = await tx.resortNews.update({
        where: { id: current.id },
        data: { status: "withdrawn", editorId: change.editorId },
      });
      return { status: "saved", news: toRecord(updated) } as const;
    }
    // 掲載の期限は、掲載する時点から数え直す
    const expiresAt = isResortNewsKind(current.kind)
      ? resortNewsExpiresAt(current.kind, current.date, now)
      : current.expiresAt;
    if (expiresAt.getTime() <= now.getTime())
      return { status: "expired" } as const;
    const updated = await tx.resortNews.update({
      where: { id: current.id },
      data: {
        status: "published",
        publishedAt: now,
        expiresAt,
        editorId: change.editorId,
      },
    });
    await replaceOlderNews(tx, updated);
    return { status: "saved", news: toRecord(updated) } as const;
  });
}
