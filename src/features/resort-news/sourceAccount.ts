// 出典のURLから，スキー場を見分ける鍵を作る（XやInstagramのアカウント，公式サイトのホスト）．

const SOCIAL_HOSTS: Record<string, string> = {
  "x.com": "x",
  "twitter.com": "x",
  "instagram.com": "instagram",
  "facebook.com": "facebook",
  "threads.com": "threads",
  "threads.net": "threads",
};
/** アカウント名ではないパス（投稿の検索・個別の投稿など） */
const RESERVED_SEGMENTS = new Set([
  "",
  "i",
  "p",
  "reel",
  "reels",
  "stories",
  "explore",
  "search",
  "hashtag",
  "home",
  "intent",
  "share",
  "sharer",
  "profile.php",
]);

const hostOf = (url: URL) =>
  url.hostname.toLowerCase().replace(/^(?:www|mobile|m)\./u, "");

/**
 * URLを鍵にする．SNSは「x:アカウント名」，それ以外は「site:ホスト名」．
 * http・https 以外や，アカウント名の無いSNSのURLは null．
 */
export const sourceAccountKey = (rawUrl: string): string | null => {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol)) return null;
  const host = hostOf(url);
  const social = SOCIAL_HOSTS[host];
  if (!social) return host ? `site:${host}` : null;
  const account = (url.pathname.split("/")[1] ?? "")
    .replace(/^@/u, "")
    .toLowerCase();
  return RESERVED_SEGMENTS.has(account) ? null : `${social}:${account}`;
};

/**
 * 鍵からスキー場を引く表を作る．同じ鍵を複数のスキー場が持つとき
 * （運営会社のサイトを共有しているなど）は，どこか決められないので外す．
 */
export const buildSourceAccountIndex = (
  resorts: readonly { id: string; sourceKeys: readonly string[] }[],
): Map<string, string> => {
  const owners = new Map<string, string | null>();
  for (const resort of resorts)
    for (const key of new Set(resort.sourceKeys))
      owners.set(key, owners.has(key) ? null : resort.id);
  return new Map(
    [...owners].flatMap(([key, id]) => (id ? [[key, id] as const] : [])),
  );
};
