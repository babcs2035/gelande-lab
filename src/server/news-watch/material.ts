// 一言ニュースの材料（クローラーのコメント・お知らせの項目・公式SNSの投稿）を、
// 前回見た中身と機械的に比べる決まり。DBに触れない関数だけを置く。
//
// 考え方
// - 比べるのは機械、読むのはAI。コメントとSNSの投稿は「営業に関わる新しい文があるか」を、
//   お知らせは「見たことのない項目があるか」だけを決める。
// - お知らせの題名は語で選ばない。「今週末について」「12/19(土)〜」のように、語の無い題名の
//   営業の告知があるので、新しい項目は全部AIへ渡し、載せるかはAIが中身を読んで決める。
// - 毎日書き直されるコメント（今日の日付・天気・積雪）で毎日AIを呼ばないよう、
//   行ごとの指紋を覚えておき、見たことのある行は新しい文に数えない。
// - 日付だけが変わった知らせ（延期先が 12/19 → 12/26）は新しい文として拾う。
//   そのため指紋から外す数字は、取得した日の日付・時刻・気温・積雪だけにする。
import { createHash } from "node:crypto";
import {
  isSocialPlatform,
  SOCIAL_PLATFORM_LABELS,
  type SocialPlatform,
} from "./socialPlatforms";

/** 前に見てからこの日数が空いたスキー場は、前回の記録を当てにせず全体を読み直す */
export const NEWS_WATCH_FIRST_LOOK_DAYS = 14;
/** 覚えておく指紋の数（古いものから捨てる） */
export const COMMENT_SEEN_KEYS_MAX = 600;
export const NEWS_SEEN_KEYS_MAX = 400;
/** 初めて見るスキー場で、AIへ渡すお知らせの項目の数（上から） */
export const FIRST_LOOK_NEWS_ITEMS = 5;
/** お知らせを初めて読めるようになったスキー場で、新しい項目として扱う日数 */
export const NEWS_BASELINE_RECENT_DAYS = 3;
/** 1件の変化に入れる項目の上限 */
export const CHANGE_ITEMS_MAX = 20;
/** SNSの投稿の本文として渡す長さ */
export const POST_TEXT_MAX = 3000;

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type WatchNewsItem = {
  title: string;
  url: string;
  date: string | null;
  /** SNSの投稿の本文（お知らせ一覧の項目には無い） */
  text?: string;
  /** 項目の出どころ。無ければクローラーのお知らせ一覧 */
  source?: SocialPlatform;
};

const toHalfWidth = (text: string): string =>
  text
    .replace(/[０-９Ａ-Ｚａ-ｚ]/gu, ch =>
      String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
    )
    .replace(/[／]/gu, "/")
    .replace(/[：]/gu, ":");

/** タグを外した文。スキル（brief.mjs）の plain と同じ結果にする */
export const plainText = (text: unknown): string =>
  String(text ?? "")
    // 画面に出ない部分（コメントアウトした古い告知、script・style）は文にしない
    .replace(/<!--[\s\S]*?-->/gu, "")
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/giu, "")
    .replace(
      /<br\s*\/?>|<\/(?:p|li|div|h[1-6]|tr|dt|dd|section|article)\s*>/giu,
      "\n",
    )
    .replace(/<[^>]+>/gu, "")
    .replace(/&nbsp;/gu, " ")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/&quot;/gu, '"')
    .replace(/&#0?39;/gu, "'")
    .replace(/&amp;/gu, "&")
    .replace(/[ \t]+/gu, " ")
    .replace(/\n\s*\n+/gu, "\n")
    .trim();

/** 日本時間の日付（YYYY-MM-DD） */
export const jstDay = (time: Date): string =>
  new Date(time.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);

const shortHash = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, 16);

const squash = (text: string): string =>
  toHalfWidth(text)
    .toLowerCase()
    .replace(/[\s　]+/gu, "")
    .replace(
      /[、。,.!！?？「」『』【】()（）［］[\]<>＜＞・:;~〜～ー\-―─*＊★☆◆◇■□●○♪※]/gu,
      "",
    );

/**
 * 取得した日の日付・曜日・時刻・気温・積雪の数字を外した形。
 * 「12月11日(木) 全コース滑走可」と翌日の「12月12日(金) 全コース滑走可」を同じ行とみなす。
 */
