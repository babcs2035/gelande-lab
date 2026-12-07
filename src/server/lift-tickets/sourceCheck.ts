import "server-only";

import type { Prisma } from "@prisma/client";
import type {
  LiftTicketPageObservation,
  LiftTicketPageTarget,
} from "@/lib/liftTicketPageObservations";
import {
  isFileUrl,
  isWatchedSourceUrl,
  judgeOffers,
  offersToVerify,
} from "@/lib/liftTicketSourceCheck.mjs";
import { prisma } from "@/lib/prisma";
import {
  decideExclusions,
  nextRecord,
  type OfferCheckRecord,
  type OfferCheckStatus,
} from "./sourceCheckRules";

// 毎日、全スキー場のリフト券の料金がいまも公式の出典ページに載っているかを確かめ、
// 前は載っていたのに続けて消えた Web・前売・早割の券を、公開時に販売終了として扱う。
// AI は使わない。外す規則は sourceCheckRules.ts。

/** 日本時間の今日（YYYY-MM-DD） */
const todayInJapan = (now: Date) =>
  new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);

/** この割合以上のページが確認できなければ，点検全体を失敗として扱う． */
const FAILED_PAGE_RATIO_LIMIT = 0.5;
const SAVE_BATCH_SIZE = 1_000;
export const LIFT_TICKET_SOURCE_CHECK_KEY =
  "crawler-write/lift-ticket-source-check";

/** 点検結果が少なすぎる場合は，判定更新を見送った理由をクローラーに返す． */
export class IncompleteLiftTicketSourceCheck extends Error {}

const recordKey = (
  r: Pick<OfferCheckRecord, "skiResortId" | "seasonId" | "offerId">,
) => `${r.skiResortId}\u0000${r.seasonId}\u0000${r.offerId}`;

/** 点検対象を保存済みの料金シーズンから求める． */
async function readTargets(
  database: Pick<Prisma.TransactionClient, "liftTicketSeason">,
  now: Date,
) {
  const today = todayInJapan(now);
  const seasons = await database.liftTicketSeason.findMany({
    where: { updatedAt: { lte: now } },
    select: { skiResortId: true, seasonId: true, data: true },
  });
  return seasons
    .map(season => ({
      skiResortId: season.skiResortId,
      seasonId: season.seasonId,
      offers: offersToVerify(season.data, today, isWatchedSourceUrl),
    }))
    .filter(target => target.offers.length > 0);
}

/** PDF などの添付資料を，本文を点検する対象から外す． */
function sourceUrls(
  targets: Awaited<ReturnType<typeof readTargets>>,
): string[] {
  return [
    ...new Set(targets.flatMap(t => t.offers.flatMap(o => o.urls))),
  ].filter(url => !isFileUrl(url));
}

/** 取得が必要な URL と判定に使う価格だけを返す． */
export async function listLiftTicketSourcePages(
  now: Date,
): Promise<LiftTicketPageTarget[]> {
  const amounts = new Map<string, Set<number>>();
  for (const target of await readTargets(prisma, now)) {
    for (const offer of target.offers) {
      for (const url of offer.urls) {
        if (isFileUrl(url)) continue;
        const prices = amounts.get(url) ?? new Set<number>();
        prices.add(offer.amount);
        amounts.set(url, prices);
      }
    }
  }
  return Array.from(amounts, ([url, prices]) => ({
    url,
    expectedAmounts: [...prices],
  }));
}

/** ページの観測結果を保存済みの料金データと照合する． */
export async function saveLiftTicketSourceCheck(
  slot: Date,
  now: Date,
  observations: readonly LiftTicketPageObservation[],
): Promise<string> {
  // 判定と実行枠の確定を同じ transaction に含め，応答喪失後の再送で判定を進めない．
  return prisma.$transaction(
    async transaction => {
      const previous = await transaction.crawlLog.findUnique({
        where: { crawlerName: LIFT_TICKET_SOURCE_CHECK_KEY },
      });
      if (previous && previous.lastRunAt >= slot)
        return previous.message ?? "Already recorded";
      const message = await saveObservations(transaction, now, observations);
      const update = { lastRunAt: slot, status: "success", message };
      await transaction.crawlLog.upsert({
        where: { crawlerName: LIFT_TICKET_SOURCE_CHECK_KEY },
        create: { crawlerName: LIFT_TICKET_SOURCE_CHECK_KEY, ...update },
        update,
      });
      return message;
    },
    { isolationLevel: "Serializable", timeout: 120_000 },
  );
}

/** 同じ snapshot で点検対象と過去の判定を読み，結果を反映する． */
async function saveObservations(
  transaction: Prisma.TransactionClient,
  now: Date,
  observations: readonly LiftTicketPageObservation[],
): Promise<string> {
  const targets = await readTargets(transaction, now);
  const urls = sourceUrls(targets);
  const pages = new Map(
    observations.map(({ url, amounts }) => [
      url,
      amounts === null ? null : new Set(amounts),
    ]),
  );
  const failedPages = urls.filter(url => pages.get(url) == null).length;
  if (urls.length && failedPages / urls.length >= FAILED_PAGE_RATIO_LIMIT)
    throw new IncompleteLiftTicketSourceCheck(
      `出典のページ${urls.length}件のうち${failedPages}件を確認できないため，判定を保存しない．`,
    );

  const previousRows = await transaction.liftTicketOfferCheck.findMany();
  const previous = new Map<string, OfferCheckRecord>(
    previousRows.map(row => [
      recordKey(row),
      {
        ...row,
        status: row.status as OfferCheckStatus,
        urls: Array.isArray(row.urls) ? (row.urls as string[]) : [],
      },
    ]),
  );
  const records = targets.flatMap(target =>
    judgeOffers(target.offers, pages).map(judged =>
      nextRecord(
        { skiResortId: target.skiResortId, seasonId: target.seasonId },
        previous.get(
          recordKey({
            skiResortId: target.skiResortId,
            seasonId: target.seasonId,
            offerId: judged.id,
          }),
        ) ?? null,
        judged,
        now,
      ),
    ),
  );
  const decision = decideExclusions(records, previous, now);

  // 点検中に保存し直したシーズンの判定は，次の点検まで保持する．
  const changed = await transaction.liftTicketSeason.findMany({
    where: { updatedAt: { gt: now } },
    select: { skiResortId: true, seasonId: true },
  });
  await transaction.liftTicketOfferCheck.deleteMany({
    ...(changed.length ? { where: { NOT: { OR: changed } } } : {}),
  });
  for (let i = 0; i < records.length; i += SAVE_BATCH_SIZE)
    await transaction.liftTicketOfferCheck.createMany({
      data: records.slice(i, i + SAVE_BATCH_SIZE),
    });

  const count = (status: OfferCheckStatus) =>
    records.filter(r => r.status === status).length;
  const excludedNow = records.filter(r => r.excludedAt != null).length;
  return [
    `ページ${urls.length}件（開けない${failedPages}件）`,
    `券${records.length}件: 見えた${count("found")}・見えない${count("missing")}・確かめられない${count("unverifiable")}`,
    `新しく外した${decision.excluded.length}件（${decision.excluded
      .slice(0, 5)
      .map(r => `${r.skiResortId}/${r.offerId}`)
      .join(", ")}）・外している${excludedNow}件`,
    decision.runAborted
      ? `一斉に消えた割合${Math.round(decision.newlyMissingRatio * 100)}%のため今回は外さない`
      : "",
    decision.heldResorts.length
      ? `一斉に消えたため保留: ${decision.heldResorts.join(", ")}`
      : "",
  ]
    .filter(Boolean)
    .join(" / ");
}
