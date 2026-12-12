// スキー場の一言ニュース（オープン決定・営業休止など）の種類と、一言・期限・並びの決まり．
// 画面・管理画面・サーバーが同じ定義を使う．

export const RESORT_NEWS_REASONS = [
  "snow_shortage",
  "rain",
  "warm",
  "wind",
  "equipment",
] as const;
export type ResortNewsReason = (typeof RESORT_NEWS_REASONS)[number];

export const RESORT_NEWS_REASON_LABELS: Record<ResortNewsReason, string> = {
  snow_shortage: "雪不足",
  rain: "雨",
  warm: "高温",
  wind: "強風",
  equipment: "設備",
};

/** 色分け。stop=休止・延期，warn=一部の制限・料金，good=開く・広がる，plain=予定・終了 */
export type ResortNewsTone = "stop" | "warn" | "good" | "plain";

type KindDefinition = {
  label: string;
  tone: ResortNewsTone;
  /** 同じ系列の新しい投稿が入ると，古い投稿を掲載から外す */
  series: "opening" | "operation" | "area" | "closing" | null;
  /** 日付の意味（入力欄の名前）．null は日付を使わない */
  dateLabel: string | null;
  dateRequired: boolean;
  /** 書かないと一言が成り立たない種類の，内容を書く欄の名前．null は日付と理由だけで一言を作る */
  detailLabel: string | null;
  /** 理由を選べるか */
  hasReason: boolean;
  /**
   * 表示をやめる時期．date は日付の日の終わりまで（日付が無ければ投稿から days 日），
   * after は日付（無ければ投稿）から days 日．
   */
  expiry: { until: "date" | "after"; days: number };
  /** 日付と補足から一言の本体を作る．day は「12/11」の形 */
  text: (day: string | null, detail: string) => string;
};

const withDetail = (base: string, detail: string) =>
  detail ? `${base} ${detail}` : base;

/** 並びは一覧での優先順（上ほど先に出す） */
const KIND_DEFINITIONS = {
  suspended: {
    label: "営業休止",
    tone: "stop",
    series: "operation",
    dateLabel: "いつまで",
    dateRequired: false,
    detailLabel: null,
    hasReason: true,
    expiry: { until: "date", days: 14 },
    text: (day, detail) => withDetail(day ? `${day} まで` : "当面の間", detail),
  },
  open_delayed: {
    label: "オープン延期",
    tone: "stop",
    series: "opening",
    dateLabel: "延期先の日",
    dateRequired: false,
    detailLabel: null,
    hasReason: true,
    expiry: { until: "date", days: 30 },
    text: (day, detail) =>
      withDetail(day ? `${day} へ延期` : "日程未定", detail),
  },
  area_closed: {
    label: "一部閉鎖",
    tone: "warn",
    series: "area",
    dateLabel: "いつまで",
    dateRequired: false,
    detailLabel: "閉鎖する場所",
    hasReason: true,
    expiry: { until: "date", days: 7 },
    text: (day, detail) => (day ? `${detail} ${day} まで` : detail),
  },
  open_confirmed: {
    label: "オープン決定",
    tone: "good",
    series: "opening",
    dateLabel: "オープン日",
    dateRequired: true,
    detailLabel: null,
    hasReason: false,
    expiry: { until: "date", days: 14 },
    text: (day, detail) => withDetail(`${day} にオープン`, detail),
  },
  opened: {
    label: "オープン",
    tone: "good",
    series: "opening",
    dateLabel: "オープンした日",
    dateRequired: false,
    detailLabel: null,
    hasReason: false,
    expiry: { until: "after", days: 3 },
    text: (day, detail) =>
      withDetail(day ? `${day} 今季の営業開始` : "今季の営業開始", detail),
  },
  resumed: {
    label: "営業再開",
    tone: "good",
    series: "operation",
    dateLabel: "再開の日",
    dateRequired: false,
    detailLabel: null,
    hasReason: false,
    expiry: { until: "after", days: 2 },
    text: (day, detail) =>
      withDetail(day ? `${day} から再開` : "営業を再開", detail),
  },
  area_expanded: {
    label: "エリア拡大",
    tone: "good",
    series: "area",
    dateLabel: null,
    dateRequired: false,
    detailLabel: "広がった内容",
    hasReason: false,
    expiry: { until: "after", days: 2 },
    text: (_day, detail) => detail,
  },
  close_extended: {
    label: "営業延長",
    tone: "good",
    series: "closing",
    dateLabel: "新しい最終日",
    dateRequired: true,
    detailLabel: null,
    hasReason: false,
    expiry: { until: "date", days: 30 },
    text: (day, detail) => withDetail(`${day} まで延長`, detail),
  },
  closed: {
    label: "今季終了",
    tone: "plain",
    series: "closing",
    dateLabel: "最終日",
    dateRequired: false,
    detailLabel: null,
    hasReason: true,
    expiry: { until: "after", days: 14 },
    text: (day, detail) =>
      withDetail(day ? `${day} で今季の営業終了` : "今季の営業終了", detail),
  },
  close_planned: {
    label: "終了予定",
    tone: "plain",
    series: "closing",
    dateLabel: "最終日",
    dateRequired: true,
    detailLabel: null,
    hasReason: true,
    expiry: { until: "date", days: 60 },
    text: (day, detail) => withDetail(`${day} まで`, detail),
  },
  price: {
    label: "料金・割引",
    tone: "warn",
    series: null,
    dateLabel: "対象の日",
    dateRequired: false,
    detailLabel: "内容",
    hasReason: false,
    expiry: { until: "date", days: 7 },
    text: (day, detail) => (day ? `${day} ${detail}` : detail),
  },
  notice: {
    label: "お知らせ",
    tone: "plain",
    series: null,
    dateLabel: null,
    dateRequired: false,
    detailLabel: "内容",
    hasReason: false,
    expiry: { until: "after", days: 3 },
    text: (_day, detail) => detail,
  },
  open_planned: {
    label: "オープン予定",
    tone: "plain",
    series: "opening",
    dateLabel: "オープン予定日",
    dateRequired: true,
    detailLabel: null,
    hasReason: false,
    expiry: { until: "date", days: 60 },
    text: (day, detail) => withDetail(`${day} 予定`, detail),
  },
} as const satisfies Record<string, KindDefinition>;