const withoutDailyNumbers = (line: string, day: string): string => {
  const month = Number(day.slice(5, 7));
  const date = Number(day.slice(8, 10));
  const year = day.slice(0, 4);
  return toHalfWidth(line)
    .replace(new RegExp(`${year}\\s*[年/.-]\\s*`, "gu"), "")
    .replace(new RegExp(`0?${month}\\s*月\\s*0?${date}\\s*日`, "gu"), "")
    .replace(
      new RegExp(`(?<!\\d)0?${month}\\s*[/.]\\s*0?${date}(?!\\d)`, "gu"),
      "",
    )
    .replace(new RegExp(`(?<![\\d月/.])0?${date}\\s*日`, "gu"), "")
    .replace(/[(（]\s*[月火水木金土日祝・]+\s*[)）]/gu, "")
    .replace(/[月火水木金土日]曜日?/gu, "")
    .replace(/\d{1,2}\s*:\s*\d{2}/gu, "")
    .replace(/\d{1,2}\s*時(\s*\d{1,2}\s*分)?/gu, "")
    .replace(
      /[-+−－]?\s*\d+(\.\d+)?\s*(cm|㎝|センチ|℃|度|°c|m\/s|メートル)/giu,
      "",
    )
    .replace(/本日|今日|現在/gu, "");
};

/**
 * 取得した日ではない日付が書いてある行か。
 * 「2026-2027年シーズン営業期間」の次の行「12月26日(土)から3月7日(日)」のように、
 * 営業の見出しのすぐ下に日付だけが並ぶ告知を、日付が変わったときに拾うために使う。
 */
const hasOtherDay = (line: string, day: string): boolean =>
  /\d{1,2}\s*月\s*\d{1,2}\s*日|(?<!\d)\d{1,2}\s*\/\s*\d{1,2}(?!\d)/u.test(
    withoutDailyNumbers(line, day),
  );

/** コメントを、比べる単位の行（改行・句点で区切った文）に分ける */
export const commentLines = (text: string): string[] =>
  plainText(text)
    .split(/\n|(?<=。)/u)
    .map(line => line.trim())
    .filter(line => squash(line).length >= 6);

/** 1行の指紋。そのままの形と、取得した日の数字を外した形の2つ */
export const commentLineKeys = (line: string, day: string): string[] => {
  const raw = shortHash(squash(line));
  const daily = shortHash(`d:${squash(withoutDailyNumbers(line, day))}`);
  return [raw, daily];
};

/**
 * 営業に関わる語。オープン・休止・再開・終了・延期・延長と、理由（雪不足・強風）、
 * 滑れる範囲（全面・一部・滑走可）を拾う。「営業時間」だけの行は拾わない。
 */
const OPERATION_PATTERN =
  /オープン|ｵｰﾌﾟﾝ|open(?!\s*\d)|opening|プレ営業|開業|開場|開設|開幕|初滑り|営業\s*(を|の|は|につ|に関|開始|終了|休止|再開|中止|延長|延期|期間|予定|日|いたし|致し|しま|でき|して)|休止|休業|運休|運行中止|運行\s*(予定|開始|再開|を開始)|運転\s*(開始|再開)|整い次第|最終日|ファイナル|ラストデー|クローズ|closed?(?![a-z])|再開|延期|延長|中止|見合わせ|見送|終了|滑走\s*(可|不可|でき|いただけ)|全面|全コース|一部(コース|ゲレンデ|エリア|滑走)|雪不足|積雪不足|融雪|強風|悪天候|荒天|臨時|ゲレンデ状況|オープン日/iu;

/** 営業時間・レストラン・レンタルなど、施設の営業だけを言う行 */
const FACILITY_ONLY_PATTERN =
  /^(?:(?!リフト|ゴンドラ|ロープウェイ|ゲレンデ|コース|スキー場|滑走|全面|シーズン).)*(レストラン|食堂|カフェ|売店|ショップ|レンタル|スクール|託児|温泉|ホテル|宿泊|駐車場|シャトルバス)(?:(?!リフト|ゴンドラ|ロープウェイ|ゲレンデ|コース|スキー場|滑走|全面|シーズン).)*$/u;

export const isOperationText = (text: string): boolean => {
  const value = toHalfWidth(text);
  return OPERATION_PATTERN.test(value) && !FACILITY_ONLY_PATTERN.test(value);
};

