import "server-only";

import type { Prisma, ResortNewsChange } from "@prisma/client";
import {
  isCurrentSeasonPeriod,
  operatingToday,
} from "@/features/operating-status/model";
import { prisma, withPostgresAdvisoryLock } from "@/lib/prisma";
import { createResortNewsDirect } from "@/server/resort-news/repository";
import {
  NEWS_WATCH_DETECT_LOCK_KEY,
  NEWS_WATCH_LOCK_NAMESPACE,
  NEWS_WATCH_PENDING_LIMIT_DEFAULT,
  NEWS_WATCH_PENDING_LIMIT_MAX,
  type NewsWatchChange,
  type NewsWatchDetectResult,
  type NewsWatchJudgeResult,
  type NewsWatchJudgment,
  type NewsWatchPeriod,
} from "./contract";
import {
  diffComment,
  diffNewsItems,
  FIRST_LOOK_NEWS_ITEMS,
  isFirstLook,
  isOperationPost,
  mergeChangeItems,
  plainText,
  readChangeItems,
  readCommentValue,
  readNewsItems,
  socialPostItem,
  type WatchNewsItem,
} from "./material";

/** クローラーの結果がこれより古いスキー場は比べない（クローラーが止まっている） */
const SNAPSHOT_FRESH_MS = 3 * 24 * 60 * 60 * 1000;
const DATA_CHUNK = 200;

type Place = "comment" | "news";
type CurrentSnapshot = {
  id: string;
  contentHash: string | null;
  sourceUrls: string[];
  observedAt: Date;
};

const toChange = (
  row: ResortNewsChange & {
    skiResort: { nameJa: string; shortName: string | null };
  },
): NewsWatchChange => ({
  changeId: row.id,
  revision: row.updatedAt.toISOString(),
  resortId: row.skiResortId,
  resortName: row.skiResort.nameJa,
  shortName: row.skiResort.shortName,
  place: row.place,
  status: row.status,
  firstLook: row.firstLook,
  before: row.before,
  after: row.after,
  newItems: readChangeItems(row.newItems),
  sourceUrls: row.sourceUrls,
  detectedAt: row.detectedAt.toISOString(),
});

/**
 * AIの判断を待っている変化。差分の変化（新しい知らせ）を先に、初めて見るスキー場をあとに返す。
 */
export async function findPendingNewsChangesDirect(
  limit = NEWS_WATCH_PENDING_LIMIT_DEFAULT,
): Promise<NewsWatchChange[]> {
  const rows = await prisma.resortNewsChange.findMany({
    where: { status: "pending" },
    orderBy: [{ firstLook: "asc" }, { detectedAt: "asc" }],
    take: Math.min(Math.max(1, limit), NEWS_WATCH_PENDING_LIMIT_MAX),
    include: { skiResort: { select: { nameJa: true, shortName: true } } },
  });
  return rows.map(toChange);
}

/** 見回りの状況（箱の件数と、公式SNSの取得の様子） */
export async function readNewsWatchStatusDirect(now = new Date()) {
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [
    pending,
    pendingFirstLook,
    doneLastDay,
    publishedLastDay,
    watermarks,
    accounts,
    accountsFailing,
    postsLastDay,
    latestSeen,
    latestFetch,
  ] = await Promise.all([
    prisma.resortNewsChange.count({ where: { status: "pending" } }),
    prisma.resortNewsChange.count({
      where: { status: "pending", firstLook: true },
    }),
    prisma.resortNewsChange.count({
      where: { status: "done", processedAt: { gte: dayAgo } },
    }),
    prisma.resortNewsChange.count({
      where: {
        status: "done",
        processedAt: { gte: dayAgo },
        resortNewsId: { not: null },
      },
    }),
    prisma.resortNewsWatermark.count(),
    prisma.resortSocialAccount.count(),
    prisma.resortSocialAccount.count({ where: { note: { not: null } } }),
    prisma.resortSocialPost.count({ where: { fetchedAt: { gte: dayAgo } } }),
    prisma.resortNewsWatermark.aggregate({ _max: { seenAt: true } }),
    prisma.resortSocialAccount.aggregate({ _max: { fetchedAt: true } }),
  ]);
  return {
    pending,
    pendingFirstLook,
    doneLastDay,
    publishedLastDay,
    watermarks,
    lastDetectedAt: latestSeen._max.seenAt?.toISOString() ?? null,
    social: {
      accounts,
      accountsFailing,
      postsLastDay,
      lastFetchedAt: latestFetch._max.fetchedAt?.toISOString() ?? null,
    },
  };
}

