import "server-only";

import { SKI_RESORT_LINKS_DOCUMENT_KEY } from "@/features/lift/server/liftFiles";
import { prisma, withPostgresAdvisoryLock } from "@/lib/prisma";
import { getDataDocumentDirect } from "@/server/data-documents/repository";
import {
  NEWS_WATCH_LOCK_NAMESPACE,
  NEWS_WATCH_SOCIAL_LOCK_KEY,
  type NewsWatchSocialResult,
} from "./contract";
import {
  classifyInstagramError,
  type InstagramMedia,
  instagramUsagePercent,
  pickInstagramAccounts,
  readInstagramMedia,
} from "./instagramAccounts";
import {
  readFacebookPosts,
  readThreadsPosts,
  type SocialPlatform,
  socialAccountsOf,
} from "./socialPlatforms";

/**
 * 公式SNSの投稿を、Meta の公式APIで取る。設定（環境変数）のあるSNSだけ取りに行く。
 *
 * - Instagram: Instagram Graph API の Business Discovery。
 *   INSTAGRAM_GRAPH_USER_ID（自分のプロアカウントのID）と INSTAGRAM_GRAPH_TOKEN。
 *   読めるのは相手がプロアカウント（ビジネス・クリエイター）のときだけ。
 * - Facebook: ページの投稿（/{ページ}/posts）。FACEBOOK_GRAPH_TOKEN。
 *   自分が管理していないページを読むには、Meta の審査で Page Public Content Access が要る。
 * - Threads: プロフィールの投稿（/profile_posts）。THREADS_GRAPH_TOKEN。
 *   他人のプロフィールを読むには、Meta の審査（threads_profile_discovery）が要る。
 *   読めるのは公開でフォロワー100人以上のプロフィールだけ。
 *
 * 読めないアカウントは1週間外す。1時間あたりの回数に上限があるので、1回の実行で取る
 * アカウントの数を決め、よく投稿するアカウントを短い間隔で回す（instagramAccounts.ts）。
 * 認証・権限・回数の上限で止まったSNSは、1時間は取りに行かない。
 */
const DEFAULT_CALLS_PER_HOUR = 180;
/** Threads は24時間に1,000回まで。1時間あたりにならして、余りを残す */
const DEFAULT_THREADS_CALLS_PER_HOUR = 35;
/** 定期実行の間隔（分）。scheduler.ts の cron と合わせる */
export const SOCIAL_FETCH_INTERVAL_MINUTES = 5;
const MEDIA_LIMIT = 6;
const REQUEST_TIMEOUT_MS = 20_000;
/** 使用量がこの割合を超えたら、その回はやめる */
const USAGE_STOP_PERCENT = 80;
const SKIP_UNREADABLE_MS = 7 * 24 * 60 * 60 * 1000;
/** 初めて取ったアカウントで、新しい投稿として扱う時間。これより前の投稿は読んだことにする */
const BASELINE_RECENT_MS = 48 * 60 * 60 * 1000;
/** 認証・権限・回数の上限で止まったあと、そのSNSを休ませる時間 */
const STOPPED_PAUSE_MS = 60 * 60 * 1000;

type PlatformSettings = {
  platform: SocialPlatform;
  callsPerHour: number;
  /** 1アカウントぶんの投稿を取るURL（トークンを含むので記録に出さない） */
  requestUrl: (username: string) => string;
  read: (body: unknown) => InstagramMedia[];
};

const env = (name: string) => process.env[name]?.trim() || null;

const baseUrl = (name: string, fallback: string) =>
  (env(name) ?? fallback).replace(/\/+$/u, "");

const callsPerHour = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
};

