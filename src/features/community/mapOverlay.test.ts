import assert from "node:assert/strict";
import { test } from "node:test";
import type { CommunityMapData, PublicMapEntry } from "./contract";
import {
  chooseCommunityPeriod,
  describeMarker,
  entryAlert,
  getPeriodStart,
  groupMapEntries,
  type MapEntryGroup,
  markerCategory,
  markerStackOrder,
  resolveMapEntries,
  spreadOffsets,
} from "./mapOverlay";

const entry = (
  id: string,
  opts: Partial<PublicMapEntry> = {},
): PublicMapEntry => ({
  id,
  postId: `post-${id}`,
  kind: "MOGUL",
  observedOn: "2026-10-20",
  observedTime: "10:00",
  authorName: "匿名",
  latitude: 43,
  longitude: 142,
  courseId: null,
  liftId: null,
  targetName: "コースA",
  photo: null,
  photoCount: 0,
  status: null,
  ...opts,
});

const emptyMap: Pick<CommunityMapData, "courses" | "lifts"> = {
  courses: [],
  lifts: [],
};

test("calculates date windows and season edges in Japan time", () => {
  assert.equal(
    getPeriodStart("7d", new Date("2026-10-24T03:00:00Z")),
    "2026-10-18",
  );
  assert.equal(
    getPeriodStart("season", new Date("2026-09-30T14:59:00Z")),
    "2025-10-01",
  );
  assert.equal(
    getPeriodStart("season", new Date("2026-09-30T15:00:00Z")),
    "2026-10-01",
  );
  assert.equal(
    chooseCommunityPeriod("2026-10-18", new Date("2026-10-24T03:00:00Z")),
    "7d",
  );
  assert.equal(
    chooseCommunityPeriod("2026-10-17", new Date("2026-10-24T03:00:00Z")),
    "season",
  );
  assert.equal(
    chooseCommunityPeriod("2025-09-30", new Date("2026-10-24T03:00:00Z")),
    "all",
  );
  assert.equal(
    chooseCommunityPeriod(null, new Date("2026-10-24T03:00:00Z")),
    "all",
  );
});

test("resolves point entries directly and omits target entries without geometry", () => {
  const result = resolveMapEntries(
    [
      entry("point"),
      entry("missing", {
        latitude: null,
        longitude: null,
        kind: "COURSE",
        courseId: "nope",
      }),
    ],
    emptyMap,
  );
  assert.deepEqual(result, [
    { entry: entry("point"), coordinates: [142, 43], targetOnly: false },
  ]);
});

test("uses a distance midpoint on a bent line and the longest disjoint route", () => {
  const data: Pick<CommunityMapData, "courses" | "lifts"> = {
    courses: [
      {
        id: "bent",
        name: "Bent",
        coordinates: [],
        lines: [
          [
            [0, 0],
            [2, 0],
            [2, 2],
          ],
        ],
      },
      {
        id: "split",
        name: "Split",
        coordinates: [],
        lines: [
          [
            [10, 10],
            [10.2, 10],
          ],
          [
            [20, 20],
            [24, 20],
          ],
        ],
      },
    ],
    lifts: [],
  };
  const resolved = resolveMapEntries(
    [
      entry("bent", {
        kind: "COURSE",
        courseId: "bent",
        latitude: null,
        longitude: null,
      }),
      entry("split", {
        kind: "COURSE",
        courseId: "split",
        latitude: null,
        longitude: null,
      }),
    ],
    data,
  );
  assert.deepEqual(
    resolved.map(item => item.coordinates),
    [
      [2, 0],
      [22, 20],
    ],
  );
  assert.ok(resolved.every(item => item.targetOnly));
});

