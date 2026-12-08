import assert from "node:assert/strict";
import { test } from "node:test";
import { reportTimeText } from "./reportTime";

// 2026-12-08 12:00 (日本時間)
const now = new Date("2026-12-08T03:00:00Z");

test("both the skied and the posted time are shown", () => {
  assert.deepEqual(
    reportTimeText("2026-12-08", "09:45", "2026-12-08T01:10:00Z", now),
    { observed: "今日 9:45", posted: "10:10" },
  );
  assert.deepEqual(
    reportTimeText("2026-12-08", "09:45", "2026-12-08T02:45:00Z", now),
    { observed: "今日 9:45", posted: "11:45" },
  );
  // 翌日に書いた投稿は、投稿の日付も添える
  assert.deepEqual(
    reportTimeText("2026-12-06", "09:45", "2026-12-06T23:30:00Z", now),
    { observed: "12/6(日) 9:45", posted: "昨日 8:30" },
  );
});

test("older and other-year posts are dated", () => {
  assert.equal(
    reportTimeText("2026-12-07", "14:05", "2026-12-07T05:10:00Z", now).observed,
    "昨日 14:05",
  );
  assert.equal(
    reportTimeText("2025-12-30", "10:00", "2025-12-30T01:10:00Z", now).observed,
    "2025/12/30(火) 10:00",
  );
});