const instagramSettings = (): PlatformSettings | null => {
  const token = env("INSTAGRAM_GRAPH_TOKEN");
  const userId = env("INSTAGRAM_GRAPH_USER_ID");
  if (!token || !userId || !/^\d+$/u.test(userId)) return null;
  const base = baseUrl(
    "INSTAGRAM_GRAPH_BASE_URL",
    "https://graph.facebook.com",
  );
  return {
    platform: "instagram",
    callsPerHour: callsPerHour(
      "INSTAGRAM_GRAPH_CALLS_PER_HOUR",
      DEFAULT_CALLS_PER_HOUR,
    ),
    requestUrl: username => {
      const fields = `business_discovery.username(${username}){username,media.limit(${MEDIA_LIMIT}){id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp}}`;
      return `${base}/${userId}?${new URLSearchParams({ fields, access_token: token })}`;
    },
    read: readInstagramMedia,
  };
};

const facebookSettings = (): PlatformSettings | null => {
  const token = env("FACEBOOK_GRAPH_TOKEN");
  if (!token) return null;
  const base = baseUrl("FACEBOOK_GRAPH_BASE_URL", "https://graph.facebook.com");
  return {
    platform: "facebook",
    callsPerHour: callsPerHour(
      "FACEBOOK_GRAPH_CALLS_PER_HOUR",
      DEFAULT_CALLS_PER_HOUR,
    ),
    requestUrl: page =>
      `${base}/${encodeURIComponent(page)}/posts?${new URLSearchParams({
        fields:
          "id,message,permalink_url,created_time,status_type,full_picture",
        limit: String(MEDIA_LIMIT),
        access_token: token,
      })}`,
    read: readFacebookPosts,
  };
};

const threadsSettings = (): PlatformSettings | null => {
  const token = env("THREADS_GRAPH_TOKEN");
  if (!token) return null;
  const base = baseUrl("THREADS_GRAPH_BASE_URL", "https://graph.threads.com");
  return {
    platform: "threads",
    callsPerHour: callsPerHour(
      "THREADS_GRAPH_CALLS_PER_HOUR",
      DEFAULT_THREADS_CALLS_PER_HOUR,
    ),
    requestUrl: username =>
      `${base}/v1.0/profile_posts?${new URLSearchParams({
        username,
        fields:
          "id,text,permalink,timestamp,media_type,media_url,thumbnail_url",
        limit: String(MEDIA_LIMIT),
        access_token: token,
      })}`,
    read: readThreadsPosts,
  };
};

const configuredSettings = (): PlatformSettings[] =>
  [instagramSettings(), facebookSettings(), threadsSettings()].filter(
    (settings): settings is PlatformSettings => settings !== null,
  );

/** 設定（環境変数）のあるSNS */
export const configuredSocialPlatforms = (): SocialPlatform[] =>
  configuredSettings().map(settings => settings.platform);

export const isInstagramConfigured = (): boolean =>
  instagramSettings() !== null;

let fetching = false;
/** 認証・権限・回数の上限で止まったSNSを、次に取りに行ってよい時刻 */
const pausedUntil = new Map<SocialPlatform, number>();

/** 1回ぶんの取得。設定のあるSNSごとに、選んだアカウントを順に取り、新しい投稿を保存する */
export async function fetchSocialPostsDirect(
  now = new Date(),
): Promise<NewsWatchSocialResult> {
  const result: NewsWatchSocialResult = {
    configured: false,
    platforms: [],
    fetched: 0,
    newPosts: 0,
    failed: 0,
    stopped: null,
  };
  const all = configuredSettings();
  if (all.length === 0) return result;
  result.configured = true;
  result.platforms = all.map(settings => settings.platform);
  // 重ねて走らせない。同じDBを見る別のサーバー（本番と検証）とは DB の鍵で止める
  if (fetching) return result;
  fetching = true;
  try {
    await withPostgresAdvisoryLock(
      NEWS_WATCH_LOCK_NAMESPACE,
      NEWS_WATCH_SOCIAL_LOCK_KEY,
      async () => {
        const stopped: string[] = [];
        for (const settings of all) {
          if ((pausedUntil.get(settings.platform) ?? 0) > now.getTime())
            continue;
          const reason = await fetchPosts(settings, now, result);
          if (reason) stopped.push(`${settings.platform}: ${reason}`);
        }
        if (stopped.length > 0) result.stopped = stopped.join(" / ");
      },
    );
    return result;
  } finally {
    fetching = false;
  }
}