test("uses latitude-scaled line distances and rejects unmappable geometry", () => {
  const data: Pick<CommunityMapData, "courses" | "lifts"> = {
    courses: [
      {
        id: "scaled",
        name: "Scaled",
        coordinates: [],
        lines: [
          [
            [0, 0],
            [1, 0],
          ],
          [
            [0, 80],
            [5, 80],
          ],
        ],
      },
      {
        id: "bad",
        name: "Bad",
        coordinates: [],
        lines: [
          [
            [0, 0],
            [Number.NaN, 1],
          ],
        ],
      },
      {
        id: "short",
        name: "Short",
        coordinates: [],
        lines: [[[1, 1]]],
      },
    ],
    lifts: [],
  };
  const resolved = resolveMapEntries(
    [
      entry("scaled", {
        kind: "COURSE",
        courseId: "scaled",
        latitude: null,
        longitude: null,
      }),
      entry("bad", {
        kind: "COURSE",
        courseId: "bad",
        latitude: null,
        longitude: null,
      }),
      entry("short", {
        kind: "COURSE",
        courseId: "short",
        latitude: null,
        longitude: null,
      }),
      entry("bad-lat", { latitude: 91, longitude: 0 }),
      entry("bad-lng", { latitude: 0, longitude: Number.NaN }),
    ],
    data,
  );
  assert.deepEqual(
    resolved.map(item => item.entry.id),
    ["scaled"],
  );
  assert.deepEqual(resolved[0]?.coordinates, [0.5, 0]);
});

test("groups same target entries, keeping other kinds nearby apart, in newest order", () => {
  const resolved = resolveMapEntries(
    [
      entry("target-old", {
        kind: "COURSE",
        courseId: "c1",
        latitude: null,
        longitude: null,
        observedOn: "2026-10-19",
      }),
      entry("target-new", {
        kind: "COURSE",
        courseId: "c1",
        latitude: null,
        longitude: null,
        observedOn: "2026-10-20",
        photo: { id: "photo", width: 100, height: 80 },
      }),
      entry("nearby", { latitude: 1.0001, longitude: 1.0001 }),
      entry("isolated", { latitude: 1.1, longitude: 1.1 }),
    ],
    {
      courses: [
        {
          id: "c1",
          name: "Course",
          coordinates: [],
          lines: [
            [
              [1, 1],
              [1, 1.001],
            ],
          ],
        },
      ],
      lifts: [],
    },
  );
  const groups = groupMapEntries(
    resolved,
    coordinates => ({ x: coordinates[0] * 10_000, y: coordinates[1] * 10_000 }),
    { width: 20_000, height: 20_000 },
    48,
  );
  const target = groups.find(group =>
    group.posts.some(post => post.entry.id === "target-old"),
  );
  assert.deepEqual(
    target?.posts.map(post => post.entry.id),
    ["target-new", "target-old"],
  );
  assert.equal(target?.category, "COURSE");
  assert.deepEqual(target?.coordinates, [1, 1.0005]);
  assert.ok(target?.posts.every(post => post.targetOnly));
  // 近くても分類の違うコブは別の印
  assert.deepEqual(
    groups
      .find(group => group.posts.some(post => post.entry.id === "nearby"))
      ?.posts.map(post => post.entry.id),
    ["nearby"],
  );
  assert.equal(
    groups.find(group => group.posts.some(post => post.entry.id === "isolated"))
      ?.posts.length,
    1,
  );
});

test("projection distance splits on zoom and culls beyond the viewport margin", () => {
  const points = resolveMapEntries(
    [
      entry("a", { latitude: 0, longitude: 0 }),
      entry("b", { latitude: 0, longitude: 0.001 }),
      entry("far", { latitude: 0, longitude: 1 }),
    ],
    emptyMap,
  );
  const project = (scale: number) => (coordinates: [number, number]) => ({
    x: coordinates[0] * scale,
    y: coordinates[1] * scale,
  });
  const zoomedOut = groupMapEntries(
    points,
    project(1_000),
    { width: 200, height: 200 },
    48,
  );
  const zoomedIn = groupMapEntries(
    points,
    project(100_000),
    { width: 200, height: 200 },
    48,
  );
  assert.equal(
    zoomedOut.find(group => group.posts.length > 1)?.posts.length,
    2,
  );
  assert.deepEqual(
    zoomedIn.flatMap(group => group.posts.map(post => post.entry.id)).sort(),
    ["a", "b"],
  ); // the third point lies outside the 100px culling margin

  const separated = groupMapEntries(
    points.slice(0, 2),
    coordinates => ({
      x: coordinates[0] * 100_000,
      y: coordinates[1] * 100_000,
    }),
    { width: 20_000, height: 200 },
    48,
  );
  assert.equal(separated.length, 2);
});