export type ResortNewsKind = keyof typeof KIND_DEFINITIONS;

/** 一覧での優先順に並んだ種類 */
export const RESORT_NEWS_KINDS = Object.keys(
  KIND_DEFINITIONS,
) as ResortNewsKind[];

/** 管理画面で選ぶ順（シーズンの流れの順） */
export const RESORT_NEWS_KIND_INPUT_ORDER: readonly ResortNewsKind[] = [
  "open_planned",
  "open_confirmed",
  "open_delayed",
  "opened",
  "suspended",
  "resumed",
  "area_expanded",
  "area_closed",
  "close_extended",
  "close_planned",
  "closed",
  "price",
  "notice",
];

export const isResortNewsKind = (value: string): value is ResortNewsKind =>
  Object.hasOwn(KIND_DEFINITIONS, value);

export const resortNewsKindOf = (kind: ResortNewsKind): KindDefinition =>
  KIND_DEFINITIONS[kind];

export const RESORT_NEWS_TEXT_MAX = 40;
export const RESORT_NEWS_BODY_MAX = 200;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/u;
const DAY_MS = 24 * 60 * 60 * 1000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** YYYY-MM-DD として実在する日付か */
export const isResortNewsDate = (value: string): boolean => {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const date = new Date(`${value}T00:00:00+09:00`);
  return (
    !Number.isNaN(date.getTime()) &&
    new Date(date.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10) ===
      value
  );
};

/** 「2026-12-11」を「12/11」にする */
export const formatResortNewsDay = (date: string): string => {
  const match = DATE_PATTERN.exec(date);
  return match ? `${Number(match[2])}/${Number(match[3])}` : date;
};

/** 日時を日本時間の「12/7」にする（掲載日の表示用） */
export const formatResortNewsPublishedDay = (iso: string): string => {
  const time = new Date(iso).getTime();
  return Number.isNaN(time)
    ? ""
    : formatResortNewsDay(
        new Date(time + JST_OFFSET_MS).toISOString().slice(0, 10),
      );
};

/** 日本時間の今日（YYYY-MM-DD） */
export const resortNewsToday = (now: Date): string =>
  new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);

