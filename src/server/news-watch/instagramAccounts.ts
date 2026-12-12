// 公式Instagramのアカウントの一覧を、リンク文書（SkiResortLinks.json）から作る決まりと、
// 取りに行く順番の決まり。DBにも外部にも触れない関数だけを置く。

export type InstagramAccount = {
  username: string;
  /** このアカウントを公式として登録しているスキー場（共通アカウントは複数） */
  resortIds: string[];
};

/**
 * 見回りに入れない登録。スクール・レンタル店・観光協会・自治体のアカウントは、
 * スキー場の営業と関係のない「オープン」「休止」を多く書くので読まない。
 */
const EXCLUDED_DESCRIPTION =
  /スクール|学校|レンタル|ショップ|観光|町公式|市公式|村公式|協力隊|スポーツクラブ|事業団|共通アカウント|trip/iu;

/** プロフィールのURLでないもの（投稿・リール・検索） */
const RESERVED_SEGMENTS = new Set([
  "p",
  "reel",
  "reels",
  "explore",
  "stories",
  "tv",
  "accounts",
]);

/** プロフィールのURLからユーザー名を取り出す。プロフィールでなければ null */
export const instagramUsernameOf = (url: string): string | null => {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)instagram\.com$/iu.test(parsed.hostname)) return null;
  const [first] = parsed.pathname.split("/").filter(Boolean);
  if (!first || RESERVED_SEGMENTS.has(first.toLowerCase())) return null;
  const username = first.replace(/^@/u, "").toLowerCase();
  return /^[a-z0-9._]{1,30}$/u.test(username) ? username : null;
};

/** リンク文書（スキー場ID → { instagramUrls: [{ url, description }] }）から、見回るアカウントを作る */
export function instagramAccountsFromLinks(
  content: unknown,
  activeResortIds: ReadonlySet<string>,
): InstagramAccount[] {
  return socialAccountsFromLinks(
    content,
    activeResortIds,
    "instagramUrls",
    instagramUsernameOf,
  );
}

/**
 * リンク文書の指定した欄（instagramUrls・facebookUrls・threadsUrls）から、見回るアカウントを作る。
 * usernameOf は、プロフィールのURLからAPIで指す名前を取り出す（プロフィールでなければ null）。
 */
export function socialAccountsFromLinks(
  content: unknown,
  activeResortIds: ReadonlySet<string>,
  field: string,
  usernameOf: (url: string) => string | null,
): InstagramAccount[] {
  if (!content || typeof content !== "object" || Array.isArray(content))
    return [];
  const byUsername = new Map<string, Set<string>>();
  for (const [resortId, links] of Object.entries(content)) {
    if (!activeResortIds.has(resortId)) continue;
    const urls = (links as Record<string, unknown> | null)?.[field];
    if (!Array.isArray(urls)) continue;
    for (const entry of urls) {
      const url =
        typeof entry === "string" ? entry : (entry as { url?: unknown })?.url;
      const description =
        typeof entry === "string"
          ? ""
          : String((entry as { description?: unknown })?.description ?? "");
      if (typeof url !== "string" || EXCLUDED_DESCRIPTION.test(description))
        continue;
      const username = usernameOf(url);
      if (!username) continue;
      const resorts = byUsername.get(username) ?? new Set<string>();
      resorts.add(resortId);
      byUsername.set(username, resorts);
    }
  }
  return [...byUsername]
    .map(([username, resorts]) => ({
      username,
      resortIds: [...resorts].sort(),
    }))
    .sort((a, b) => a.username.localeCompare(b.username));
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * 次に取りに行くまでの間隔。よく投稿するアカウントほど短くする
 * （取得は1時間あたりの回数に上限があるので、全部を同じ間隔では回せない）。
 */
export const instagramFetchIntervalMs = (
  lastPostedAt: Date | null,
  now: Date,
): number => {
  if (!lastPostedAt) return 6 * HOUR_MS;
  const age = now.getTime() - lastPostedAt.getTime();
  if (age <= 3 * DAY_MS) return HOUR_MS;
  if (age <= 30 * DAY_MS) return 3 * HOUR_MS;
  return 12 * HOUR_MS;
};

export type InstagramAccountState = {
  username: string;
  fetchedAt: Date;
  lastPostedAt: Date | null;
  skipUntil: Date | null;
};

/**
 * 今回取りに行くアカウントを選ぶ。まだ取っていないアカウントが先、
 * あとは「間隔に対してどれだけ待たせているか」が大きい順。間隔に達していないものは選ばない。
 */
export function pickInstagramAccounts<Account extends InstagramAccount>(
  accounts: readonly Account[],
  states: readonly InstagramAccountState[],
  budget: number,
  now: Date,
): Account[] {
  const stateOf = new Map(states.map(state => [state.username, state]));
  const scored: { account: Account; score: number }[] = [];
  for (const account of accounts) {
    const state = stateOf.get(account.username);
    if (!state) {
      scored.push({ account, score: Number.POSITIVE_INFINITY });
      continue;
    }
    if (state.skipUntil && state.skipUntil.getTime() > now.getTime()) continue;
    const score =
      (now.getTime() - state.fetchedAt.getTime()) /
      instagramFetchIntervalMs(state.lastPostedAt, now);
    if (score >= 1) scored.push({ account, score });
  }
  return scored
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.account.username.localeCompare(b.account.username),
    )
    .slice(0, Math.max(0, budget))
    .map(entry => entry.account);
}

