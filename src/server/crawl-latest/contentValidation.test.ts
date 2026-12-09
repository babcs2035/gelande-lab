import assert from "node:assert/strict";
import { test } from "node:test";
import type { LatestStatusCapabilityFile } from "@/features/latest-status-mapping/types.capability";
import {
  buildCapabilityGapIssues,
  buildCrawlLatestPersistenceValidation,
  type CrawlLatestPersistenceValidation,
} from "./contentValidation";
import {
  type CrawlLatestCategoryKind,
  crawlLatestRunInputSchema,
} from "./contract";

const validInput = () =>
  crawlLatestRunInputSchema.parse({
    schemaVersion: 1,
    producerId: "crawl_latest",
    resortId: "sample-resort",
    observedAt: "2026-09-04T01:00:00.000Z",
    completedAt: "2026-09-04T01:00:10.000Z",
    sourceMode: "LIVE",
    crawler: {},
    rawPayload: { resortName: "sample-resort" },
    categories: [
      {
        kind: "COMMENT",
        state: "SUCCESS",
        data: { value: "Open" },
        sourceUrls: [],
      },
      {
        kind: "NEWS",
        state: "SUCCESS",
        data: null,
        sourceUrls: ["https://example.com/news"],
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

const category = (
  validation: CrawlLatestPersistenceValidation,
  kind: CrawlLatestCategoryKind,
) => {
  const result = validation.categories.find(
    candidate => candidate.kind === kind,
  );
  assert.ok(result);
  return result;
};

test("promotes every valid LIVE category without trusting producer issues", () => {
  const input = validInput();
  const before = structuredClone(input);
  const validation = buildCrawlLatestPersistenceValidation(input);

  assert.equal(validation.outcome, "SUCCESS");
  assert.deepEqual(validation.serverIssues, []);
  assert.equal(
    validation.categories.every(candidate => candidate.eligibleForCurrent),
    true,
  );
  assert.deepEqual(input, before);
});

test("adopts a missing comment as a not-published current", () => {
  const input = validInput();
  const comment = input.categories.find(
    candidate => candidate.kind === "COMMENT",
  );
  assert.ok(comment);
  comment.data = { value: null };

  const validation = buildCrawlLatestPersistenceValidation(input);
  const result = category(validation, "COMMENT");

  assert.equal(result.state, "EMPTY");
  assert.equal(result.validationState, "VALID");
  assert.equal(result.eligibleForCurrent, true);
  assert.equal(result.usableItemCount, 0);
  assert.equal(validation.outcome, "SUCCESS");
  assert.deepEqual(validation.serverIssues, []);
});

test("treats weather with only an update timestamp as not published", () => {
  const input = validInput();
  const weather = input.categories.find(
    candidate => candidate.kind === "WEATHER",
  );
  assert.ok(weather);
  weather.data = {
    mountain: {
      update: "09:00",
      weather: null,
      temperature: null,
      snowDepth: null,
      snowfall: null,
      condition: " ",
      windSpeed: null,
    },
  };

  const validation = buildCrawlLatestPersistenceValidation(input);
  const result = category(validation, "WEATHER");

  assert.equal(result.state, "EMPTY");
  assert.equal(result.validationState, "VALID");
  assert.equal(result.eligibleForCurrent, true);
  assert.equal(result.itemCount, 1);
  assert.equal(result.usableItemCount, 0);
  assert.deepEqual(validation.serverIssues, []);
});

test("accepts zero as an actual weather value", () => {
  const input = validInput();
  const weather = input.categories.find(
    candidate => candidate.kind === "WEATHER",
  );
  assert.ok(weather);
  weather.data = {
    mountain: {
      update: null,
      weather: null,
      temperature: 0,
      snowDepth: null,
      snowfall: null,
      condition: null,
      windSpeed: null,
    },
  };

  const validation = buildCrawlLatestPersistenceValidation(input);
  assert.equal(category(validation, "WEATHER").eligibleForCurrent, true);
  assert.deepEqual(validation.serverIssues, []);
});

test("invalidates operations with empty names or unknown statuses", () => {
  const input = validInput();
  const courses = input.categories.find(
    candidate => candidate.kind === "COURSES",
  );
  assert.ok(courses);
  courses.data = [
    { name: " ", status: "○", update: null, note: null },
    { name: "B", status: null, update: null, note: null },
    { name: "C", status: "OPEN", update: null, note: null },
  ];

  const validation = buildCrawlLatestPersistenceValidation(input);
  const result = category(validation, "COURSES");

  assert.equal(result.state, "SUCCESS");
  assert.equal(result.validationState, "INVALID");
  assert.equal(result.eligibleForCurrent, false);
  // B（状態なし）は「不明」として数える。
  assert.equal(result.usableItemCount, 1);
  assert.deepEqual(
    validation.serverIssues.map(candidate => candidate.code).sort(),
    [
      "SERVER_VALIDATION.OPERATION_NAME_EMPTY",
      "SERVER_VALIDATION.OPERATION_STATUS_MISSING",
      "SERVER_VALIDATION.OPERATION_STATUS_UNKNOWN",
    ],
  );
  for (const candidate of validation.serverIssues) {
    assert.equal(candidate.categoryKind, "COURSES");
    const notice =
      candidate.code === "SERVER_VALIDATION.OPERATION_STATUS_MISSING";
    assert.equal(candidate.severity, notice ? "WARNING" : "ERROR");
    assert.equal(candidate.blocksPromotion, !notice);
    assert.equal(candidate.externalId, undefined);
  }
});

test("duplicate operation names warn without blocking other usable items", () => {
  const input = validInput();
  const courses = input.categories.find(
    candidate => candidate.kind === "COURSES",
  );
  assert.ok(courses);
  courses.data = [
    { name: "A", status: "○", update: null, note: null },
    { name: " A ", status: "△", update: null, note: null },
    { name: "B", status: "×", update: null, note: null },
  ];

  const validation = buildCrawlLatestPersistenceValidation(input);
  const result = category(validation, "COURSES");
  const duplicate = validation.serverIssues.find(
    candidate =>
      candidate.code === "SERVER_VALIDATION.OPERATION_DUPLICATE_NAME",
  );

  assert.equal(result.state, "SUCCESS");
  assert.equal(result.validationState, "WARNING");
  assert.equal(result.eligibleForCurrent, true);
  assert.equal(result.itemCount, 3);
  assert.equal(result.usableItemCount, 1);
  assert.deepEqual(result.names, ["A", "A", "B"]);
  assert.ok(duplicate);
  assert.equal(duplicate.categoryKind, "COURSES");
  assert.equal(duplicate.severity, "WARNING");
  assert.equal(duplicate.blocksPromotion, false);
  assert.deepEqual(duplicate.details, { names: ["A"] });
});

test("malformed operation item shapes remain fatal", () => {
  const input = validInput();
  const courses = input.categories.find(
    candidate => candidate.kind === "COURSES",
  );
  assert.ok(courses);
  courses.data = [null];

  const validation = buildCrawlLatestPersistenceValidation(input);
  const result = category(validation, "COURSES");
  const invalidItem = validation.serverIssues.find(
    candidate => candidate.code === "SERVER_VALIDATION.OPERATION_INVALID_ITEM",
  );

  assert.equal(result.validationState, "INVALID");
  assert.equal(result.eligibleForCurrent, false);
  assert.equal(result.usableItemCount, 0);
  assert.ok(invalidItem);
  assert.equal(invalidItem.severity, "ERROR");
  assert.equal(invalidItem.blocksPromotion, true);
});

test("keeps valid Wayback categories out of current", () => {
  const input = validInput();
  input.sourceMode = "WAYBACK_VALIDATION";
  input.archiveTimestamp = "20260101120000";

  const validation = buildCrawlLatestPersistenceValidation(input);

  assert.equal(validation.outcome, "SUCCESS");
  assert.equal(
    validation.categories.every(candidate => !candidate.eligibleForCurrent),
    true,
  );
});

test("shows unreadable statuses as unknown without blocking the category", () => {
  const input = validInput();
  const lifts = input.categories.find(candidate => candidate.kind === "LIFTS");
  assert.ok(lifts);
  lifts.data = [{ name: "Lift 1", status: null, update: null, note: null }];

  const validation = buildCrawlLatestPersistenceValidation(input);

  assert.equal(validation.outcome, "PARTIAL");
  assert.equal(category(validation, "LIFTS").validationState, "WARNING");
  assert.equal(category(validation, "LIFTS").eligibleForCurrent, true);
  assert.equal(category(validation, "COMMENT").eligibleForCurrent, true);
  assert.equal(category(validation, "WEATHER").eligibleForCurrent, true);
  assert.equal(category(validation, "COURSES").eligibleForCurrent, true);
});

test("a NEWS category with items counts the items, not the source URLs", () => {
  const input = validInput();
  const news = input.categories.find(candidate => candidate.kind === "NEWS");
  assert.ok(news);
  news.sourceUrls = ["https://example.com/news"];
  news.data = [
    { title: "オープン決定", url: "https://example.com/news/1", date: null },
    { title: "営業時間", url: "https://example.com/news/2", date: null },
    { title: "駐車場", url: "https://example.com/news/3", date: null },
  ];

  const result = category(buildCrawlLatestPersistenceValidation(input), "NEWS");

  assert.equal(result.state, "SUCCESS");
  assert.equal(result.eligibleForCurrent, true);
  assert.equal(result.itemCount, 3);
  assert.equal(result.usableItemCount, 3);
});

test("a successful NEWS category is driven entirely by sourceUrls, with no data", () => {
  const input = validInput();
  const news = input.categories.find(candidate => candidate.kind === "NEWS");
  assert.ok(news);
  news.sourceUrls = ["https://example.com/news", "https://example.com/news2"];

  const validation = buildCrawlLatestPersistenceValidation(input);
  const result = category(validation, "NEWS");

  assert.equal(result.state, "SUCCESS");
  assert.equal(result.validationState, "VALID");
  assert.equal(result.eligibleForCurrent, true);
  assert.equal(result.itemCount, 2);
  assert.equal(result.usableItemCount, 2);
  assert.deepEqual(result.names, []);
});

test("an EMPTY NEWS category replaces the previous current", () => {
  const input = validInput();
  const news = input.categories.find(candidate => candidate.kind === "NEWS");
  assert.ok(news);
  news.state = "EMPTY";
  news.sourceUrls = [];
  news.data = null;

  const validation = buildCrawlLatestPersistenceValidation(input);
  const result = category(validation, "NEWS");

  assert.equal(result.state, "EMPTY");
  assert.equal(result.eligibleForCurrent, true);
  assert.equal(result.itemCount, 0);
  assert.equal(result.usableItemCount, 0);
});

test("does not promote a category the crawler could not fetch", () => {
  const input = validInput();
  const weather = input.categories.find(
    candidate => candidate.kind === "WEATHER",
  );
  assert.ok(weather);
  weather.state = "FAILED";
  weather.data = null;

  const validation = buildCrawlLatestPersistenceValidation(input);
  assert.equal(category(validation, "WEATHER").validationState, "INVALID");
  assert.equal(category(validation, "WEATHER").eligibleForCurrent, false);
});

test("drops weather and comment warnings when every lift is closed", () => {
  const input = validInput();
  const lifts = input.categories.find(candidate => candidate.kind === "LIFTS");
  const weather = input.categories.find(
    candidate => candidate.kind === "WEATHER",
  );
  assert.ok(lifts && weather);
  lifts.data = [
    { name: "Lift 1", status: "×", update: null, note: null },
    { name: "Lift 2", status: "×", update: null, note: null },
  ];
  input.issues = [
    {
      externalId: "issue-1",
      categoryKind: "WEATHER",
      severity: "WARNING",
      code: "CRAWLER.VALIDATION",
      message: "Weather temperature is null",
      occurrences: 1,
      blocksPromotion: true,
    },
    {
      externalId: "issue-2",
      categoryKind: "LIFTS",
      severity: "WARNING",
      code: "CRAWLER.VALIDATION",
      message: "Lift note changed",
      occurrences: 1,
      blocksPromotion: false,
    },
  ];

  const validation = buildCrawlLatestPersistenceValidation(input);
  assert.deepEqual(
    validation.issues.map(candidate => candidate.externalId),
    ["issue-2"],
  );
  assert.equal(category(validation, "WEATHER").validationState, "VALID");
  assert.equal(category(validation, "WEATHER").eligibleForCurrent, true);
});

test("keeps weather warnings while any lift or course is open", () => {
  const input = validInput();
  input.issues = [
    {
      externalId: "issue-1",
      categoryKind: "WEATHER",
      severity: "WARNING",
      code: "CRAWLER.VALIDATION",
      message: "Weather temperature is null",
      occurrences: 1,
      blocksPromotion: true,
    },
  ];

  const validation = buildCrawlLatestPersistenceValidation(input);
  assert.equal(validation.issues.length, 1);
  assert.equal(category(validation, "WEATHER").eligibleForCurrent, false);
});

const coursesOnlyCapability: LatestStatusCapabilityFile = {
  version: 1,
  resortId: "sample-resort",
  source: { mode: "LIVE", archiveTimestamp: null, urls: [] },
  observedAt: "2025-01-01T00:00:00.000Z",
  crawlerSourceHash: null,
  courses: {
    available: true,
    count: 1,
    fields: { name: true, status: true, update: false, note: false },
    names: ["Aコース"],
    statuses: ["○"],
  },
  lifts: {
    available: false,
    count: 0,
    fields: { name: false, status: false, update: false, note: false },
    names: [],
    statuses: [],
  },
  conditions: {
    comment: false,
    news: false,
    points: [],
    fields: {
      update: false,
      weather: false,
      temperature: false,
      snowDepth: false,
      snowfall: false,
      condition: false,
      windSpeed: false,
    },
  },
};

test("WAYBACK_VALIDATIONの実行は台帳と差分があっても差分は出ない", () => {
  const input = validInput();
  input.sourceMode = "WAYBACK_VALIDATION";
  input.archiveTimestamp = "20260115";
  input.rawPayload = { resortName: "sample-resort" };

  const issues = buildCapabilityGapIssues(input, coursesOnlyCapability);
  assert.deepEqual(issues, []);
});

test("7月に観測したLIVE実行はシーズン外なので差分が出ない", () => {
  const input = validInput();
  input.sourceMode = "LIVE";
  input.observedAt = "2026-07-15T00:00:00.000Z";
  input.rawPayload = { resortName: "sample-resort" };

  const issues = buildCapabilityGapIssues(input, coursesOnlyCapability);
  assert.deepEqual(issues, []);
});

test("1月に観測したLIVE実行でもoperation台帳との差分は出ない", () => {
  const input = validInput();
  input.sourceMode = "LIVE";
  input.observedAt = "2026-01-15T00:00:00.000Z";
  input.rawPayload = { resortName: "sample-resort" };

  const issues = buildCapabilityGapIssues(input, coursesOnlyCapability);
  assert.deepEqual(issues, []);
});

test("winter capability gaps still report weather, comment, and news", () => {
  const input = validInput();
  input.sourceMode = "LIVE";
  input.observedAt = "2026-01-15T00:00:00.000Z";
  input.rawPayload = { resortName: "sample-resort" };
  const capability: LatestStatusCapabilityFile = {
    ...coursesOnlyCapability,
    lifts: {
      available: true,
      count: 2,
      fields: { name: true, status: true, update: false, note: false },
      names: ["Lift 1", "Lift 2"],
      statuses: ["○", "×"],
    },
    conditions: {
      comment: true,
      news: true,
      points: ["mountain"],
      fields: {
        update: false,
        weather: false,
        temperature: true,
        snowDepth: false,
        snowfall: false,
        condition: false,
        windSpeed: false,
      },
    },
  };

  const issues = buildCapabilityGapIssues(input, capability);

  assert.deepEqual(
    issues.map(({ categoryKind, code, severity, blocksPromotion }) => ({
      categoryKind,
      code,
      severity,
      blocksPromotion,
    })),
    [
      {
        categoryKind: "WEATHER",
        code: "CAPABILITY.MISSING_WEATHER_FIELD",
        severity: "WARNING",
        blocksPromotion: false,
      },
      {
        categoryKind: "WEATHER",
        code: "CAPABILITY.MISSING_WEATHER_POINT",
        severity: "WARNING",
        blocksPromotion: false,
      },
      {
        categoryKind: "COMMENT",
        code: "CAPABILITY.MISSING_COMMENT",
        severity: "WARNING",
        blocksPromotion: false,
      },
      {
        categoryKind: "NEWS",
        code: "CAPABILITY.MISSING_NEWS",
        severity: "WARNING",
        blocksPromotion: false,
      },
    ],
  );
});

test("公式に載っていないと理由つきで示した欄だけ、冬季台帳との差分を出さない", () => {
  const input = validInput();
  input.sourceMode = "LIVE";
  input.observedAt = "2026-12-05T00:00:00.000Z";
  const capability: LatestStatusCapabilityFile = {
    ...coursesOnlyCapability,
    conditions: {
      comment: true,
      news: true,
      points: ["mountain"],
      fields: {
        update: false,
        weather: false,
        temperature: true,
        snowDepth: false,
        snowfall: false,
        condition: false,
        windSpeed: false,
      },
    },
  };

  input.rawPayload = {
    resortName: "sample-resort",
    notPosted: {
      comment: "2026-12-19オープン予定の告知だけで当日欄が無い",
      weather: "2026-12-19オープン予定の告知だけで当日欄が無い",
    },
  };
  assert.deepEqual(
    buildCapabilityGapIssues(input, capability).map(issue => issue.code),
    ["CAPABILITY.MISSING_NEWS"],
  );

  // 理由の無い欄・空の理由は従来どおり警告する。
  input.rawPayload = {
    resortName: "sample-resort",
    notPosted: { comment: "PICK UP欄が空", weather: " " },
  };
  assert.deepEqual(
    buildCapabilityGapIssues(input, capability).map(issue => issue.code),
    [
      "CAPABILITY.MISSING_WEATHER_FIELD",
      "CAPABILITY.MISSING_WEATHER_POINT",
      "CAPABILITY.MISSING_NEWS",
    ],
  );
});
