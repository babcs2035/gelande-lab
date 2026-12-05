const X_HOSTS = new Set([
  "x.com",
  "www.x.com",
  "mobile.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
]);

/** アカウントではない X のページ（x.com/search など） */
const RESERVED_PATHS = new Set([
  "i",
  "intent",
  "search",
  "home",
  "hashtag",
  "share",
  "explore",
  "settings",
]);

const HANDLE_PATTERN = /^[A-Za-z0-9_]{1,15}$/u;

/** X のプロフィール URL からユーザー名を取り出す。アカウントの URL でなければ null */
export const xHandleFromUrl = (url: string): string | null => {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!X_HOSTS.has(parsed.hostname.toLowerCase())) return null;
  const handle = parsed.pathname
    .split("/")
    .filter(Boolean)[0]
    ?.replace(/^@/u, "");
  if (!handle || !HANDLE_PATTERN.test(handle)) return null;
  if (RESERVED_PATHS.has(handle.toLowerCase())) return null;
  return handle;
};

/** 同じアカウント（大文字小文字違いを含む）を 1 つにまとめ、最初に出た順で返す */
export const uniqueXHandles = (urls: readonly string[]): string[] => {
  const seen = new Set<string>();
  const handles: string[] = [];
  for (const url of urls) {
    const handle = xHandleFromUrl(url);
    if (!handle || seen.has(handle.toLowerCase())) continue;
    seen.add(handle.toLowerCase());
    handles.push(handle);
  }
  return handles;
};

/**
 * 複数アカウントの投稿を新しい順に並べる X の検索 URL。
 * 利用者への返信は除き、スキー場自身の投稿だけにする。
 */
export const xTimelineUrl = (handles: readonly string[]): string | null => {
  if (handles.length === 0) return null;
  const query = `(${handles.map(handle => `from:${handle}`).join(" OR ")}) -filter:replies`;
  const params = new URLSearchParams({
    q: query,
    f: "live",
    src: "typed_query",
  });
  return `https://x.com/search?${params.toString()}`;
};