test("groups close points across spatial hash cell boundaries", () => {
  const points = resolveMapEntries(
    [
      entry("left", { latitude: 0, longitude: 47 }),
      entry("right", { latitude: 0, longitude: 49 }),
    ],
    emptyMap,
  );
  const groups = groupMapEntries(
    points,
    coordinates => ({ x: coordinates[0], y: coordinates[1] }),
    { width: 200, height: 200 },
    48,
  );
  assert.equal(groups.length, 1);
  assert.deepEqual(
    groups[0]?.posts.map(post => post.entry.id),
    ["right", "left"],
  );
});

const at = (
  id: string,
  x: number,
  opts: Partial<PublicMapEntry> = {},
): MapEntryGroup => {
  const item = entry(id, { photo, photoCount: 1, ...opts });
  return {
    key: id,
    category: markerCategory(item),
    coordinates: [x, 0],
    posts: [{ entry: item, coordinates: [x, 0], targetOnly: false }],
  };
};
const photo = { id: "photo-1", width: 160, height: 160 };
const screen = (coordinates: [number, number]) => ({
  x: coordinates[0],
  y: coordinates[1],
});
const point = (id: string, x: number, opts: Partial<PublicMapEntry> = {}) => ({
  entry: entry(id, opts),
  coordinates: [x, 0] as [number, number],
  targetOnly: false,
});
const viewport = { width: 400, height: 400 };

test("status maps to the alert shown on a marker", () => {
  assert.equal(entryAlert("積雪不足"), "caution");
  assert.equal(entryAlert("減速中"), "caution");
  assert.equal(entryAlert("クローズ"), "closed");
  assert.equal(entryAlert("オープン"), null);
  assert.equal(entryAlert(null), null);
});

test("courses are split by status, other kinds by kind", () => {
  assert.equal(markerCategory(entry("a", { kind: "LIFT" })), "LIFT");
  assert.equal(
    markerCategory(entry("a", { kind: "LIFT", status: "クローズ" })),
    "LIFT",
  );
  assert.equal(
    markerCategory(entry("a", { kind: "COURSE", status: "積雪不足" })),
    "COURSE_CAUTION",
  );
  assert.equal(
    markerCategory(entry("a", { kind: "COURSE", status: "クローズ" })),
    "COURSE_CLOSED",
  );
  assert.equal(
    markerCategory(entry("a", { kind: "COURSE", status: "オープン" })),
    "COURSE",
  );
  assert.equal(markerCategory(entry("a", { kind: "COURSE" })), "COURSE");
});

test("lifts, moguls and parks are always icons, even with a photo", () => {
  for (const kind of ["LIFT", "MOGUL", "ITEM"] as const)
    assert.deepEqual(describeMarker(at("a", 0, { kind })), {
      type: "icon",
      kind,
      count: 1,
      approximate: false,
    });
});

test("a course is its photo; a snow-short or closed course is only its status mark", () => {
  assert.deepEqual(describeMarker(at("a", 0, { kind: "COURSE" })), {
    type: "photo",
    photoId: "photo-1",
    count: 1,
    approximate: false,
  });
  assert.deepEqual(
    describeMarker(at("a", 0, { kind: "COURSE", status: "積雪不足" })),
    { type: "status", status: "積雪不足", count: 1, approximate: false },
  );
  assert.deepEqual(
    describeMarker(at("a", 0, { kind: "COURSE", status: "クローズ" })),
    { type: "status", status: "クローズ", count: 1, approximate: false },
  );
  // 写真のないコースは状況の記号 (オープンがあればオープン)
  assert.deepEqual(
    describeMarker(
      at("a", 0, { kind: "COURSE", status: "オープン", photo: null }),
    ),
    { type: "status", status: "オープン", count: 1, approximate: false },
  );
});

