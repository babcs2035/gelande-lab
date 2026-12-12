import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePublishedTime } from "../../shared/utils/publishedTime";
import { crawlLatestRunInputSchema } from "./contract";

type TestCategory = {
  kind: "COMMENT" | "NEWS" | "WEATHER" | "COURSES" | "LIFTS";
  state: "SUCCESS" | "EMPTY" | "NOT_SUPPORTED" | "FAILED";
  data: unknown;
  sourceUrls: string[];
};

type TestPayload = {
  schemaVersion: 1;
  producerId: string;
  resortId: string;
  observedAt: string;
  completedAt: string;
  sourceMode: "LIVE" | "WAYBACK_VALIDATION" | "LEGACY_IMPORT";
  crawler: Record<string, unknown>;
  rawPayload: Record<string, unknown>;
  categories: TestCategory[];
  issues: unknown[];
  artifacts: unknown[];
};

const validPayload = (): TestPayload => ({
  schemaVersion: 1,
  producerId: "crawl_latest",
  resortId: "sample-resort",
  observedAt: "2026-09-04T01:00:00.000Z",
  completedAt: "2026-09-04T01:00:10.000Z",
  sourceMode: "LIVE",
  crawler: {
    file: "src/private/scripts/crawl_latest/resorts/sample-resort.ts",
    revision: "abc123",
    sourceSha256: "a".repeat(64),
  },
  rawPayload: {
    resortName: "sample-resort",
    comment: "Open",
  },
  categories: [
    {
      kind: "COMMENT",
      state: "SUCCESS",
      data: { value: "Open" },
      sourceUrls: ["https://example.com/status"],
    },
    {
      kind: "NEWS",
      state: "EMPTY",
      data: null,
      sourceUrls: [],
    },
    {
      kind: "WEATHER",
      state: "SUCCESS",
      data: {
        mountain: {
          update: "09:00",
          weather: "snow",
          temperature: -5,
          snowDepth: 100,
          snowfall: 10,
          condition: null,
          windSpeed: 3,
        },
      },
      sourceUrls: [],
    },
    {
      kind: "COURSES",
      state: "SUCCESS",
      data: [{ name: "A", status: "○", update: null, note: null }],
      sourceUrls: [],
    },
    {
      kind: "LIFTS",
      state: "SUCCESS",
      data: [{ name: "Lift 1", status: "△", update: null, note: null }],
      sourceUrls: [],
    },
  ],
  issues: [],
  artifacts: [],
});

test("accepts a complete LIVE run and applies safe defaults", () => {
  const result = crawlLatestRunInputSchema.safeParse(validPayload());

  assert.equal(result.success, true);
  if (!result.success) return;
  assert.equal(result.data.categories.length, 5);
  assert.deepEqual(result.data.issues, []);
  assert.deepEqual(result.data.artifacts, []);
});

test("accepts matching updateTime metadata and rejects inconsistent dates", () => {
  const payload = validPayload();
  const expected = parsePublishedTime("09:00");
  assert.ok(expected);
  const weather = payload.categories[2]?.data as Record<
    string,
    Record<string, unknown>
  >;
  const weatherPoint = weather.mountain;
  assert.ok(weatherPoint);
  weatherPoint.updateTime = expected;
  const parsed = crawlLatestRunInputSchema.safeParse(payload);
  assert.equal(parsed.success, true);
  if (parsed.success) {
    const parsedWeather = parsed.data.categories.find(
      item => item.kind === "WEATHER",
    );
    assert.ok(parsedWeather);
    assert.deepEqual(
      (parsedWeather.data as typeof weather).mountain?.updateTime,
      expected,
    );
  }

  weatherPoint.updateTime = { ...expected, day: 31 };
  assert.equal(crawlLatestRunInputSchema.safeParse(payload).success, false);

  weatherPoint.updateTime = {
    ...expected,
    month: 2,
    day: 30,
  };
  assert.equal(crawlLatestRunInputSchema.safeParse(payload).success, false);
});

test("accepts an explicitly validated empty comment", () => {
  const payload = validPayload();
  payload.categories[0] = {
    kind: "COMMENT",
    state: "SUCCESS",
    data: { value: null },
    sourceUrls: [],
  };

  assert.equal(crawlLatestRunInputSchema.safeParse(payload).success, true);
});

test("accepts a FAILED run with a minimal diagnostic raw payload", () => {
  const payload = validPayload();
  payload.rawPayload = { failure: "navigation failed" };
  payload.categories = payload.categories.map(category => ({
    ...category,
    state: "FAILED",
    data: category.kind === "NEWS" ? null : { reason: "navigation failed" },
  }));
  payload.issues = [
    {
      externalId: "issue-1",
      severity: "ERROR",
      code: "NAVIGATION.ERROR",
      message: "Navigation failed",
      occurrences: 1,
      blocksPromotion: true,
    },
  ];

  assert.equal(crawlLatestRunInputSchema.safeParse(payload).success, true);
});

test("rejects duplicate or missing category kinds", () => {
  const payload = validPayload();
  payload.categories[3] = { ...payload.categories[2] };

  const result = crawlLatestRunInputSchema.safeParse(payload);
  assert.equal(result.success, false);
  if (result.success) return;
  assert.match(
    result.error.issues.map(issue => issue.message).join("\n"),
    /duplicate category kind|missing category kind/u,
  );
});