export type InstagramMedia = {
  id: string;
  permalink: string;
  caption: string | null;
  mediaType: string | null;
  mediaUrl: string | null;
  postedAt: Date;
};

/** Business Discovery の応答から投稿を読む。形が違う行は捨てる */
export function readInstagramMedia(body: unknown): InstagramMedia[] {
  const data = (
    body as { business_discovery?: { media?: { data?: unknown } } } | null
  )?.business_discovery?.media?.data;
  if (!Array.isArray(data)) return [];
  return data.flatMap(entry => {
    if (!entry || typeof entry !== "object") return [];
    const media = entry as Record<string, unknown>;
    if (typeof media.id !== "string" || typeof media.permalink !== "string")
      return [];
    const postedAt = new Date(
      String(media.timestamp ?? "").replace(/([+-]\d{2})(\d{2})$/u, "$1:$2"),
    );
    if (Number.isNaN(postedAt.getTime())) return [];
    return [
      {
        id: media.id,
        permalink: media.permalink,
        caption: typeof media.caption === "string" ? media.caption : null,
        mediaType:
          typeof media.media_type === "string" ? media.media_type : null,
        mediaUrl:
          typeof media.media_url === "string"
            ? media.media_url
            : typeof media.thumbnail_url === "string"
              ? media.thumbnail_url
              : null,
        postedAt,
      },
    ];
  });
}

export type InstagramFailure = {
  /** stop: 今回の取得をやめる（回数の上限・認証・権限） / skip: このアカウントをしばらく外す / retry: 次の回にもう一度 */
  action: "stop" | "skip" | "retry";
  note: string;
};

/** Graph API のエラーを、次にどうするかに分ける */
export function classifyInstagramError(
  status: number,
  body: unknown,
): InstagramFailure {
  const error = (body as { error?: Record<string, unknown> } | null)?.error;
  const code = typeof error?.code === "number" ? error.code : null;
  const subcode =
    typeof error?.error_subcode === "number" ? error.error_subcode : null;
  const message = String(error?.message ?? `HTTP ${status}`).slice(0, 200);
  const note = `${code ?? status}${subcode ? `/${subcode}` : ""}: ${message}`;
  if (code !== null && [4, 17, 32, 613, 80002].includes(code))
    return { action: "stop", note: `回数の上限 ${note}` };
  if (code === 190 || status === 401)
    return { action: "stop", note: `認証 ${note}` };
  if (code === 10 || (code !== null && code >= 200 && code <= 299))
    return { action: "stop", note: `権限 ${note}` };
  // ユーザーが見つからない・プロアカウントでない・非公開
  if (code === 110 || code === 24 || subcode === 2207013 || code === 100)
    return { action: "skip", note };
  return { action: "retry", note };
}

/** 応答の使用量のヘッダー（x-app-usage、x-business-use-case-usage）で、いちばん高い割合 */
export function instagramUsagePercent(headers: Headers): number {
  let max = 0;
  const scan = (value: unknown) => {
    if (typeof value === "number") max = Math.max(max, value);
    else if (Array.isArray(value)) value.forEach(scan);
    else if (value && typeof value === "object")
      for (const [key, inner] of Object.entries(value))
        if (
          typeof inner !== "number" ||
          /call_count|total_time|total_cputime/u.test(key)
        )
          scan(inner);
  };
  for (const name of ["x-app-usage", "x-business-use-case-usage"]) {
    const raw = headers.get(name);
    if (!raw) continue;
    try {
      scan(JSON.parse(raw));
    } catch {
      // 読めないヘッダーは無視する
    }
  }
  return max;
}
