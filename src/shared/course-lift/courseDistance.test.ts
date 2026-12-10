import assert from "node:assert/strict";
import test from "node:test";
import {
  courseLengthMeters,
  formatDistanceKm,
  knownCourseDistance,
  summarizeCourseDistance,
} from "./courseDistance";

test("uses slope distance, falling back to horizontal before elevation is ready", () => {
  assert.equal(courseLengthMeters(1050, 1000), 1050);
  assert.equal(courseLengthMeters(null, 1000), 1000);
  assert.equal(courseLengthMeters(Number.NaN, 980), 980);
  assert.equal(courseLengthMeters(null, null), null);
});

test("sums total and skiable distance, counting fallback and missing lines", () => {
  const summary = summarizeCourseDistance(
    [
      { slopeDistance: 1000.4, horizontalDistance: 950, status: "○" },
      { slopeDistance: null, horizontalDistance: 500, status: "△" },
      { slopeDistance: 800, horizontalDistance: 760, status: "×" },
      { slopeDistance: 300, horizontalDistance: 290, status: null },
      { slopeDistance: null, horizontalDistance: null, status: "○" },
    ],
    true,
  );
  assert.deepEqual(summary, {
    total: 2600,
    open: 1500,
    partial: 500,
    known: 2300,
    fallbackLines: 1,
    missingLines: 1,
  });
});

test("leaves skiable distance unknown without a status source", () => {
  assert.equal(
    summarizeCourseDistance(
      [{ slopeDistance: 500, horizontalDistance: 480, status: "○" }],
      false,
    )?.open,
    null,
  );
});

test("returns null when no line has a length", () => {
  assert.equal(summarizeCourseDistance([], true), null);
  assert.equal(
    summarizeCourseDistance(
      [{ slopeDistance: null, horizontalDistance: null, status: "○" }],
      true,
    ),
    null,
  );
});

test("drops unknown courses from the list fraction", () => {
  // 全部開いていて、対応付いていない 8km だけが不明
  assert.deepEqual(
    knownCourseDistance({ total: 40_000, open: 32_000, known: 32_000 }),
    { open: 32_000, total: 32_000 },
  );
  // 古い集計（known が無い）は全コースを分母にする
  assert.deepEqual(knownCourseDistance({ total: 40_000, open: 32_000 }), {
    open: 32_000,
    total: 40_000,
  });
  // 状況の分かるコースが無ければ、滑走できる距離は不明
  assert.deepEqual(knownCourseDistance({ total: 40_000, open: 0, known: 0 }), {
    open: null,
    total: 40_000,
  });
  assert.deepEqual(knownCourseDistance({ total: 40_000, open: null }), {
    open: null,
    total: 40_000,
  });
});

test("formats km with one decimal below 10km and whole numbers above", () => {
  assert.equal(formatDistanceKm(0), "0.0");
  assert.equal(formatDistanceKm(4_520), "4.5");
  assert.equal(formatDistanceKm(9_940), "9.9");
  assert.equal(formatDistanceKm(9_960), "10");
  assert.equal(formatDistanceKm(12_400), "12");
  assert.equal(formatDistanceKm(128_600), "129");
});
