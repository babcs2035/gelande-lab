import assert from "node:assert/strict";
import test from "node:test";
import {
  buildResortNewsText,
  formatResortNewsPublishedDay,
  isResortNewsDate,
  RESORT_NEWS_KIND_INPUT_ORDER,
  RESORT_NEWS_KINDS,
  resortNewsExpiresAt,
  resortNewsReplacedKinds,
  resortNewsToday,
  sortResortNews,
} from "./model";

test("種類・日付・理由から一言を組み立てる", () => {
  assert.equal(
    buildResortNewsText({
      kind: "suspended",
      date: "2026-12-11",
      reason: "rain",
      detail: "",
    }),
    "12/11 まで・雨",
  );
  assert.equal(
    buildResortNewsText({
      kind: "suspended",
      date: null,
      reason: null,
      detail: "",
    }),
    "当面の間",
  );
  assert.equal(
    buildResortNewsText({
      kind: "open_delayed",
      date: "2026-12-19",
      reason: "warm",
      detail: "",
    }),
    "12/19 へ延期・高温",
  );
  assert.equal(
    buildResortNewsText({
      kind: "open_confirmed",
      date: "2026-12-02",
      reason: null,
      detail: "",
    }),
    "12/2 にオープン",
  );
  assert.equal(
    buildResortNewsText({
      kind: "area_expanded",
      date: null,
      reason: null,
      detail: "14コースに拡大",
    }),
    "14コースに拡大",
  );
  assert.equal(
    buildResortNewsText({
      kind: "price",
      date: "2026-12-20",
      reason: null,
      detail: "感謝デー リフト券半額",
    }),
    "12/20 感謝デー リフト券半額",
  );
});

test("理由を持たない種類には理由を付けない", () => {
  assert.equal(
    buildResortNewsText({
      kind: "open_confirmed",
      date: "2026-12-10",
      reason: "rain",
      detail: "",
    }),
    "12/10 にオープン",
  );
});

test("日付で決まる種類は，その日の終わり（日本時間）まで出す", () => {
  const now = new Date("2026-12-07T10:00:00+09:00");
  assert.equal(
    resortNewsExpiresAt("suspended", "2026-12-11", now).toISOString(),
    new Date("2026-12-12T00:00:00+09:00").toISOString(),
  );
  // 日付が無ければ投稿から決まった日数
  assert.equal(
    resortNewsExpiresAt("suspended", null, now).toISOString(),
    new Date("2026-12-21T10:00:00+09:00").toISOString(),
  );
});

test("起きたことを伝える種類は，日付（無ければ投稿）から数日で消す", () => {
  const now = new Date("2026-12-07T10:00:00+09:00");
  assert.equal(
    resortNewsExpiresAt("resumed", null, now).toISOString(),
    new Date("2026-12-09T10:00:00+09:00").toISOString(),
  );
  // 先の日付なら，その日から数える
  assert.equal(
    resortNewsExpiresAt("resumed", "2026-12-12", now).toISOString(),
    new Date("2026-12-14T00:00:00+09:00").toISOString(),
  );
});

test("同じ系列の種類だけを置き換える", () => {
  assert.deepEqual(
    new Set(resortNewsReplacedKinds("open_confirmed")),
    new Set(["open_planned", "open_confirmed", "open_delayed", "opened"]),
  );
  assert.deepEqual(
    new Set(resortNewsReplacedKinds("resumed")),
    new Set(["suspended", "resumed"]),
  );
  assert.deepEqual(resortNewsReplacedKinds("price"), []);
});

test("休止・延期を先に，同じ種類は新しい順に並べる", () => {
  const sorted = sortResortNews([
    { kind: "open_planned", publishedAt: "2026-12-07T00:00:00.000Z" },
    { kind: "price", publishedAt: "2026-12-06T00:00:00.000Z" },
    { kind: "suspended", publishedAt: "2026-12-01T00:00:00.000Z" },
    { kind: "price", publishedAt: "2026-12-07T00:00:00.000Z" },
  ] as const);
  assert.deepEqual(
    sorted.map(item => `${item.kind} ${item.publishedAt.slice(8, 10)}`),
    ["suspended 01", "price 07", "price 06", "open_planned 07"],
  );
});

test("管理画面の並びは全部の種類を1回ずつ含む", () => {
  assert.deepEqual(
    [...RESORT_NEWS_KIND_INPUT_ORDER].sort(),
    [...RESORT_NEWS_KINDS].sort(),
  );
});

test("日付は実在する日だけを通し，日本時間で扱う", () => {
  assert.equal(isResortNewsDate("2026-12-31"), true);
  assert.equal(isResortNewsDate("2026-02-30"), false);
  assert.equal(isResortNewsDate("2026/12/31"), false);
  assert.equal(resortNewsToday(new Date("2026-12-07T16:00:00Z")), "2026-12-08");
  assert.equal(
    formatResortNewsPublishedDay("2026-12-07T16:00:00.000Z"),
    "12/8",
  );
});
