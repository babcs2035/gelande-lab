import assert from "node:assert/strict";
import { test } from "node:test";
import type { SlopeSourceData } from "../types";
import { buildSlopeDetailJson, courseToSavePayload } from "./exportFiles";
import { normalizeLevel, sourceDataToCourses } from "./loadSource";

test("normalizeLevel keeps the five supported levels", () => {
  for (const level of ["初級", "初中級", "中級", "中上級", "上級"]) {
    assert.deepEqual(normalizeLevel(level), {
      level,
      raw: level,
      issue: null,
    });
  }
  assert.equal(normalizeLevel("初・中級").level, "初中級");
  assert.equal(normalizeLevel("中・上級").level, "中上級");
});

test("normalizeLevel infers a supported level from included markers", () => {
  assert.equal(normalizeLevel("初心者向け").level, "初級");
  assert.equal(normalizeLevel("初、中級").level, "初中級");
  assert.equal(normalizeLevel("初心者から中級者向け").level, "初中級");
  assert.equal(normalizeLevel("中斜面").level, "中級");
  assert.equal(normalizeLevel("中、上級").level, "中上級");
  assert.equal(normalizeLevel("中級から上級者向け").level, "中上級");
  assert.equal(normalizeLevel("上級者専用").level, "上級");
});

test("normalizeLevel leaves conflicts and unrecognized text blank", () => {
  assert.deepEqual(normalizeLevel("初級または上級"), {
    level: "",
    raw: "初級または上級",
    issue: "conflict",
  });
  assert.deepEqual(normalizeLevel("初心者から上級者まですべて"), {
    level: "",
    raw: "初心者から上級者まですべて",
    issue: "conflict",
  });
  assert.deepEqual(normalizeLevel("エキスパート"), {
    level: "",
    raw: "エキスパート",
    issue: "no-marker",
  });
  assert.deepEqual(normalizeLevel(""), {
    level: "",
    raw: "",
    issue: "empty",
  });
});

test("sourceDataToCourses warns and does not fall back from invalid detail level", () => {
  const source: SlopeSourceData = {
    sourceKind: "curated",
    geojson: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { name: "テストコース", level: "中級" },
          geometry: {
            type: "LineString",
            coordinates: [
              [140, 40],
              [140.01, 40.01],
            ],
          },
        },
      ],
    },
    details: [
      {
        name: "テストコース",
        level: "エキスパート",
      },
    ],
    fileHash: null,
    detailFileHash: null,
  };

  const result = sourceDataToCourses("test-resort", source);

  assert.equal(result.courses[0].detail.level, "");
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /テストコース/);
  assert.match(result.warnings[0], /空欄にしました/);
});

for (const note of ["注意事項\n迂回路あり", ""]) {
  test(`noteを編集・保存・再読込できる: ${JSON.stringify(note)}`, () => {
    const source: SlopeSourceData = {
      sourceKind: "curated",
      geojson: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { name: "テスト" },
            geometry: {
              type: "LineString",
              coordinates: [
                [140, 40],
                [140.01, 40.01],
              ],
            },
          },
        ],
      },
      details: [{ name: "テスト", note: "詳細の備考" }],
      fileHash: null,
      detailFileHash: null,
    };
    const { courses } = sourceDataToCourses("test", source);
    assert.equal(courses[0].detail.note, "詳細の備考");
    courses[0].detail.note = note;
    const payload = courseToSavePayload(courses[0]);
    assert.ok(source.geojson);
    source.geojson.features[0].properties = payload.properties;
    assert.equal(
      JSON.parse(buildSlopeDetailJson("test", courses))[0].note,
      note,
    );
    assert.equal(payload.properties.note, note);
    assert.equal(
      sourceDataToCourses("test", source).courses[0].detail.note,
      note,
    );
  });
}

test("同名の別ルートの詳細を entityId で取り違えずに読む", () => {
  const feature = (entityId: string) => ({
    type: "Feature" as const,
    properties: { entityId, name: "テストコース" },
    geometry: {
      type: "LineString",
      coordinates: [
        [140, 40],
        [140.01, 40.01],
      ],
    },
  });
  const source: SlopeSourceData = {
    sourceKind: "curated",
    geojson: {
      type: "FeatureCollection",
      features: [feature("route-a"), feature("route-b")],
    },
    details: [
      { entityId: "route-b", name: "テストコース", note: "Bの詳細" },
      { entityId: "route-a", name: "テストコース", note: "Aの詳細" },
    ],
    fileHash: null,
    detailFileHash: null,
  };
  const result = sourceDataToCourses("test", source);
  assert.deepEqual(
    result.courses.map(course => course.detail.note),
    ["Aの詳細", "Bの詳細"],
  );
  assert.deepEqual(result.preservedDetails, []);
});

test("「表示しない」を読み込み、付けたコースの slope_before だけに書き戻す", () => {
  const feature = (entityId: string, hidden?: boolean) => ({
    type: "Feature" as const,
    properties: {
      entityId,
      name: entityId,
      ...(hidden ? { hidden: true } : {}),
    },
    geometry: {
      type: "LineString",
      coordinates: [
        [140, 40],
        [140.01, 40.01],
      ],
    },
  });
  const source: SlopeSourceData = {
    sourceKind: "curated",
    geojson: {
      type: "FeatureCollection",
      features: [feature("shown"), feature("hidden", true)],
    },
    details: null,
    fileHash: null,
    detailFileHash: null,
  };
  const { courses } = sourceDataToCourses("test", source);
  assert.deepEqual(
    courses.map(course => course.hidden),
    [false, true],
  );
  const [shown, hidden] = courses.map(courseToSavePayload);
  assert.equal(Object.hasOwn(shown.properties, "hidden"), false);
  assert.equal(hidden.properties.hidden, true);
  assert.equal(Object.hasOwn(hidden.detail, "hidden"), false);
  // 外したら、読み込んだときの値を引きずらない
  const shownAgain = courseToSavePayload({ ...courses[1], hidden: false });
  assert.equal(Object.hasOwn(shownAgain.properties, "hidden"), false);
  // 付けたら、付いていなかったコースにも書く
  assert.equal(
    courseToSavePayload({ ...courses[0], hidden: true }).properties.hidden,
    true,
  );
});
