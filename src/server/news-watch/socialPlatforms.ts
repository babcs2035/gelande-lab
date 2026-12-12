// 公式SNS（Instagram・Facebook・Threads）ごとの、アカウントの見分け方と応答の読み方。
// DBにも外部にも触れない関数だけを置く。

import {
  type InstagramAccount,
  type InstagramMedia,
  instagramAccountsFromLinks,
  socialAccountsFromLinks,
} from "./instagramAccounts";

export const SOCIAL_PLATFORMS = ["instagram", "facebook", "threads"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const SOCIAL_PLATFORM_LABELS: Record<SocialPlatform, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  threads: "Threads",
};

export const isSocialPlatform = (value: unknown): value is SocialPlatform =>
  SOCIAL_PLATFORMS.includes(value as SocialPlatform);

/** ページの名前でないパス（投稿・動画・グループ・共有のリンクなど） */
const FACEBOOK_RESERVED_SEGMENTS = new Set([
  "groups",
  "events",
  "watch",
  "share",
  "sharer",
  "sharer.php",
  "photo",
  "photo.php",
  "photos",
  "video.php",
  "videos",
  "reel",
  "story.php",
  "permalink.php",
  "hashtag",
  "login",
  "login.php",
  "dialog",
  "plugins",
  "marketplace",
  "gaming",
  "help",
  "policies",
  "privacy",
  "home.php",
]);

/**
 * FacebookページのURLから、Graph API で指せる名前（ページのユーザー名か数字のID）を取り出す。
 * ページでなければ null。
 * - https://www.facebook.com/rusutsu.resort → rusutsu.resort
 * - https://www.facebook.com/1091466097710703 → 1091466097710703
 * - https://www.facebook.com/profile.php?id=100064… → 100064…
 * - https://www.facebook.com/people/名前/100064…/ ・ /pages/名前/1234…/ ・ /p/名前-100064…/ → 数字のID
 */
export const facebookPageOf = (url: string): string | null => {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)(facebook|fb)\.com$/iu.test(parsed.hostname)) return null;
  let segments: string[];
  try {
    segments = parsed.pathname
      .split("/")
      .filter(Boolean)
      .map(segment => decodeURIComponent(segment));
  } catch {
    return null;
  }
  const [first, second, third] = segments;
  if (!first) return null;
  const head = first.toLowerCase();
  if (head === "profile.php") {
    const id = parsed.searchParams.get("id");
    return id && /^\d{5,}$/u.test(id) ? id : null;
  }
  if (head === "people" || head === "pages")
    return third && /^\d{5,}$/u.test(third) ? third : null;
  if (head === "p") {
    const id = second?.match(/(\d{8,})$/u)?.[1];
    return id ?? null;
  }
  if (head === "pg") return second ? facebookName(second) : null;
  if (FACEBOOK_RESERVED_SEGMENTS.has(head)) return null;
  return facebookName(first);
};

const facebookName = (segment: string): string | null => {
  // 「名前-1234567890」の形（古いページのURL）は、末尾の数字がID
  const trailingId = segment.match(/-(\d{8,})$/u)?.[1];
  if (trailingId) return trailingId;
  return /^[A-Za-z0-9.]{1,80}$/u.test(segment) ? segment.toLowerCase() : null;
};

/** ThreadsのプロフィールのURL（threads.com・threads.net の /@名前）からユーザー名を取り出す */
export const threadsUsernameOf = (url: string): string | null => {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)threads\.(com|net)$/iu.test(parsed.hostname)) return null;
  const [first, second] = parsed.pathname.split("/").filter(Boolean);
  // 個別の投稿（/@名前/post/…）はプロフィールではない
  if (!first?.startsWith("@") || second) return null;
  const username = first.slice(1).toLowerCase();
  return /^[a-z0-9._]{1,30}$/u.test(username) ? username : null;
};

/** リンク文書から、SNSごとの見回るアカウントを作る */
export const socialAccountsOf = (
  platform: SocialPlatform,
  content: unknown,
  activeResortIds: ReadonlySet<string>,
): InstagramAccount[] => {
  if (platform === "instagram")
    return instagramAccountsFromLinks(content, activeResortIds);
  return platform === "facebook"
    ? socialAccountsFromLinks(
        content,
        activeResortIds,
        "facebookUrls",
        facebookPageOf,
      )
    : socialAccountsFromLinks(
        content,
        activeResortIds,
        "threadsUrls",
        threadsUsernameOf,
      );
};

const postTime = (value: unknown): Date | null => {
  // 「+0000」を「+00:00」にしてから読む（Graph API の時刻の形）
  const time = new Date(
    String(value ?? "").replace(/([+-]\d{2})(\d{2})$/u, "$1:$2"),
  );
  return Number.isNaN(time.getTime()) ? null : time;
};

const entriesOf = (body: unknown): Record<string, unknown>[] => {
  const data = (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  return data.filter(
    (entry): entry is Record<string, unknown> =>
      Boolean(entry) && typeof entry === "object",
  );
};

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

/**
 * Facebookページの投稿（/{page}/posts）の応答から投稿を読む。形が違う行は捨てる。
 * 本文は message。シェアだけの投稿など本文の無いものは、本文なしで入る（営業の語が無いので変化にならない）。
 */
export function readFacebookPosts(body: unknown): InstagramMedia[] {
  return entriesOf(body).flatMap(post => {
    const postedAt = postTime(post.created_time);
    if (
      typeof post.id !== "string" ||
      typeof post.permalink_url !== "string" ||
      !postedAt
    )
      return [];
    return [
      {
        id: post.id,
        permalink: post.permalink_url,
        caption: text(post.message),
        mediaType: text(post.status_type),
        mediaUrl: text(post.full_picture),
        postedAt,
      },
    ];
  });
}

/** Threadsのプロフィールの投稿（/profile_posts）の応答から投稿を読む。形が違う行は捨てる */
export function readThreadsPosts(body: unknown): InstagramMedia[] {
  return entriesOf(body).flatMap(post => {
    const postedAt = postTime(post.timestamp);
    if (
      typeof post.id !== "string" ||
      typeof post.permalink !== "string" ||
      !postedAt
    )
      return [];
    return [
      {
        id: post.id,
        permalink: post.permalink,
        caption: text(post.text),
        mediaType: text(post.media_type),
        mediaUrl: text(post.media_url) ?? text(post.thumbnail_url),
        postedAt,
      },
    ];
  });
}