/** 1つのSNSぶんを取る。途中でやめたときは理由を返す */
async function fetchPosts(
  settings: PlatformSettings,
  now: Date,
  result: NewsWatchSocialResult,
): Promise<string | null> {
  const { platform } = settings;
  const [document, resorts, states, recentCalls] = await Promise.all([
    getDataDocumentDirect(SKI_RESORT_LINKS_DOCUMENT_KEY),
    prisma.skiResort.findMany({
      where: { isActive: true, mergedIntoId: null },
      select: { id: true },
    }),
    prisma.resortSocialAccount.findMany({ where: { platform } }),
    // この1時間に取ったアカウントの数（1アカウント1回）。どのサーバーが取っても数える
    prisma.resortSocialAccount.count({
      where: {
        platform,
        fetchedAt: { gt: new Date(now.getTime() - 60 * 60 * 1000) },
      },
    }),
  ]);
  const accounts = socialAccountsOf(
    platform,
    document?.content ?? null,
    new Set(resorts.map(resort => resort.id)),
  );
  const budget = Math.min(
    Math.max(
      1,
      Math.floor((settings.callsPerHour * SOCIAL_FETCH_INTERVAL_MINUTES) / 60),
    ),
    settings.callsPerHour - recentCalls,
  );
  if (budget <= 0) return "この1時間の回数を使い切った";
  const known = new Set(states.map(state => state.username));
  for (const account of pickInstagramAccounts(accounts, states, budget, now)) {
    let response: Response;
    let body: unknown = null;
    try {
      response = await fetch(settings.requestUrl(account.username), {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: "no-store",
      });
      body = await response.json().catch(() => null);
    } catch {
      // 通信の失敗は次の回にやり直す（トークンを含むURLは記録に出さない）
      result.failed += 1;
      await saveAccount(platform, account.username, now, {
        note: "通信できない",
      });
      continue;
    }
    result.fetched += 1;
    if (!response.ok) {
      const failure = classifyInstagramError(response.status, body);
      result.failed += 1;
      if (failure.action === "stop") {
        pausedUntil.set(platform, now.getTime() + STOPPED_PAUSE_MS);
        return failure.note;
      }
      await saveAccount(platform, account.username, now, {
        note: failure.note,
        skipUntil:
          failure.action === "skip"
            ? new Date(now.getTime() + SKIP_UNREADABLE_MS)
            : null,
      });
      continue;
    }
    const media = settings.read(body);
    const firstFetch = !known.has(account.username);
    const created = await prisma.resortSocialPost.createMany({
      data: media.flatMap(post =>
        account.resortIds.map(skiResortId => ({
          skiResortId,
          platform,
          username: account.username,
          postId: post.id,
          permalink: post.permalink,
          caption: post.caption,
          mediaType: post.mediaType,
          mediaUrl: post.mediaUrl,
          postedAt: post.postedAt,
          fetchedAt: now,
          // 初めて取ったアカウントの古い投稿は、新着として読まない
          consumedAt:
            firstFetch &&
            now.getTime() - post.postedAt.getTime() > BASELINE_RECENT_MS
              ? now
              : null,
        })),
      ),
      skipDuplicates: true,
    });
    result.newPosts += created.count;
    const latest = media.reduce<Date | null>(
      (max, post) =>
        max && max.getTime() >= post.postedAt.getTime() ? max : post.postedAt,
      null,
    );
    await saveAccount(platform, account.username, now, {
      note: null,
      skipUntil: null,
      ...(latest ? { lastPostedAt: latest } : {}),
    });
    if (instagramUsagePercent(response.headers) >= USAGE_STOP_PERCENT)
      return "使用量が上限に近い";
  }
  return null;
}

const saveAccount = (
  platform: SocialPlatform,
  username: string,
  now: Date,
  data: { note: string | null; skipUntil?: Date | null; lastPostedAt?: Date },
) =>
  prisma.resortSocialAccount.upsert({
    where: { platform_username: { platform, username } },
    create: { platform, username, fetchedAt: now, ...data },
    update: { fetchedAt: now, ...data },
  });
