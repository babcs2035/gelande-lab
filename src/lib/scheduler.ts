import cron from "node-cron";
import { runCrawlerIfNeeded } from "@/lib/crawl";

// 多重起動防止用フラグ（グローバルスコープ）
const globalForScheduler = globalThis as unknown as {
  hasSchedulerStarted: boolean | undefined;
};

export function startScheduler() {
  // 本番APIを使うローカルNext.jsから運用DB向けジョブを実行しない。
  if (
    process.env.API_BASE_URL?.trim() ||
    process.env.DISABLE_CRAWLER_SCHEDULER === "true"
  ) {
    return;
  }
  if (globalForScheduler.hasSchedulerStarted) {
    console.log("🕒 Scheduler already started, skipping initialization.");
    return;
  }

  globalForScheduler.hasSchedulerStarted = true;
  console.log("🚀 Starting scheduler...");

  // 定期実行するのは雪マジ・リフト券の出典の点検・ツアーリンク。デプロイ・再起動時には実行しない。
  cron.schedule(
    "0 3 * * *",
    () => {
      console.log("⏰ Running scheduled YukiMagi crawl at 03:00 JST...");
      runCrawlerIfNeeded("yukiMagi")
        .then(result => {
          console.log(result.message);
        })
        .catch(err => {
          console.error("❌ Scheduled YukiMagi run failed:", err);
        });
    },
    {
      timezone: "Asia/Tokyo",
    },
  );

  // リフト券の料金がいまも公式の出典に載っているかを毎日確かめる（AIは使わない）。
  // 営業情報（0時・3時…の3時間おき）・雪マジ（3時）・ツアーリンク（月曜4時）と重ならない1時に動かす。
  // 前は載っていたのに続けて消えた Web・前売・早割の券は、公開時に販売終了として扱う
  cron.schedule(
    "0 1 * * *",
    () => {
      console.log(
        "⏰ Running scheduled lift ticket source check at 01:00 JST...",
      );
      runCrawlerIfNeeded("liftTicketSourceCheck")
        .then(result => {
          console.log(result.message);
        })
        .catch(err => {
          console.error("❌ Scheduled lift ticket source check failed:", err);
        });
    },
    {
      timezone: "Asia/Tokyo",
    },
  );

  // ツアー会社サイトのリンクは週1回。サイトの一覧はほとんど変わらず、巡回に十数分かかるため。
  cron.schedule(
    "0 4 * * 1",
    () => {
      console.log("⏰ Running scheduled tour link crawl at Mon 04:00 JST...");
      runCrawlerIfNeeded("tourLinks")
        .then(result => {
          console.log(result.message);
        })
        .catch(err => {
          console.error("❌ Scheduled tour link run failed:", err);
        });
    },
    {
      timezone: "Asia/Tokyo",
    },
  );

  console.log(
    "📅 Scheduler initialized: YukiMagi 03:00 JST daily, lift ticket source check 01:00 JST daily, tour links Mon 04:00 JST.",
  );
}
