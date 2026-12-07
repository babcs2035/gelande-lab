// 料金の出典ページを巡回し，本文に現れた金額だけを返す．
import { setTimeout as wait } from "node:timers/promises";
import { type BrowserContext, chromium } from "playwright";
import { amountsInText } from "./liftTicketSourceCheck.mjs";

const CONCURRENCY = 2;
const RETRY_DELAYS_MS = [0, 5_000, 20_000];
const PAGE_TIMEOUT_MS = 30_000;
const IDLE_TIMEOUT_MS = 5_000;
const MINIMUM_TEXT_LENGTH = 50;
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// 非表示の料金タブも対象にし，スクリプトとテンプレートは除く．
const PAGE_TEXT_SCRIPT = `(() => {
  const parts = [];
  if (!document.body) return "";
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: node => node.parentElement && node.parentElement.closest("script,style,noscript,template")
      ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  while (walker.nextNode()) parts.push(walker.currentNode.nodeValue || "");
  return parts.join("\\n");
})()`;

export type LiftTicketPageObservation = {
  url: string;
  amounts: number[] | null;
};
export type LiftTicketPageTarget = { url: string; expectedAmounts: number[] };

/** 到達不能なページを，金額が消えたページとして記録しない． */
async function readAmounts(
  context: BrowserContext,
  url: string,
): Promise<number[] | null> {
  for (const delay of RETRY_DELAYS_MS) {
    if (delay) await wait(delay);
    const page = await context.newPage();
    try {
      const response = await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: PAGE_TIMEOUT_MS,
      });
      await page
        .waitForLoadState("networkidle", { timeout: IDLE_TIMEOUT_MS })
        .catch(() =>
          console.warn(
            "料金出典ページの通信が継続中のため，現在の本文で点検する．",
          ),
        );
      const text = await page.evaluate<string>(PAGE_TEXT_SCRIPT);
      if (
        response &&
        response.status() < 400 &&
        text.trim().length >= MINIMUM_TEXT_LENGTH
      )
        return [...amountsInText(text)].filter(Number.isSafeInteger);
    } catch (error) {
      console.warn("料金出典ページの取得に失敗した．", {
        name: error instanceof Error ? error.name : "UnknownError",
      });
    } finally {
      await page.close();
    }
  }
  return null;
}

/** 同時に開くページ数を抑え，DB を使わず観測結果を収集する． */
export async function observeLiftTicketPages(
  targets: readonly LiftTicketPageTarget[],
): Promise<LiftTicketPageObservation[]> {
  if (!targets.length) return [];
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      userAgent: BROWSER_UA,
      locale: "ja-JP",
      viewport: { width: 1280, height: 900 },
      ignoreHTTPSErrors: true,
    });
    const observations: LiftTicketPageObservation[] = [];
    const pending = targets.entries();
    await Promise.all(
      Array.from(
        { length: Math.min(CONCURRENCY, targets.length) },
        async () => {
          for (const [index, { url, expectedAmounts }] of pending) {
            const amounts = await readAmounts(context, url);
            const seen = new Set(amounts);
            // 日付など，料金の判定に使わない数値は API へ送らない．
            observations[index] = {
              url,
              amounts:
                amounts && expectedAmounts.filter(amount => seen.has(amount)),
            };
          }
        },
      ),
    );
    return observations;
  } finally {
    await browser.close();
  }
}