/**
 * 種類・日付・理由・補足から，ラベルの後ろに出す一言を作る．
 * 例: 営業休止 + 2026-12-11 + 雨 →「12/11 まで・雨」
 */
export const buildResortNewsText = ({
  kind,
  date,
  reason,
  detail,
}: {
  kind: ResortNewsKind;
  date: string | null;
  reason: ResortNewsReason | null;
  detail: string;
}): string => {
  const definition = resortNewsKindOf(kind);
  const base = definition
    .text(
      date && definition.dateLabel ? formatResortNewsDay(date) : null,
      detail.trim(),
    )
    .trim();
  return reason && definition.hasReason
    ? `${base}・${RESORT_NEWS_REASON_LABELS[reason]}`
    : base;
};

/**
 * 表示をやめる時刻．日付で決まる種類は，その日の終わり（日本時間）まで出す．
 */
export const resortNewsExpiresAt = (
  kind: ResortNewsKind,
  date: string | null,
  now: Date,
): Date => {
  const { expiry } = resortNewsKindOf(kind);
  const start =
    date && isResortNewsDate(date)
      ? new Date(`${date}T00:00:00+09:00`).getTime()
      : null;
  if (expiry.until === "date")
    return new Date(
      start === null ? now.getTime() + expiry.days * DAY_MS : start + DAY_MS,
    );
  return new Date(Math.max(now.getTime(), start ?? 0) + expiry.days * DAY_MS);
};

/** この種類を掲載したときに，掲載から外す種類（同じ系列）．系列の無い種類は何も外さない */
export const resortNewsReplacedKinds = (
  kind: ResortNewsKind,
): ResortNewsKind[] => {
  const { series } = resortNewsKindOf(kind);
  return series === null
    ? []
    : RESORT_NEWS_KINDS.filter(
        other => resortNewsKindOf(other).series === series,
      );
};

/** AIが書いた一言の明暗 */
export const RESORT_NEWS_BRIEF_TONES = ["bright", "dark", "neutral"] as const;
export type ResortNewsBriefTone = (typeof RESORT_NEWS_BRIEF_TONES)[number];

export const isResortNewsBriefTone = (
  value: string | null | undefined,
): value is ResortNewsBriefTone =>
  RESORT_NEWS_BRIEF_TONES.some(tone => tone === value);

/** 画面へ渡す1件 */
export type ResortNewsView = {
  id: string;
  kind: ResortNewsKind;
  /** 一言。briefTone があるときは題名 */
  text: string;
  /** 補足。briefTone があるときは一文のまとめ */
  body: string | null;
  /**
   * AIが書いた一言（題名＋一文）の明暗。あるときは種類のラベルを出さず、題名をそのまま出す。
   * 無いとき（管理画面の投稿）は、種類のラベル＋一言で出す
   */
  briefTone?: ResortNewsBriefTone | null;
  sourceUrl: string | null;
  /** 掲載した日時（ISO 8601） */
  publishedAt: string;
};

/**
 * AIの一言の題名は「呼び名＋空白＋要点」（例: 野沢 28日オープン延期）。
 * スキー場の名前の下に出す画面（一覧のカード・詳細）では、先頭の呼び名を外して要点だけにする。
 * 先頭の語がそのスキー場の名前の一部でなければ、そのまま出す。
 */
export const resortNewsHeadline = (
  title: string,
  names: readonly (string | null | undefined)[],
): string => {
  const match = /^(\S{2,})[ 　]+(\S.*)$/u.exec(title.trim());
  if (!match) return title;
  const [, head, rest] = match;
  return names.some(name => name && (name === head || name.includes(head)))
    ? rest
    : title;
};

/** 優先順（休止・延期が先），同じ種類なら新しい順に並べる．先頭を一覧のカードに出す */
export const sortResortNews = <
  Item extends Pick<ResortNewsView, "kind" | "publishedAt">,
>(
  items: readonly Item[],
): Item[] =>
  [...items].sort(
    (a, b) =>
      RESORT_NEWS_KINDS.indexOf(a.kind) - RESORT_NEWS_KINDS.indexOf(b.kind) ||
      b.publishedAt.localeCompare(a.publishedAt),
  );
