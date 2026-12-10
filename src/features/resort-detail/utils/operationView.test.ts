import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  FinalizedLiftFeature,
  FinalizedResortMapData,
} from "@/lib/finalizedResortGeojsonShared";
import { getHeldOperation, toLiveOperationData } from "./operationView";

const lift = (
  id: string,
  properties: Partial<FinalizedLiftFeature["properties"]>,
): FinalizedLiftFeature =>
  ({
    id,
    name: id,
    coordinates: [
      [140, 42],
      [140.1, 42.1],
    ],
    properties: { name: id, status: null, ...properties },
  }) as FinalizedLiftFeature;

const data = (
  lifts: FinalizedLiftFeature[],
  observedAt = "2026-12-10T09:34:00.000Z",
): FinalizedResortMapData => ({
  courses: null,
  lifts: {
    source: "lift_before",
    baseSource: "lift_before",
    fileName: "resort.geojson",
    observedAt,
    sourceUrls: ["https://example.com/lift"],
    features: lifts,
  },
});

test("a resort without carried-over rows has nothing to announce", () => {
  const plain = data([lift("a", { status: "○" }), lift("b", { status: "×" })]);
  assert.equal(getHeldOperation(plain), null);
  assert.equal(toLiveOperationData(plain), plain);
  assert.equal(getHeldOperation(null), null);
});

test("the carried-over day is called today or yesterday as seen now", () => {
  const held = data([
    lift("a", { status: "○", officialStatus: "×", statusBasis: "day" }),
    lift("b", { status: "×" }),
  ]);
  // 12/10 18:34 JST の取得を、同じ日の 20時 JST に見る
  assert.deepEqual(
    getHeldOperation(held, new Date("2026-12-10T11:00:00.000Z")),
    {
      label: "今日の営業",
      message: "今日(12/10)の営業状況を表示しています",
    },
  );
  // 日付が変わった 0:30 JST に見ると昨日
  assert.deepEqual(
    getHeldOperation(held, new Date("2026-12-10T15:30:00.000Z")),
    {
      label: "昨日の営業",
      message: "昨日(12/10)の営業状況を表示しています",
    },
  );
  // 翌朝 6:35 JST の取得も、朝9時までは 12/10 の営業
  const morning = {
    ...held,
    lifts: held.lifts && {
      ...held.lifts,
      observedAt: "2026-12-10T21:35:00.000Z",
    },
  };
  assert.equal(
    getHeldOperation(morning, new Date("2026-12-10T22:00:00.000Z"))?.message,
    "昨日(12/10)の営業状況を表示しています",
  );
  // 取得が止まって2日以上たったら日付だけ
  assert.deepEqual(
    getHeldOperation(held, new Date("2026-12-12T03:00:00.000Z")),
    {
      label: "12/10の営業",
      message: "12月10日の営業状況を表示しています",
    },
  );
});

test("the live view puts the official status back and keeps the rest", () => {
  const held = data([
    lift("a", { status: "○", officialStatus: "×", statusBasis: "day" }),
    lift("b", { status: "○", officialStatus: null, statusBasis: "day" }),
    lift("c", { status: "△" }),
  ]);
  const live = toLiveOperationData(held);
  assert.deepEqual(
    live?.lifts?.features.map(feature => feature.properties.status),
    ["×", null, "△"],
  );
  // 切り替えのボタンを出し続けられるよう、持ち越しの印は残す
  assert.equal(
    getHeldOperation(live, new Date("2026-12-10T11:00:00.000Z"))?.label,
    "今日の営業",
  );
  // 同じデータからは同じものを返す（描き直しを増やさない）
  assert.equal(toLiveOperationData(held), live);
  assert.equal(held.lifts?.features[0].properties.status, "○");
});
