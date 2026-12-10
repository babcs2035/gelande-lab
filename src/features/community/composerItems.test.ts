import assert from "node:assert/strict";
import { test } from "node:test";
import {
  blankItem,
  itemMissing,
  MAX_COMPOSER_PHOTOS,
  missingPlace,
  sortItemsByTime,
  withPhotoMeta,
} from "./composerItems";
import type { CommunityMapData } from "./contract";

const line = (longitude: number) => [
  [longitude, 43],
  [longitude, 43.001],
];
const mapData: CommunityMapData = {
  name: "テスト",
  center: [140, 43],
  courses: [
    { id: "course-a", name: "A", coordinates: line(140), lines: [line(140)] },
    {
      id: "course-b",
      name: "B",
      coordinates: line(140.01),
      lines: [line(140.01)],
    },
  ],
  lifts: [
    {
      id: "lift-a",
      name: "L",
      coordinates: line(140.02),
      lines: [line(140.02)],
      distance: 100,
    },
  ],
} as CommunityMapData;
const timed = (
  item: ReturnType<typeof blankItem>,
  observedTime: string | null,
) => ({ ...item, observedOn: "2026-12-06", observedTime });

test("the photo limit matches the 3x3 day card", () => {
  assert.equal(MAX_COMPOSER_PHOTOS, 9);
});

test("a photo's position fills the nearest course or lift of the chosen kind", () => {
  const taken = { observedOn: "2026-12-06", observedTime: "09:40" };
  const course = withPhotoMeta(
    blankItem("COURSE", "2026-12-10"),
    taken,
    [140.0101, 43.0005],
    mapData,
  );
  assert.equal(course.entry.courseId, "course-b");
  assert.equal(course.entry.liftId, null);
  assert.deepEqual(
    [course.observedOn, course.observedTime, course.timeEdited],
    ["2026-12-06", "09:40", true],
  );
  const lift = withPhotoMeta(
    blankItem("LIFT", "2026-12-10"),
    null,
    [140.0199, 43.0005],
    mapData,
  );
  assert.equal(lift.entry.liftId, "lift-a");
  assert.equal(lift.entry.courseId, null);
  assert.equal(lift.observedTime, null);
});

test("hand-picked targets, places and times survive a photo's metadata", () => {
  const picked = blankItem("COURSE", "2026-12-10", { courseId: "course-a" });
  const next = withPhotoMeta(
    { ...picked, timeEdited: true, observedTime: "08:00" },
    { observedOn: "2026-12-06", observedTime: "09:40" },
    [140.0101, 43.0005],
    mapData,
  );
  assert.equal(next.entry.courseId, "course-a");
  assert.equal(next.entry.longitude, 140.0101);
  assert.deepEqual(
    [next.observedOn, next.observedTime],
    ["2026-12-10", "08:00"],
  );
  const placed = {
    ...picked,
    locationEdited: true,
    entry: { ...picked.entry, longitude: 140, latitude: 43 },
  };
  assert.equal(
    withPhotoMeta(placed, null, [140.01, 43], mapData).entry.longitude,
    140,
  );
});

test("every photo needs a place: a name for course and lift, a point for mogul and park", () => {
  const check = (item: ReturnType<typeof blankItem>, hasPhoto = true) =>
    itemMissing(timed(item, "09:00"), hasPhoto, mapData, "resort", false);
  // 位置情報のない写真（Android の写真選択など）は、対象を選ぶまで送れない
  assert.ok(missingPlace(check(blankItem("COURSE", ""))));
  assert.ok(missingPlace(check(blankItem("LIFT", ""))));
  assert.ok(missingPlace(check(blankItem("MOGUL", ""))));
  assert.ok(missingPlace(check(blankItem("ITEM", ""))));
  // コース・リフトは名前だけで決まる。コブ・パークは名前だけでは決まらない
  assert.deepEqual(
    check(blankItem("COURSE", "", { courseId: "course-a" })),
    {},
  );
  assert.deepEqual(check(blankItem("LIFT", "", { liftId: "lift-a" })), {});
  assert.ok(
    missingPlace(check(blankItem("MOGUL", "", { courseId: "course-a" }))),
  );
  assert.deepEqual(
    check(blankItem("MOGUL", "", { longitude: 140, latitude: 43 })),
    {},
  );
  // コースマップから離れた位置情報は、場所が決まっていない扱いにする
  assert.ok(
    missingPlace(
      check(
        blankItem("COURSE", "", {
          courseId: "course-a",
          longitude: 141,
          latitude: 43,
        }),
      ),
    ),
  );
});

test("status is required only without a photo", () => {
  const course = timed(
    blankItem("COURSE", "", { courseId: "course-a" }),
    "09:00",
  );
  assert.deepEqual(itemMissing(course, true, mapData, "resort", false), {});
  assert.deepEqual(
    Object.keys(itemMissing(course, false, mapData, "resort", false)),
    ["状況"],
  );
  const noTime = timed(course, null);
  assert.ok(itemMissing(noTime, true, mapData, "resort", false).日時);
});

test("items line up by capture time, untimed ones last", () => {
  const a = timed(blankItem("COURSE", ""), "10:05");
  const b = timed(blankItem("COURSE", ""), null);
  const c = timed(blankItem("COURSE", ""), "09:12");
  const d = {
    ...timed(blankItem("COURSE", ""), "23:00"),
    observedOn: "2026-12-05",
  };
  assert.deepEqual(sortItemsByTime([a, b, c, d]), [d, c, a, b]);
});
