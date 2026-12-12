import cron from "node-cron";
import { detectNewsChangesDirect } from "./repository";
import { fetchSocialPostsDirect } from "./social";

const globalState = globalThis as unknown as {
  newsWatchSchedulerStarted?: boolean;
};

/**
 * 一言ニュースの材料の見回り。5分ごとに、公式SNSの投稿を取り（設定があるときだけ）、
 * クローラーのコメント・お知らせと合わせて前回と比べ、変化を箱へ入れる。
 * 本番サーバーだけで動かす（API_BASE_URL を設定した手元のサーバーでは動かさない）。
 */
export function startNewsWatchScheduler() {
  if (
    globalState.newsWatchSchedulerStarted ||
    process.env.API_BASE_URL?.trim() ||
    process.env.DISABLE_NEWS_WATCH === "true"
  )
    return;
  globalState.newsWatchSchedulerStarted = true;
  const run = async () => {
    try {
      const social = await fetchSocialPostsDirect();
      if (social.stopped)
        console.error(`公式SNSの取得を途中でやめました: ${social.stopped}`);
    } catch {
      console.error("公式SNSの投稿を取得できませんでした。");
    }
    try {
      await detectNewsChangesDirect();
    } catch {
      console.error("一言ニュースの材料の変化を比べられませんでした。");
    }
  };
  // 2分ずらして、毎時0分のほかの定期実行と重ねない
  cron.schedule("2-59/5 * * * *", () => void run());
}