test("rejects an empty SUCCESS operation category", () => {
  const payload = validPayload();
  payload.categories[3] = {
    kind: "COURSES",
    state: "SUCCESS",
    data: [],
    sourceUrls: [],
  };

  assert.equal(crawlLatestRunInputSchema.safeParse(payload).success, false);
});

test("accepts a NEWS category that carries news items", () => {
  const payload = validPayload();
  payload.categories[1] = {
    kind: "NEWS",
    state: "SUCCESS",
    data: [
      {
        title: "12月12日（土）オープン決定",
        url: "https://example.com/news/open",
        date: "2026-12-08",
      },
      { title: "営業時間のご案内", url: "https://example.com/", date: null },
    ],
    sourceUrls: ["https://example.com/news"],
  };

  assert.equal(crawlLatestRunInputSchema.safeParse(payload).success, true);
});

test("rejects a NEWS category whose data is not a list of news items", () => {
  for (const data of [
    { value: "something" },
    [{ title: "", url: "https://example.com/news/open", date: null }],
    [{ title: "お知らせ", url: "/news/open", date: null }],
    [{ title: "お知らせ", url: "https://example.com/a", date: "12/8" }],
    [
      {
        title: "お知らせ",
        url: "https://example.com/a",
        date: null,
        body: "x",
      },
    ],
  ]) {
    const payload = validPayload();
    payload.categories[1] = {
      kind: "NEWS",
      state: "SUCCESS",
      data,
      sourceUrls: ["https://example.com/news"],
    };

    assert.equal(
      crawlLatestRunInputSchema.safeParse(payload).success,
      false,
      JSON.stringify(data),
    );
  }
});

test("accepts a successful NEWS category backed only by sourceUrls", () => {
  const payload = validPayload();
  payload.categories[1] = {
    kind: "NEWS",
    state: "SUCCESS",
    data: null,
    sourceUrls: ["https://example.com/news"],
  };

  assert.equal(crawlLatestRunInputSchema.safeParse(payload).success, true);
});

test("requires archiveTimestamp only for a Wayback validation run", () => {
  const missingTimestamp = validPayload();
  missingTimestamp.sourceMode = "WAYBACK_VALIDATION";
  assert.equal(
    crawlLatestRunInputSchema.safeParse(missingTimestamp).success,
    false,
  );

  const liveWithTimestamp = validPayload();
  Object.assign(liveWithTimestamp, { archiveTimestamp: "20260101120000" });
  assert.equal(
    crawlLatestRunInputSchema.safeParse(liveWithTimestamp).success,
    false,
  );

  const validWayback = validPayload();
  validWayback.sourceMode = "WAYBACK_VALIDATION";
  Object.assign(validWayback, { archiveTimestamp: "20260101120000" });
  assert.equal(crawlLatestRunInputSchema.safeParse(validWayback).success, true);
});

test("accepts artifact metadata and rejects a DOM body", () => {
  const payload = validPayload();
  const artifact = {
    kind: "RENDERED_DOM",
    state: "AVAILABLE",
    pageKey: "status-page",
    storageKey: "crawl-latest/sample/run/status.html",
    sha256: "b".repeat(64),
    sizeBytes: 1_024,
    redactionVersion: 1,
    issueExternalIds: [],
    capturedAt: "2026-09-04T01:00:09.000Z",
  };
  payload.artifacts = [artifact];
  assert.equal(crawlLatestRunInputSchema.safeParse(payload).success, true);

  Object.assign(artifact, { html: "<html>secret</html>" });
  assert.equal(crawlLatestRunInputSchema.safeParse(payload).success, false);
});

test("accepts a row source only when it is one of the category sources", () => {
  const payload = validPayload();
  const courses = payload.categories.find(
    category => category.kind === "COURSES",
  );
  assert.ok(courses);
  courses.sourceUrls = [
    "https://example.com/status#course",
    "https://example.com/status#park",
  ];
  courses.data = [
    {
      name: "A",
      status: "○",
      update: null,
      note: null,
      sourceUrl: "https://example.com/status#park",
    },
  ];
  assert.equal(crawlLatestRunInputSchema.safeParse(payload).success, true);

  courses.data = [
    {
      name: "A",
      status: "○",
      update: null,
      note: null,
      sourceUrl: "https://example.com/elsewhere",
    },
  ];
  const result = crawlLatestRunInputSchema.safeParse(payload);
  assert.equal(result.success, false);
  if (result.success) return;
  assert.ok(
    result.error.issues.some(
      issue => issue.path.join(".") === "categories.3.data.0.sourceUrl",
    ),
  );
});

test("accepts the scheduled mark only on an open lift row", () => {
  const payload = validPayload();
  const lifts = payload.categories.find(category => category.kind === "LIFTS");
  assert.ok(lifts);
  lifts.data = [
    { name: "A", status: "○", update: null, note: "運行待ち", scheduled: true },
    { name: "B", status: "×", update: null, note: "運休" },
  ];
  assert.equal(crawlLatestRunInputSchema.safeParse(payload).success, true);

  lifts.data = [
    { name: "A", status: "△", update: null, note: "運行待ち", scheduled: true },
  ];
  assert.equal(crawlLatestRunInputSchema.safeParse(payload).success, false);

  lifts.data = [
    { name: "A", status: "○", update: null, note: null, scheduled: false },
  ];
  assert.equal(crawlLatestRunInputSchema.safeParse(payload).success, false);
});
