import "server-only";

import type { BrowserContext } from "playwright";
import {
  amountsInText,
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

/**
 * 同時に開くページ数。他のクローラー（営業情報・雪マジ・ツアーリンク）は1ページずつ開くので、
 * それに近い負荷に抑える（約1,900ページで1時間弱）
 */
const CONCURRENCY = 2;
/** 開けなかったページは、間を空けてこの回数まで試し直す（一時的な不調で外さないため） */
const RETRY_DELAYS_MS = [5_000, 20_000];
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** 日本時間の今日（YYYY-MM-DD） */
const todayInJapan = (now: Date) =>
  new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);

/**
 * ページの文字（非表示のタブの中も含む。script・style は除き、要素ごとに改行で区切る）。
 * 関数ではなく文字列で渡す（TypeScript の変換が足す補助関数はブラウザ側に無く、関数だと失敗する）
 */
const PAGE_TEXT_SCRIPT = `(() => {
  const parts = [];
  if (!document.body) return "";
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: node => node.parentElement && node.parentElement.closest("script,style,noscript,template")
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT,
  });
  while (walker.nextNode()) parts.push(walker.currentNode.nodeValue || "");
  return parts.join("\\n");
})()`;

/** この割合以上のページを開けなかった回は、点検そのものの失敗として記録する（気づけるように） */
const FAILED_PAGE_RATIO_LIMIT = 0.5;

type PageResult = { amounts: Set<number> | null; failure?: string };

/**
 * ページを開いて、本文の金額を返す。タブで切り替える料金表も拾うよう、非表示の要素の文字も読む。
 * 開けない（通信の失敗・4xx/5xx・本文が空）ときは試し直し、それでも駄目なら null（確かめられない）
 */
async function readPage(
  context: BrowserContext,
  url: string,
): Promise<PageResult> {
  let failure = "";
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) await sleep(RETRY_DELAYS_MS[attempt - 1]);
    const page = await context.newPage();
    try {
      const response = await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: 30_000,
      });
      await page
        .waitForLoadState("networkidle", { timeout: 5_000 })
        .catch(() => {});
      const status = response?.status() ?? 0;
      const text = await page.evaluate<string>(PAGE_TEXT_SCRIPT);
      if (status >= 400 || status === 0) failure = `HTTP ${status}`;
      else if (text.trim().length < 50) failure = "本文が空";
      else return { amounts: amountsInText(text) };
    } catch (error) {
      failure = error instanceof Error ? error.message.split("\n")[0] : "error";
    } finally {
      await page.close().catch(() => {});
    }
  }
  return { amounts: null, failure: failure.slice(0, 120) };
}

async function mapLimit<T>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<void>,
) {
  let index = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (index < items.length) await task(items[index++]);
    }),
  );
}

const recordKey = (
  r: Pick<OfferCheckRecord, "skiResortId" | "seasonId" | "offerId">,
) => `${r.skiResortId}\u0000${r.seasonId}\u0000${r.offerId}`;

/** 毎日の点検の本体。結果の要約（実行記録に残す1行）を返す */
export async function runLiftTicketSourceCheck(
  now = new Date(),
): Promise<string> {
  const today = todayInJapan(now);
  const seasons = await prisma.liftTicketSeason.findMany({
    select: { skiResortId: true, seasonId: true, data: true },
  });
  const targets = seasons
    .map(season => ({
      skiResortId: season.skiResortId,
      seasonId: season.seasonId,
      offers: offersToVerify(season.data, today, isWatchedSourceUrl),
    }))
    .filter(target => target.offers.length > 0);

  const urls = [
    ...new Set(targets.flatMap(t => t.offers.flatMap(o => o.urls))),
  ].filter(url => !isFileUrl(url));
  const pages = new Map<string, Set<number> | null>();
  let failedPages = 0;
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      userAgent: BROWSER_UA,
      locale: "ja-JP",
      viewport: { width: 1280, height: 900 },
      ignoreHTTPSErrors: true,
    });
    await mapLimit(urls, CONCURRENCY, async url => {
      const result = await readPage(context, url);
      if (result.amounts === null) failedPages++;
      pages.set(url, result.amounts);
    });
    await context.close();
  } finally {
    await browser.close();
  }

  const previousRows = await prisma.liftTicketOfferCheck.findMany();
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

  // 点検した券の記録だけを持つ（データから消えた券・終わったシーズンの記録は消す）
  // 点検の途中で料金データが保存し直されたシーズンは、古い本文で判定したので書かない（翌日数え直す）
  await prisma.$transaction(
    async transaction => {
      const updated = await transaction.liftTicketSeason.findMany({
        where: { updatedAt: { gt: now } },
        select: { skiResortId: true, seasonId: true },
      });
      const stale = new Set(
        updated.map(s => `${s.skiResortId}\u0000${s.seasonId}`),
      );
      const fresh = records.filter(
        r => !stale.has(`${r.skiResortId}\u0000${r.seasonId}`),
      );
      await transaction.liftTicketOfferCheck.deleteMany();
      for (let i = 0; i < fresh.length; i += 1_000)
        await transaction.liftTicketOfferCheck.createMany({
          data: fresh.slice(i, i + 1_000),
        });
    },
    { timeout: 120_000 },
  );

  if (urls.length > 0 && failedPages / urls.length >= FAILED_PAGE_RATIO_LIMIT)
    throw new Error(
      `出典のページ${urls.length}件のうち${failedPages}件を開けなかった（点検の環境の問題の可能性。券は外していない）`,
    );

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
