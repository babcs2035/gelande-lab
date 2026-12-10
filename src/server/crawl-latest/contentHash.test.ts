import assert from "node:assert/strict";
import { test } from "node:test";
import { hashCrawlLatestCategoryContent } from "./contentHash";

const item = (overrides: Record<string, unknown> = {}) => ({
  name: "イゾラ第1クワッド",
  status: "○",
  update: "2026/12/9(水) 12:34 現在",
  updateTime: {
    raw: "2026/12/9(水) 12:34 現在",
    year: 2026,
    month: 12,
    day: 9,
    hour: 12,
    minute: 34,
    second: null,
    precision: "minute",
    timeZone: "Asia/Tokyo",
  },
  note: "運行中 09:00 ~ 15:45",
  ...overrides,
});

const laterUpdate = {
  update: "2026/12/9(水) 15:34 現在",
  updateTime: { ...item().updateTime, hour: 15 },
};

test("courses and lifts hash the same when only the update time moves", () => {
  for (const kind of ["COURSES", "LIFTS"] as const) {
    assert.equal(
      hashCrawlLatestCategoryContent(kind, [item()]),
      hashCrawlLatestCategoryContent(kind, [item(laterUpdate)]),
    );
    assert.equal(
      hashCrawlLatestCategoryContent(kind, [item()]),
      hashCrawlLatestCategoryContent(kind, [
        item({ update: null, updateTime: null }),
      ]),
    );
  }
});

test("a status, note or name change still changes the hash", () => {
  const base = hashCrawlLatestCategoryContent("LIFTS", [item()]);
  for (const changed of [
    { status: "×" },
    { note: "運休 09:00 ~ 15:45" },
    { name: "イゾラ第2クワッド" },
  ]) {
    assert.notEqual(
      hashCrawlLatestCategoryContent("LIFTS", [item(changed)]),
      base,
    );
  }
  assert.notEqual(
    hashCrawlLatestCategoryContent("LIFTS", [item(), item()]),
    base,
  );
});

test("weather points ignore the update time but not the values", () => {
  const point = (overrides: Record<string, unknown> = {}) => ({
    update: "12/9 12:34",
    updateTime: null,
    weather: "雪",
    temperature: -5,
    snowDepth: 120,
    snowfall: 10,
    condition: null,
    windSpeed: null,
    ...overrides,
  });
  const base = hashCrawlLatestCategoryContent("WEATHER", { 山頂: point() });
  assert.equal(
    hashCrawlLatestCategoryContent("WEATHER", {
      山頂: point({ update: "12/9 15:34" }),
    }),
    base,
  );
  assert.notEqual(
    hashCrawlLatestCategoryContent("WEATHER", {
      山頂: point({ temperature: -6 }),
    }),
    base,
  );
  assert.notEqual(
    hashCrawlLatestCategoryContent("WEATHER", { 山麓: point() }),
    base,
  );
});

test("comments and news are hashed as they are", () => {
  assert.notEqual(
    hashCrawlLatestCategoryContent("COMMENT", { value: "本日営業中" }),
    hashCrawlLatestCategoryContent("COMMENT", { value: "本日営業終了" }),
  );
  // お知らせの項目に update という欄が紛れても、除かずに比べる。
  assert.notEqual(
    hashCrawlLatestCategoryContent("NEWS", [{ title: "a", update: "1" }]),
    hashCrawlLatestCategoryContent("NEWS", [{ title: "a", update: "2" }]),
  );
});
