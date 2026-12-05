import assert from "node:assert/strict";
import test from "node:test";
import type { MapSkiResort } from "@/types/skiResorts";
import { isReorderOnly, sortCompareResorts } from "./compareSort";

const mapResort = (
  id: string,
  nameJa: string,
  prefecture: string,
  total: number | null,
) =>
  ({
    id,
    nameJa,
    prefecture,
    latitude: 36,
    longitude: 138,
    operatingCounts: { courseDistance: total === null ? null : { total } },
  }) as unknown as MapSkiResort;

const sortable = new Map(
  [
    mapResort("naeba", "苗場", "新潟県", 20000),
    mapResort("rusutsu", "ルスツ", "北海道", 42000),
    mapResort("happo", "八方尾根", "長野県", 33000),
  ].map(resort => [resort.id, resort]),
);
const resorts = [
  { id: "happo" },
  { id: "unknown" },
  { id: "naeba" },
  { id: "rusutsu" },
];
const ids = (list: { id: string }[]) => list.map(resort => resort.id);

test("選んだ順はそのまま", () => {
  assert.deepEqual(
    ids(
      sortCompareResorts(resorts, sortable, "custom", null, "distance", null),
    ),
    ["happo", "unknown", "naeba", "rusutsu"],
  );
});

test("総滑走距離が長い順。地図用のデータが無いスキー場は末尾", () => {
  assert.deepEqual(
    ids(
      sortCompareResorts(
        resorts,
        sortable,
        "totalDistance",
        null,
        "distance",
        null,
      ),
    ),
    ["rusutsu", "happo", "naeba", "unknown"],
  );
});

test("都道府県順は見出しでまとめず、北から 1 列に並べる", () => {
  assert.deepEqual(
    ids(
      sortCompareResorts(
        resorts,
        sortable,
        "prefecture",
        null,
        "distance",
        null,
      ),
    ),
    ["rusutsu", "naeba", "happo", "unknown"],
  );
});

test("料金が安い順。金額が無いスキー場は後ろ", () => {
  const prices = new Map([
    ["happo", 8000],
    ["naeba", 6000],
  ]);
  assert.deepEqual(
    ids(
      sortCompareResorts(
        resorts,
        sortable,
        "liftPrice",
        null,
        "distance",
        prices,
      ),
    ),
    ["naeba", "happo", "rusutsu", "unknown"],
  );
});

test("同じ組み合わせで順番だけ変わったときだけ並べ直しとみなす", () => {
  assert.equal(isReorderOnly(["a", "b"], ["b", "a"]), true);
  assert.equal(isReorderOnly(["a", "b"], ["a", "b"]), false);
  assert.equal(isReorderOnly(["a", "b"], ["a", "c"]), false);
  assert.equal(isReorderOnly(["a", "b"], ["a", "b", "c"]), false);
});
