import assert from "node:assert/strict";
import { test } from "node:test";
import type { PublicPost } from "./contract";
import { dayCardTiles, dayKindCounts, groupPostsByDay } from "./dayGroups";

const post = (
  id: string,
  authorId: string,
  observedOn: string,
  observedTime: string,
  kind: "COURSE" | "LIFT" | "MOGUL" | "ITEM" = "COURSE",
  resortId = "resort-a",
) =>
  ({
    id,
    resortId,
    observedOn,
    observedTime,
    createdAt: `${observedOn}T${observedTime}:00.000Z`,
    author: { id: authorId, publicName: authorId },
    entries: [{ kind }],
  }) as unknown as PublicPost;

test("posts by one person on one day at one resort form a single group", () => {
  const groups = groupPostsByDay([
    post("3", "kohei", "2026-12-06", "11:40"),
    post("x", "snow", "2026-12-06", "10:20", "LIFT"),
    post("1", "kohei", "2026-12-06", "09:12"),
    post("2", "kohei", "2026-12-06", "10:05", "MOGUL"),
    post("y", "kohei", "2026-12-05", "15:00"),
    post("z", "kohei", "2026-12-06", "09:30", "COURSE", "resort-b"),
    // 追加ページで同じ投稿が重なっても二重に出さない
    post("1", "kohei", "2026-12-06", "09:12"),
  ]);
  assert.deepEqual(
    groups.map(group => group.posts.map(item => item.id)),
    [["1", "2", "3"], ["x"], ["y"], ["z"]],
  );
});

test("the heading counts each kind in a fixed order", () => {
  const counts = dayKindCounts([
    post("1", "a", "2026-12-06", "09:00", "LIFT"),
    post("2", "a", "2026-12-06", "09:10", "COURSE"),
    post("3", "a", "2026-12-06", "09:20", "MOGUL"),
    post("4", "a", "2026-12-06", "09:30", "COURSE"),
  ]);
  assert.deepEqual(
    counts.map(item => `${item.label} ${item.count}`),
    ["コース 2", "コブ 1", "リフト 1"],
  );
});

test("the card shows nine tiles and folds the rest into the ninth", () => {
  const many = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      post(String(index), "a", "2026-12-06", "09:00"),
    );
  assert.deepEqual(
    [dayCardTiles(many(8)).tiles.length, dayCardTiles(many(8)).more],
    [8, 0],
  );
  assert.deepEqual(
    [dayCardTiles(many(9)).tiles.length, dayCardTiles(many(9)).more],
    [9, 0],
  );
  // 12件なら8件を出し、9件目に残り4件ぶんの「+4」を重ねる
  assert.deepEqual(
    [dayCardTiles(many(12)).tiles.length, dayCardTiles(many(12)).more],
    [9, 4],
  );
});
