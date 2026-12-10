import assert from "node:assert/strict";
import { test } from "node:test";
import type { ResortOperatingCounts } from "@/features/home/utils/operatingCounts";
import {
  applyOperatingState,
  formatOperatingPeriod,
  isOperatingByCounts,
  isValidOperatingPeriod,
  operatingSeasonStart,
  operatingToday,
  resolveOperatingState,
} from "./model";

const counts = (
  courses: number | null,
  lifts: number | null,
): ResortOperatingCounts => ({
  hasMap: true,
  courses: { total: 10, active: courses },
  lifts: { total: 5, active: lifts },
});

test("期間の指定が無いスキー場は、コースかリフトが1本でも動いていれば営業", () => {
  const state = (c: number | null, l: number | null) =>
    resolveOperatingState([], counts(c, l), "2026-12-10");
  assert.deepEqual(state(1, 0), {
    open: true,
    basis: "crawler",
    nextStartDate: null,
  });
  assert.equal(state(0, 1).open, true);
  assert.equal(state(0, 0).open, false);
  assert.equal(state(null, null).open, false);
  assert.equal(
    isOperatingByCounts({ hasMap: false, courses: null, lifts: null }),
    false,
  );
});

test("期間の指定があるスキー場は、期間の中の日だけ営業になり、クローラーの本数は見ない", () => {
  const periods = [{ startDate: "2026-12-12", endDate: null }];
  // 公式に古い表示が残っていても、始まる前は休業
  assert.deepEqual(resolveOperatingState(periods, counts(8, 4), "2026-12-10"), {
    open: false,
    basis: "period",
    nextStartDate: "2026-12-12",
  });
  // クローラーが無い・0本でも、期間の中は営業
  assert.deepEqual(
    resolveOperatingState(periods, counts(null, null), "2026-12-12"),
    { open: true, basis: "period", nextStartDate: null },
  );
});

test("飛び飛びのプレ営業と終わりの日を、日ごとに判定する", () => {
  const periods = [
    { startDate: "2026-12-05", endDate: "2026-12-06" },
    { startDate: "2026-12-19", endDate: "2027-03-28" },
  ];
  const open = (day: string) =>
    resolveOperatingState(periods, counts(0, 0), day);
  assert.equal(open("2026-12-05").open, true);
  assert.equal(open("2026-12-06").open, true);
  assert.deepEqual(open("2026-12-07"), {
    open: false,
    basis: "period",
    nextStartDate: "2026-12-19",
  });
  assert.equal(open("2027-03-28").open, true);
  assert.deepEqual(open("2027-03-29"), {
    open: false,
    basis: "period",
    nextStartDate: null,
  });
  // 「この日まで」だけの指定
  const until = [{ startDate: null, endDate: "2027-03-31" }];
  assert.equal(
    resolveOperatingState(until, counts(0, 0), "2027-03-31").open,
    true,
  );
  assert.equal(
    resolveOperatingState(until, counts(3, 2), "2027-04-01").open,
    false,
  );
});

test("前のシーズンの指定は次のシーズンに持ち越さず、クローラーの判定へ戻る", () => {
  const lastSeason = [{ startDate: "2025-12-13", endDate: "2026-03-29" }];
  assert.deepEqual(
    resolveOperatingState(lastSeason, counts(2, 1), "2026-12-10"),
    { open: true, basis: "crawler", nextStartDate: null },
  );
  // 同じシーズンのうちは、終わった後も休業のまま（夏に古い表示が残っても0にする）
  assert.equal(
    resolveOperatingState(lastSeason, counts(2, 1), "2026-08-31").basis,
    "period",
  );
  assert.equal(operatingSeasonStart("2026-08-31"), "2025-09-01");
  assert.equal(operatingSeasonStart("2026-09-01"), "2026-09-01");
});

test("期間の指定で休業のスキー場は、動いている本数と距離を0にする", () => {
  const source: ResortOperatingCounts = {
    ...counts(8, 4),
    courseDistance: { total: 12000, open: 9000 },
    openElevation: { top: 1200, base: 600 },
  } as ResortOperatingCounts;
  const closed = applyOperatingState(
    [{ startDate: "2026-12-12", endDate: null }],
    source,
    "2026-12-10",
  );
  assert.equal(closed.operating.open, false);
  assert.equal(closed.operatingCounts.courses?.active, 0);
  assert.equal(closed.operatingCounts.courses?.total, 10);
  assert.equal(closed.operatingCounts.lifts?.active, 0);
  assert.equal(closed.operatingCounts.courseDistance?.open, 0);
  assert.equal(closed.operatingCounts.openElevation, null);
  // 営業の日と、指定の無いスキー場は、クローラーの値をそのまま出す
  assert.equal(
    applyOperatingState(
      [{ startDate: "2026-12-12", endDate: null }],
      source,
      "2026-12-12",
    ).operatingCounts,
    source,
  );
  assert.equal(
    applyOperatingState([], source, "2026-12-10").operatingCounts,
    source,
  );
});

test("日付は日本時間で数え、期間の前後と実在する日付を確かめる", () => {
  assert.equal(operatingToday(new Date("2026-12-11T15:00:00Z")), "2026-12-12");
  assert.equal(operatingToday(new Date("2026-12-11T14:59:59Z")), "2026-12-11");
  assert.equal(
    isValidOperatingPeriod({ startDate: null, endDate: null }),
    false,
  );
  assert.equal(
    isValidOperatingPeriod({ startDate: "2026-12-12", endDate: "2026-12-11" }),
    false,
  );
  assert.equal(
    isValidOperatingPeriod({ startDate: "2026-02-30", endDate: null }),
    false,
  );
  assert.equal(
    isValidOperatingPeriod({ startDate: "2026-12-12", endDate: "2026-12-12" }),
    true,
  );
  assert.equal(
    formatOperatingPeriod({ startDate: "2026-12-12", endDate: null }),
    "12/12〜",
  );
  assert.equal(
    formatOperatingPeriod({ startDate: null, endDate: "2027-03-31" }),
    "〜3/31",
  );
  assert.equal(
    formatOperatingPeriod({ startDate: "2026-12-05", endDate: "2026-12-06" }),
    "12/5〜12/6",
  );
  assert.equal(
    formatOperatingPeriod({ startDate: "2026-12-05", endDate: "2026-12-05" }),
    "12/5",
  );
});