/**
 * お知らせの題名で、一言ニュースの材料になりそうだと題名だけで分かるもの（営業・料金・割引・積雪）。
 * 変化にするかは決めない（新しい項目は全部変化にする）。
 * 待っている変化の項目が上限を超えたときに、どれを先に残すかにだけ使う。
 */
const NEWS_TITLE_PATTERN =
  /リフト|ゴンドラ|ロープウェイ|ゲレンデ|コース|スキー場|滑走|積雪|降雪|初雪|料金|リフト券|割引|無料|半額|早割|前売|シーズン券|ナイター|早朝|パーク|圧雪|造雪|人工雪|スノーマシン|お知らせ|重要|お詫び/iu;

export const isNewsWorthyTitle = (title: string): boolean =>
  isOperationText(title) || NEWS_TITLE_PATTERN.test(toHalfWidth(title));

export type CommentDiff = {
  /** 前回と文が同じ（比べる必要が無い） */
  unchanged: boolean;
  /** 見たことのない行 */
  addedLines: string[];
  /** そのうち営業に関わる行 */
  relevantLines: string[];
  /** 今回の行をすべて見たことにした指紋（新しい順、上限まで） */
  seenKeys: string[];
};

const mergeKeys = (
  fresh: readonly string[],
  previous: readonly string[],
  max: number,
): string[] => [...new Set([...fresh, ...previous])].slice(0, max);

/**
 * コメントを前回と比べる。
 * 行は、そのままの指紋か、取得した日の数字を外した指紋のどちらかが前にあれば「見たことがある」。
 */
export function diffComment({
  previousText,
  previousKeys,
  comment,
  observedAt,
}: {
  previousText: string | null;
  previousKeys: readonly string[];
  comment: string;
  observedAt: Date;
}): CommentDiff {
  const text = plainText(comment);
  const day = jstDay(observedAt);
  const seen = new Set(previousKeys);
  const freshKeys: string[] = [];
  const addedLines: string[] = [];
  const relevantLines: string[] = [];
  let heading = false;
  for (const line of commentLines(text)) {
    const keys = commentLineKeys(line, day);
    const operation = isOperationText(line);
    if (!keys.some(key => seen.has(key))) {
      addedLines.push(line);
      if (operation || (heading && hasOtherDay(line, day)))
        relevantLines.push(line);
    }
    freshKeys.push(...keys);
    heading = operation;
  }
  return {
    unchanged: previousText !== null && previousText === text,
    addedLines,
    relevantLines,
    seenKeys: mergeKeys(freshKeys, previousKeys, COMMENT_SEEN_KEYS_MAX),
  };
}

/** お知らせの項目の指紋。同じURLでも題名が変わったら別の項目にする */
export const newsItemKey = (item: Pick<WatchNewsItem, "title" | "url">) =>
  shortHash(`${item.url.replace(/#.*$/u, "")}|${squash(item.title)}`);

export type NewsDiff = {
  /** 見たことのない項目（一覧の並びのまま）。題名の語では選ばず、全部を変化にする */
  newItems: WatchNewsItem[];
  seenKeys: string[];
};

const isRecentDay = (date: string | null, today: string, days: number) => {
  if (!date) return false;
  const diff =
    Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(diff) && diff <= days * DAY_MS && diff >= -DAY_MS;
};

/**
 * お知らせの項目を前回と比べる。
 * baseline（このスキー場のお知らせを初めて読めた）ときは、並んでいる項目を見たことにし、
 * 日付がここ数日の項目だけを新しい項目として返す（一覧の全部を新着にしない）。
 */
export function diffNewsItems({
  previousKeys,
  items,
  baseline,
  observedAt,
}: {
  previousKeys: readonly string[];
  items: readonly WatchNewsItem[];
  baseline: boolean;
  observedAt: Date;
}): NewsDiff {
  const seen = new Set(previousKeys);
  const today = jstDay(observedAt);
  const freshKeys: string[] = [];
  const newItems: WatchNewsItem[] = [];
  for (const item of items) {
    const key = newsItemKey(item);
    freshKeys.push(key);
    if (seen.has(key)) continue;
    if (baseline && !isRecentDay(item.date, today, NEWS_BASELINE_RECENT_DAYS))
      continue;
    newItems.push({ title: item.title, url: item.url, date: item.date });
  }
  return {
    newItems,
    seenKeys: mergeKeys(freshKeys, previousKeys, NEWS_SEEN_KEYS_MAX),
  };
}

