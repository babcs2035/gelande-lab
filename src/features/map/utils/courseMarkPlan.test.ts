import assert from "node:assert/strict";
import { test } from "node:test";
import type { FinalizedCourseFeature } from "@/lib/finalizedResortGeojsonShared";
import { buildCourseLabelPlans, type CourseStatusKind } from "./courseMarkPlan";

const statusKind = (status: string | null): CourseStatusKind =>
  status === "○"
    ? "open"
    : status === "△"
      ? "limited"
      : status === "×"
        ? "closed"
        : "unknown";

// 緯度 0 付近では 0.001° ≒ 111m
const course = (
  overrides: Partial<FinalizedCourseFeature> & {
    id: string;
    coordinates: number[][];
    status?: string | null;
  },
): FinalizedCourseFeature =>
  ({
    displayName: "ホリデー",
    name: "ホリデー",
    groupId: "g",
    sectionName: null,
    ...overrides,
    properties: { status: "status" in overrides ? overrides.status : "○" },
  }) as unknown as FinalizedCourseFeature;

const build = (courses: FinalizedCourseFeature[], lifts: number[][][] = []) =>
  buildCourseLabelPlans({
    courses,
    lifts: lifts.map((coordinates, index) => ({
      id: `l${index}`,
      coordinates,
    })),
    getStatus: item => statusKind(item.properties.status),
  });

test("区間はつないで 1 本にし、全区間が同じ状況なら印は 1 つ", () => {
  const [plan] = build([
    course({
      id: "s2",
      sectionName: "区間2",
      coordinates: [
        [0.002, 0],
        [0.004, 0],
      ],
    }),
    course({
      id: "s1",
      sectionName: "区間1",
      coordinates: [
        [0, 0],
        [0.002, 0],
      ],
    }),
  ]);
  assert.ok(plan);
  assert.equal(plan.uniformStatus, "open");
  assert.equal(plan.nameCoordinates.length, 3);
  assert.equal(plan.runs.length, 1);
  assert.equal(plan.runs[0]?.coordinates.length, 3);
});

test("上部だけ滑れるコースは、状況の続く区間ごとに印を分け、名前には印を付けない", () => {
  const [plan] = build([
    course({
      id: "s1",
      sectionName: "区間1",
      status: "○",
      coordinates: [
        [0, 0],
        [0.002, 0],
      ],
    }),
    course({
      id: "s2",
      sectionName: "区間2",
      status: "○",
      coordinates: [
        [0.002, 0],
        [0.004, 0],
      ],
    }),
    course({
      id: "s3",
      sectionName: "区間3",
      status: "×",
      coordinates: [
        [0.004, 0],
        [0.006, 0],
      ],
    }),
  ]);
  assert.ok(plan);
  assert.equal(plan.uniformStatus, null);
  assert.deepEqual(
    plan.runs.map(run => [run.id, run.status]),
    [
      ["s1+s2", "open"],
      ["s3", "closed"],
    ],
  );
});

test("不明の区間には印を置かない", () => {
  const [plan] = build([
    course({
      id: "s1",
      sectionName: "区間1",
      status: null,
      coordinates: [
        [0, 0],
        [0.002, 0],
      ],
    }),
  ]);
  assert.equal(plan?.uniformStatus, null);
  assert.equal(plan?.runs.length, 0);
});

test("別ルートはいちばん長いルートだけを使う", () => {
  const [plan] = build([
    course({
      id: "r1",
      routeKey: "g:route:1",
      groupKind: "routes",
      coordinates: [
        [0, 0],
        [0.001, 0],
      ],
    }),
    course({
      id: "r2",
      routeKey: "g:route:2",
      groupKind: "routes",
      status: "×",
      coordinates: [
        [0, 0.01],
        [0.003, 0.01],
      ],
    }),
  ]);
  assert.equal(plan?.uniformStatus, "closed");
  assert.deepEqual(
    plan?.runs.map(run => run.id),
    ["r2"],
  );
});

test("印の置き場所は、他の線が横切る所を避けて中ほどから選ぶ", () => {
  const [plan] = build(
    [
      course({
        id: "c",
        coordinates: [
          [0, 0],
          [0.01, 0],
        ],
      }),
    ],
    // 真ん中を縦に横切るリフト
    [
      [
        [0.005, -0.005],
        [0.005, 0.005],
      ],
    ],
  );
  const best = plan?.runs[0]?.positions[0];
  assert.ok(best);
  assert.notEqual(best.fraction, 0.5);
  assert.ok(best.clearanceM >= 100);
});