let detecting = false;

/**
 * クローラーのいまのコメント・お知らせと、まだ読んでいない公式SNSの投稿を、
 * 前回見た中身と比べ、営業に関わる変化を箱へ入れる。
 * 1スキー場につき待ちの変化は1件。待っている間に次の変化が来たら、同じ1件へ足す。
 */
export async function detectNewsChangesDirect(
  now = new Date(),
): Promise<NewsWatchDetectResult> {
  const result: NewsWatchDetectResult = {
    checked: 0,
    created: 0,
    merged: 0,
    firstLook: 0,
    consumedPosts: 0,
  };
  // 重ねて走らせない（重なった回は何もしない）。同じサーバーの中は変数で、
  // 同じDBを見る別のサーバー（本番と検証）との間はDBの鍵で止める。
  if (detecting) return result;
  detecting = true;
  try {
    await withPostgresAdvisoryLock(
      NEWS_WATCH_LOCK_NAMESPACE,
      NEWS_WATCH_DETECT_LOCK_KEY,
      () => detect(now, result),
    );
    return result;
  } finally {
    detecting = false;
  }
}

async function detect(now: Date, result: NewsWatchDetectResult) {
  const [currents, watermarkRows, posts] = await Promise.all([
    prisma.crawlLatestCurrent.findMany({
      where: {
        kind: { in: ["COMMENT", "NEWS"] },
        skiResort: { isActive: true, mergedIntoId: null },
      },
      select: {
        skiResortId: true,
        kind: true,
        snapshot: {
          select: {
            id: true,
            state: true,
            contentHash: true,
            sourceUrls: true,
            run: { select: { observedAt: true } },
          },
        },
      },
    }),
    prisma.resortNewsWatermark.findMany(),
    prisma.resortSocialPost.findMany({
      where: {
        consumedAt: null,
        skiResort: { isActive: true, mergedIntoId: null },
      },
      orderBy: { postedAt: "asc" },
    }),
  ]);

  const snapshots = new Map<string, Partial<Record<Place, CurrentSnapshot>>>();
  for (const { skiResortId, kind, snapshot } of currents) {
    if (snapshot.state !== "SUCCESS") continue;
    if (now.getTime() - snapshot.run.observedAt.getTime() > SNAPSHOT_FRESH_MS)
      continue;
    const entry = snapshots.get(skiResortId) ?? {};
    entry[kind === "COMMENT" ? "comment" : "news"] = {
      id: snapshot.id,
      contentHash: snapshot.contentHash,
      sourceUrls: snapshot.sourceUrls,
      observedAt: snapshot.run.observedAt,
    };
    snapshots.set(skiResortId, entry);
  }
  const watermarks = new Map(
    watermarkRows.map(row => [`${row.skiResortId}|${row.place}`, row]),
  );
  const watermarkOf = (resortId: string, place: Place) =>
    watermarks.get(`${resortId}|${place}`);

  // 初めて見る・間が空いた。クローラーの材料が無いスキー場は、読み直す全体が無いので差分として扱う
  const isFirstLookResort = (resortId: string) =>
    snapshots.has(resortId) &&
    isFirstLook(
      [
        watermarkOf(resortId, "comment")?.seenAt,
        watermarkOf(resortId, "news")?.seenAt,
      ],
      now,
    );

  // 前回と指紋が同じ結果は、中身を読まない（初めて見るスキー場は全部読む）
  const changedIds: string[] = [];
  for (const [resortId, entry] of snapshots) {
    const readAll = isFirstLookResort(resortId);
    for (const place of ["comment", "news"] as const) {
      const snapshot = entry[place];
      if (!snapshot) continue;
      const mark = watermarkOf(resortId, place);
      if (
        readAll ||
        !mark ||
        snapshot.contentHash === null ||
        mark.contentHash !== snapshot.contentHash
      )
        changedIds.push(snapshot.id);
    }
  }
  const dataById = new Map<string, unknown>();
  for (let index = 0; index < changedIds.length; index += DATA_CHUNK) {
    const rows = await prisma.crawlLatestCategorySnapshot.findMany({
      where: { id: { in: changedIds.slice(index, index + DATA_CHUNK) } },
      select: { id: true, data: true },
    });
    for (const row of rows) dataById.set(row.id, row.data);
  }

  const postsByResort = new Map<string, typeof posts>();
  for (const post of posts) {
    const list = postsByResort.get(post.skiResortId) ?? [];
    list.push(post);
    postsByResort.set(post.skiResortId, list);
  }

  result.checked = snapshots.size;
  const resortIds = new Set([...snapshots.keys(), ...postsByResort.keys()]);
  for (const resortId of resortIds) {
    const entry = snapshots.get(resortId) ?? {};
    const marks = {
      comment: watermarkOf(resortId, "comment"),
      news: watermarkOf(resortId, "news"),
    };
    const firstLook = isFirstLookResort(resortId);

    const writes: Prisma.PrismaPromise<unknown>[] = [];
    const saveWatermark = (
      place: Place,
      snapshot: CurrentSnapshot,
      data: { text?: string | null; seenKeys: string[] },
    ) =>
      writes.push(
        prisma.resortNewsWatermark.upsert({
          where: { skiResortId_place: { skiResortId: resortId, place } },
          create: {
            skiResortId: resortId,
            place,
            text: data.text ?? null,
            seenKeys: data.seenKeys,
            contentHash: snapshot.contentHash,
            seenAt: now,
          },
          update: {
            ...(data.text === undefined ? {} : { text: data.text }),
            seenKeys: data.seenKeys,
            contentHash: snapshot.contentHash,
            seenAt: now,
          },
        }),
      );

    // コメント
    let commentChanged = false;
    let commentText: string | null = null;
    if (entry.comment && dataById.has(entry.comment.id)) {
      const value = readCommentValue(dataById.get(entry.comment.id));
      const diff = diffComment({
        previousText: firstLook ? null : (marks.comment?.text ?? null),
        previousKeys: marks.comment?.seenKeys ?? [],
        comment: value ?? "",
        observedAt: entry.comment.observedAt,
      });
      commentText = value === null ? null : plainText(value);
      commentChanged = !diff.unchanged && diff.relevantLines.length > 0;
      saveWatermark("comment", entry.comment, {
        text: commentText,
        seenKeys: diff.seenKeys,
      });
    }

    // お知らせ
    let newsItems: WatchNewsItem[] = [];
    if (entry.news && dataById.has(entry.news.id)) {
      const items = readNewsItems(dataById.get(entry.news.id));
      const diff = diffNewsItems({
        previousKeys: marks.news?.seenKeys ?? [],
        items,
        baseline: !marks.news && !firstLook,
        observedAt: entry.news.observedAt,
      });
      newsItems = firstLook
        ? items.slice(0, FIRST_LOOK_NEWS_ITEMS)
        : diff.newItems;
      saveWatermark("news", entry.news, { seenKeys: diff.seenKeys });
    }

    // 公式SNSの投稿（営業に関わるものだけ。読んだ投稿は、関わらないものも読んだことにする）
    const resortPosts = postsByResort.get(resortId) ?? [];
    const postItems = resortPosts
      .filter(post => isOperationPost(post.caption))
      .map(socialPostItem);
    if (resortPosts.length > 0)
      writes.push(
        prisma.resortSocialPost.updateMany({
          where: { id: { in: resortPosts.map(post => post.id) } },
          data: { consumedAt: now },
        }),
      );

    const firstLookHasContent =
      firstLook && (commentText !== null || newsItems.length > 0);
    const found =
      firstLookHasContent ||
      commentChanged ||
      newsItems.length > 0 ||
      postItems.length > 0;
    if (found) {
      const items = [...newsItems, ...postItems];
      const aboutComment = firstLook ? commentText !== null : commentChanged;
      const sourceUrls = [
        ...new Set([
          ...(aboutComment ? (entry.comment?.sourceUrls ?? []) : []),
          ...(newsItems.length > 0 ? (entry.news?.sourceUrls ?? []) : []),
        ]),
      ];
      const pending = await prisma.resortNewsChange.findFirst({
        where: { skiResortId: resortId, status: "pending" },
        orderBy: { detectedAt: "desc" },
      });
      if (pending) {
        writes.push(
          prisma.resortNewsChange.update({
            where: { id: pending.id },
            data: {
              place:
                pending.place === "comment" || aboutComment
                  ? "comment"
                  : "news",
              ...(aboutComment ? { after: commentText } : {}),
              newItems: mergeChangeItems(
                readChangeItems(pending.newItems),
                items,
              ),
              sourceUrls: [...new Set([...pending.sourceUrls, ...sourceUrls])],
            },
          }),
        );
        result.merged += 1;
      } else {
        writes.push(
          prisma.resortNewsChange.create({
            data: {
              skiResortId: resortId,
              place: aboutComment ? "comment" : "news",
              status: "pending",
              firstLook,
              before:
                aboutComment && !firstLook
                  ? (marks.comment?.text ?? null)
                  : null,
              after: aboutComment ? commentText : null,
              newItems: mergeChangeItems([], items),
              sourceUrls,
              detectedAt: now,
            },
          }),
        );
        result.created += 1;
        if (firstLook) result.firstLook += 1;
      }
    }
    if (writes.length > 0) await prisma.$transaction(writes);
    result.consumedPosts += resortPosts.length;
  }

  // 中身が変わっていなくても、見に行った時刻は進める（次に「間が空いた」と数えないため）
  if (snapshots.size > 0)
    await prisma.resortNewsWatermark.updateMany({
      where: { skiResortId: { in: [...snapshots.keys()] } },
      data: { seenAt: now },
    });
}