/** クローラーが保存したお知らせ（[{title,url,date}]）を読む。形が違う行は捨てる */
export const readNewsItems = (data: unknown): WatchNewsItem[] =>
  Array.isArray(data)
    ? data.flatMap(item =>
        item &&
        typeof item === "object" &&
        typeof item.title === "string" &&
        typeof item.url === "string"
          ? [
              {
                title: item.title.trim(),
                url: item.url,
                date:
                  typeof item.date === "string" &&
                  /^\d{4}-\d{2}-\d{2}$/u.test(item.date)
                    ? item.date
                    : null,
              },
            ]
          : [],
      )
    : [];

/** クローラーが保存したコメント（{value}）を読む */
export const readCommentValue = (data: unknown): string | null => {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const value = (data as { value?: unknown }).value;
  return typeof value === "string" && value.trim() !== "" ? value : null;
};

/** SNSの投稿を、お知らせの項目と同じ形にする。題名は本文の最初の行 */
export const socialPostItem = (post: {
  permalink: string;
  caption: string | null;
  postedAt: Date;
  /** どのSNSの投稿か。知らない値・無いときは Instagram として扱う */
  platform?: string;
}): WatchNewsItem => {
  const source = isSocialPlatform(post.platform) ? post.platform : "instagram";
  const caption = (post.caption ?? "").trim();
  const firstLine =
    caption
      .split("\n")
      .map(line => line.trim())
      .find(line => line !== "") ?? "";
  return {
    title: firstLine.slice(0, 80) || `${SOCIAL_PLATFORM_LABELS[source]}の投稿`,
    url: post.permalink,
    date: jstDay(post.postedAt),
    text: caption.slice(0, POST_TEXT_MAX),
    source,
  };
};

/** SNSの投稿の本文が営業に関わるか */
export const isOperationPost = (caption: string | null): boolean =>
  (caption ?? "")
    .split("\n")
    // ハッシュタグだけの行（#オープン #スキー場）は数えない
    .filter(line => !/^\s*([#＃]\S+\s*)+$/u.test(line))
    .some(isOperationText);

/** 前に見てから間が空いたか（記録が無いときも true） */
export const isFirstLook = (
  seenAts: readonly (Date | null | undefined)[],
  now: Date,
): boolean => {
  const latest = Math.max(
    ...seenAts.map(time => (time ? time.getTime() : Number.NEGATIVE_INFINITY)),
  );
  return (
    !Number.isFinite(latest) ||
    now.getTime() - latest > NEWS_WATCH_FIRST_LOOK_DAYS * DAY_MS
  );
};

/** 待っている変化に、新しく見つけた項目を足す（同じURL・題名は足さない） */
export const mergeChangeItems = (
  current: readonly WatchNewsItem[],
  added: readonly WatchNewsItem[],
): WatchNewsItem[] => {
  const keys = new Set(current.map(newsItemKey));
  const merged = [...current];
  for (const item of added) {
    const key = newsItemKey(item);
    if (keys.has(key)) continue;
    keys.add(key);
    merged.push(item);
  }
  // 上限を超えたら、題名に営業・料金・積雪の語が無い項目を古い方から外し、
  // それでも超えるなら語のある項目も古い方から外す
  let over = merged.length - CHANGE_ITEMS_MAX;
  if (over <= 0) return merged;
  const dropped = new Set<number>();
  for (const worthy of [false, true]) {
    for (let index = 0; index < merged.length && over > 0; index++) {
      if (dropped.has(index)) continue;
      if (isNewsWorthyTitle(merged[index].title) !== worthy) continue;
      dropped.add(index);
      over -= 1;
    }
  }
  return merged.filter((_, index) => !dropped.has(index));
};

/** DBに入っている newItems を読む */
export const readChangeItems = (data: unknown): WatchNewsItem[] =>
  Array.isArray(data)
    ? data.flatMap(item => {
        if (!item || typeof item !== "object") return [];
        const base = readNewsItems([item])[0];
        if (!base) return [];
        const extra = item as { text?: unknown; source?: unknown };
        return [
          {
            ...base,
            ...(typeof extra.text === "string" ? { text: extra.text } : {}),
            ...(isSocialPlatform(extra.source) ? { source: extra.source } : {}),
          },
        ];
      })
    : [];