test("only the same category is counted together; a snow-short post and a photo at one spot stay two markers", () => {
  const groups = groupMapEntries(
    [
      point("photo-new", 0, {
        kind: "COURSE",
        observedOn: "2026-10-21",
        photo: { ...photo, id: "photo-2" },
      }),
      point("photo-old", 5, { kind: "COURSE", photo }),
      point("short", 2, { kind: "COURSE", status: "積雪不足" }),
      point("lift", 3, { kind: "LIFT" }),
    ],
    screen,
    viewport,
  );
  const byCategory = Object.fromEntries(
    groups.map(group => [group.category, describeMarker(group)]),
  );
  assert.deepEqual(byCategory, {
    COURSE: {
      type: "photo",
      photoId: "photo-2",
      count: 2,
      approximate: false,
    },
    COURSE_CAUTION: {
      type: "status",
      status: "積雪不足",
      count: 1,
      approximate: false,
    },
    LIFT: { type: "icon", kind: "LIFT", count: 1, approximate: false },
  });
});

test("markers are clustered only when they would overlap, without chaining far apart", () => {
  const points = (xs: number[]) => xs.map(x => point(`p${x}`, x));
  // 50px 離れた印は重ならないので、1件ずつ置く
  assert.equal(
    groupMapEntries(points([0, 50, 100]), screen, viewport, 40).length,
    3,
  );
  // 35px おきに並んでも、つないで1つにはしない
  assert.equal(
    groupMapEntries(points([0, 35, 70, 105, 140, 175]), screen, viewport, 40)
      .length,
    3,
  );
});

test("course photos keep one size, so they are counted together a little farther apart than icons", () => {
  // 46px 離れた写真 (44px) は重なるのでまとめ、同じ距離のアイコン (36px) は分けて置く
  const pair = (kind: PublicMapEntry["kind"]) =>
    groupMapEntries(
      [0, 46].map(x => point(`${kind}${x}`, x, { kind, photo })),
      screen,
      viewport,
    ).length;
  assert.equal(pair("COURSE"), 1);
  assert.equal(pair("MOGUL"), 2);
});

test("parks, moguls, courses and lifts stack in that order", () => {
  const order = (
    ["LIFT", "COURSE", "COURSE_CAUTION", "MOGUL", "ITEM"] as const
  ).map(markerStackOrder);
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
});

test("when zoomed in, overlapping markers of different categories move apart by priority", () => {
  const groups = [
    at("lift", 0, { kind: "LIFT" }),
    at("course", 0, { kind: "COURSE" }),
    at("short", 2, { kind: "COURSE", status: "積雪不足" }),
    at("park", 1, { kind: "ITEM" }),
    at("far", 300, { kind: "MOGUL" }),
  ];
  const offsets = spreadOffsets(groups, screen);
  // パークは元の場所、ほかは重ならない所へずらす。離れた印は動かさない
  assert.equal(offsets.has("park"), false);
  assert.equal(offsets.has("far"), false);
  const placed = groups
    .filter(group => group.key !== "far")
    .map(group => {
      const [dx, dy] = offsets.get(group.key) ?? [0, 0];
      // コースの写真は 44px、ほかは 36px
      const size = group.category === "COURSE" ? 44 : 36;
      return { x: group.coordinates[0] + dx, y: dy, size };
    });
  for (const [index, a] of placed.entries())
    for (const b of placed.slice(index + 1)) {
      const apart = (a.size + b.size) / 2;
      assert.ok(
        Math.abs(a.x - b.x) >= apart || Math.abs(a.y - b.y) >= apart,
        `${JSON.stringify(a)} overlaps ${JSON.stringify(b)}`,
      );
    }
  // ずらす量は印1つ分ほど
  for (const [dx, dy] of offsets.values()) assert.ok(Math.hypot(dx, dy) <= 100);
});