const periodKey = (period: {
  startDate: string | null;
  endDate: string | null;
  label: string | null;
}) => `${period.startDate ?? ""}|${period.endDate ?? ""}|${period.label ?? ""}`;

const sameKeys = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length &&
  [...a].sort().join("\n") === [...b].sort().join("\n");

/**
 * 判断に書かれた営業する期間を、今季の期間と入れ替える（前のシーズンの期間は残す）。
 * 人が入れた期間があるスキー場と、判断を書いたあとに期間が変わっていたスキー場は書かない。
 */
async function applyPeriods(
  tx: Prisma.TransactionClient,
  resortId: string,
  periods: readonly NewsWatchPeriod[],
  basePeriods:
    | readonly {
        startDate: string | null;
        endDate: string | null;
        label: string | null;
      }[]
    | null,
  fallback: { sourceUrl: string | null; evidence: string | null },
  now: Date,
): Promise<"unchanged" | "saved" | "kept_human" | "stale"> {
  const today = operatingToday(now);
  const existing = await tx.resortOperatingPeriod.findMany({
    where: { skiResortId: resortId },
  });
  const current = existing.filter(row => isCurrentSeasonPeriod(row, today));
  if (current.some(row => row.editorKind === "admin")) return "kept_human";
  const currentKeys = current.map(periodKey);
  if (basePeriods && !sameKeys(basePeriods.map(periodKey), currentKeys))
    return "stale";
  const nextKeys = periods.map(periodKey);
  if (sameKeys(nextKeys, currentKeys)) return "unchanged";
  const kept = new Map(current.map(row => [periodKey(row), row]));
  await tx.resortOperatingPeriod.deleteMany({
    where: { id: { in: current.map(row => row.id) } },
  });
  await tx.resortOperatingPeriod.createMany({
    data: periods.map(period => {
      // 動かしていない期間は、前の出典と根拠を残す
      const before = kept.get(periodKey(period));
      return {
        skiResortId: resortId,
        startDate: period.startDate,
        endDate: period.endDate,
        label: period.label,
        sourceUrl:
          before?.sourceUrl ?? period.sourceUrl ?? fallback.sourceUrl ?? null,
        evidence:
          before?.evidence ??
          period.evidence ??
          fallback.evidence?.slice(0, 2000) ??
          null,
        editorKind: "skill",
        editorId: "news-watch",
      };
    }),
  });
  return "saved";
}

const validUrl = (value: string | null | undefined): string | null => {
  if (!value) return null;
  try {
    return ["http:", "https:"].includes(new URL(value).protocol) ? value : null;
  } catch {
    return null;
  }
};

/**
 * AIの判断を受け取り、一言を掲載し、営業する期間を書き、変化を判断済みにする。
 * 読んだあとに材料が足されていた（revision が違う）変化は、読み直してもらう。
 */
export async function applyNewsJudgmentDirect(
  {
    changeId,
    revision,
    judgment,
    basePeriods,
  }: {
    changeId: string;
    revision: string;
    judgment: NewsWatchJudgment;
    basePeriods:
      | {
          startDate: string | null;
          endDate: string | null;
          label: string | null;
        }[]
      | null;
  },
  now = new Date(),
): Promise<NewsWatchJudgeResult> {
  const change = await prisma.resortNewsChange.findUnique({
    where: { id: changeId },
  });
  if (!change) return { status: "not_found" };
  if (change.status !== "pending") return { status: "already_done" };
  if (change.updatedAt.toISOString() !== revision) return { status: "stale" };
  // 先に判断済みにして、同じ変化を二重に載せない
  const claimed = await prisma.resortNewsChange.updateMany({
    where: { id: changeId, status: "pending", updatedAt: change.updatedAt },
    data: { status: "done", processedAt: now },
  });
  if (claimed.count === 0) return { status: "stale" };

  try {
    let news: "published" | "expired" | "none" = "none";
    let resortNewsId: string | null = null;
    const sourceUrl = validUrl(judgment.sourceUrl);
    if (judgment.publish && judgment.kind && judgment.title) {
      // 出典が公式SNSの投稿なら、どのSNSかを出どころに残す
      const fromPost =
        readChangeItems(change.newItems).find(
          item => item.source && item.url === judgment.sourceUrl,
        )?.source ?? null;
      const saved = await createResortNewsDirect(
        {
          resortId: change.skiResortId,
          kind: judgment.kind,
          date: judgment.eventDate ?? null,
          reason: null,
          text: judgment.title,
          body: judgment.summary ?? null,
          tone: judgment.tone ?? "neutral",
          sourceUrl,
          status: "published",
          origin: "auto",
          detector: fromPost
            ? fromPost
            : change.place === "comment"
              ? "comment"
              : "news",
          confidence: null,
          evidence: judgment.evidence ?? null,
          editorId: "news-watch",
        },
        now,
      );
      if (saved.status === "saved") {
        news = "published";
        resortNewsId = saved.news.id;
      } else news = "expired";
    }

    const periods = Array.isArray(judgment.operatingPeriods)
      ? await prisma.$transaction(tx =>
          applyPeriods(
            tx,
            change.skiResortId,
            judgment.operatingPeriods ?? [],
            basePeriods,
            { sourceUrl, evidence: judgment.evidence ?? null },
            now,
          ),
        )
      : "none";

    await prisma.resortNewsChange.update({
      where: { id: changeId },
      data: {
        judgment: { ...judgment, outcome: { news, periods } },
        resortNewsId,
      },
    });
    return { status: "saved", news, resortNewsId, periods };
  } catch (error) {
    // 保存に失敗したら待ちに戻し、次の回で判断し直せるようにする
    await prisma.resortNewsChange.updateMany({
      where: { id: changeId, status: "done", resortNewsId: null },
      data: { status: "pending", processedAt: null },
    });
    throw error;
  }
}

/** 読まずに外す */
export async function dropNewsChangeDirect(
  changeId: string,
  reason: string,
  now = new Date(),
): Promise<"saved" | "not_found"> {
  const dropped = await prisma.resortNewsChange.updateMany({
    where: { id: changeId, status: "pending" },
    data: { status: "dropped", processedAt: now, judgment: { reason } },
  });
  return dropped.count > 0 ? "saved" : "not_found";
}
