import assert from "node:assert/strict";
import test from "node:test";
import type { MapCourse } from "@prisma/client";
import {
  elevationRange,
  entityFeature,
  liftAttributes,
  mapDocumentKind,
  splitDerivedFeature,
  splitFeature,
} from "./canonicalCodec";
import {
  summarizeCourseElevation,
  summarizeOperationEntities,
} from "./operations";

test("numeric tower counts and construction years survive legacy imports", () => {
  assert.equal(liftAttributes({ towers: 19, year: 1995 }).towers, "19");
  assert.equal(liftAttributes({ towers: 19, year: 1995 }).year, "1995");
  assert.equal(liftAttributes({ towers: "19", year: "1995年" }).year, "1995年");
  assert.equal(liftAttributes({ towers: null, year: null }).year, null);
});

test("course attributes named like lift columns remain round-trippable", () => {
  const split = splitFeature(
    {
      type: "Feature",
      geometry: null,
      properties: { name: "OSM", type: "route" },
    },
    "resorts-temporary/slope_before_osm/sample.geojson",
    0,
  );
  assert.equal(split.properties.type, "route");
});

test("geometry is kept once and map metrics are extracted into numeric columns", () => {
  const feature = {
    type: "Feature" as const,
    properties: {
      entityId: "a",
      name: "A",
      level: "初級",
      distance: 100,
      avg: 10,
      max: 20,
      note: "林間",
      custom: "preserve",
    },
    geometry: {
      type: "LineString",
      coordinates: [
        [140, 43],
        [140.1, 43.1],
      ],
    },
  };
  const base = splitFeature(
    feature,
    "resorts-temporary/slope_before/sample.geojson",
    0,
  );
  assert.equal(base.id, "a");
  assert.equal(base.fields.distance, null);
  assert.equal(base.properties.avg, undefined);
  assert.equal(base.properties.max, undefined);
  assert.equal(base.properties.name, undefined);
  assert.equal(base.properties.distance, undefined);
  assert.equal(base.metadata.geometry, undefined);
  assert.equal(base.properties.custom, "preserve");
  const derived = splitDerivedFeature(
    {
      ...feature,
      properties: {
        ...feature.properties,
        horizontal_dist_map: 90,
        slope_dist_map: 100,
        elevation_diff_map: 30,
        avg_slope_deg_map: 12,
        max_slope_deg_map: 20,
        slope_deg: [999],
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [140, 43, 1000],
          [140.1, 43.1, 970],
        ],
      },
    },
    0,
  );
  assert.equal(derived.horizontalDistance, 90);
  assert.equal(derived.calculatedMaxSlope, 20);
  assert.equal(derived.elevationReady, true);
  assert.equal(derived.minElevation, 970);
  assert.equal(derived.maxElevation, 1000);
  assert.equal(derived.derivedProperties.slope_deg, undefined);
  assert.equal(derived.derivedProperties.horizontal_dist_map, undefined);
  assert.equal(derived.derivedProperties.distance, undefined);
  const row = {
    id: base.id,
    sourceKind: "curated",
    ...base.fields,
    ...derived,
    geometry: base.geometry,
    properties: base.properties,
    featureMetadata: base.metadata,
  } as unknown as MapCourse;
  assert.deepEqual(entityFeature(row).geometry, feature.geometry);
  assert.deepEqual(entityFeature(row, true).geometry, derived.derivedGeometry);
  assert.equal(entityFeature(row, true).properties?.slope_dist_map, 100);
  for (const key of ["distance", "avg", "max"]) {
    assert.equal(
      Object.hasOwn(entityFeature(row).properties ?? {}, key),
      false,
    );
  }
});

test("「表示しない」は列で持ち、付けた行の文書にだけ hidden を出す", () => {
  const feature = (properties: Record<string, unknown>) => ({
    type: "Feature" as const,
    properties: { entityId: "a", name: "A", ...properties },
    geometry: {
      type: "LineString",
      coordinates: [
        [140, 43, 1000],
        [140.1, 43.1, 970],
      ],
    },
  });
  const key = "resorts-temporary/slope_before/sample.geojson";
  const hidden = splitFeature(feature({ hidden: true }), key, 0);
  assert.equal(hidden.hidden, true);
  assert.equal(Object.hasOwn(hidden.properties, "hidden"), false);
  assert.equal(splitFeature(feature({}), key, 0).hidden, false);
  // true 以外（文字列など）は付けた扱いにしない
  assert.equal(splitFeature(feature({ hidden: "true" }), key, 0).hidden, false);
  const derived = splitDerivedFeature(feature({ hidden: true }), 0);
  assert.equal(Object.hasOwn(derived.derivedProperties, "hidden"), false);
  const row = (hiddenAt: Date | null) =>
    ({
      id: hidden.id,
      sourceKind: "curated",
      ...hidden.fields,
      ...derived,
      geometry: hidden.geometry,
      // 古い版が properties に残した hidden は、列が無ければ出さない
      properties: { ...hidden.properties, hidden: true },
      featureMetadata: hidden.metadata,
      hiddenAt,
    }) as unknown as MapCourse;
  assert.equal(entityFeature(row(new Date())).properties?.hidden, true);
  assert.equal(entityFeature(row(new Date()), true).properties?.hidden, true);
  for (const derivedDocument of [false, true])
    assert.equal(
      Object.hasOwn(
        entityFeature(row(null), derivedDocument).properties ?? {},
        "hidden",
      ),
      false,
    );
});

const entity = (id: string, status: string | null, options = {}) => ({
  id,
  name: id,
  groupId: id,
  status,
  crawledNames: [id],
  elevationReady: true,
  hasStatusSource: true,
  ...options,
});
test("course operations count only mapped logical groups and ignore old official summaries", () => {
  const rows = [
    entity("a1", "○", { groupId: "A" }),
    entity("a2", "×", { groupId: "A" }),
    entity("b1", "○", { groupId: "B" }),
    entity("b2", "×", { groupId: "B" }),
    entity("C", "○"),
    entity("D", "△"),
    entity("E", "○"),
    entity("F", "○"),
    entity("G", "×"),
    entity("H", "×"),
    entity("I", "×"),
    entity("J", "○", { crawledNames: [] }),
    entity("K", "○", { crawledNames: [] }),
  ];
  assert.deepEqual(
    summarizeOperationEntities(
      rows.map(row => ({ ...row, elevationReady: false })),
      "course",
      99,
    ),
    {
      active: 6,
      total: 9,
      source: "mapping",
    },
  );
});

test("multiple map groups mapped to one official item count separately", () => {
  assert.deepEqual(
    summarizeOperationEntities(
      [
        entity("map-a", "○", { crawledNames: ["official"] }),
        entity("map-b", "○", { crawledNames: ["official"] }),
      ],
      "course",
      99,
    ),
    { active: 2, total: 2, source: "mapping" },
  );
});

test("course unknown status makes active unknown and empty map uses basic fallback", () => {
  assert.deepEqual(
    summarizeOperationEntities(
      [entity("known", "○"), entity("unknown", null)],
      "course",
      9,
    ),
    { active: null, total: 2, source: "mapping" },
  );
  assert.deepEqual(summarizeOperationEntities([], "course", 9), {
    active: null,
    total: 9,
    source: "basic",
  });
});

test("map without any mapping counts all group IDs as unknown", () => {
  const rows = [
    entity("a1", null, { groupId: "A" }),
    entity("a2", null, { groupId: "A" }),
    entity("b", null),
    entity("c", null, { name: "b" }),
    entity("無名_1", null),
    entity("名前不明", null),
  ].map(row => ({ ...row, crawledNames: [], hasStatusSource: false }));
  assert.deepEqual(summarizeOperationEntities(rows, "course", 99), {
    active: null,
    total: 5,
    source: "map",
  });
  assert.deepEqual(
    summarizeOperationEntities(
      rows.map(row => ({ ...row, elevationReady: false })),
      "course",
      9,
    ),
    { active: null, total: 5, source: "map" },
  );
  assert.deepEqual(
    summarizeOperationEntities(
      [entity("a", "○", { crawledNames: [] }), entity("b", null)].map(row => ({
        ...row,
        crawledNames: [],
      })),
      "lift",
      99,
    ),
    { active: null, total: 2, source: "map" },
  );
  assert.deepEqual(summarizeOperationEntities([], "course", 0), {
    active: null,
    total: null,
    source: "basic",
  });
});
test("lifts count only mapped equipment and keep missing mapped status unknown", () => {
  assert.deepEqual(
    summarizeOperationEntities(
      [
        entity("a", "○", { name: "リフト" }),
        entity("b", "△", { name: "リフト" }),
        entity("c", "×"),
        entity("d", null),
        entity("e", "○", { crawledNames: [] }),
      ],
      "lift",
      99,
    ),
    { active: null, total: 4, source: "mapping" },
  );
});

test("unmapped courses do not hide known closures in the list", () => {
  const mapped = Array.from({ length: 9 }, (_, i) =>
    entity(`course-${i}`, "×"),
  );
  const rows = [
    ...mapped,
    entity("duplicate-section", "×", { groupId: "course-1" }),
    ...Array.from({ length: 4 }, (_, i) =>
      entity(`unmapped-${i}`, null, { crawledNames: [] }),
    ),
  ];
  assert.deepEqual(summarizeOperationEntities(rows, "course", 13), {
    active: 0,
    total: 9,
    source: "mapping",
  });
  mapped[0].status = "○";
  mapped[2].status = "△";
  assert.deepEqual(summarizeOperationEntities(rows, "course", 13), {
    active: 2,
    total: 9,
    source: "mapping",
  });
  mapped[3].status = null;
  assert.deepEqual(summarizeOperationEntities(rows, "course", 13), {
    active: null,
    total: 9,
    source: "mapping",
  });
});

test("unmapped lifts do not hide known equipment states", () => {
  assert.deepEqual(
    summarizeOperationEntities(
      [
        entity("a", "○"),
        entity("b", "×"),
        entity("unmapped", null, { crawledNames: [] }),
        entity("blank", null, { crawledNames: [" "] }),
      ],
      "lift",
      99,
    ),
    { active: 1, total: 2, source: "mapping" },
  );
});
test("only map, mapping and detail document families are virtualized", () => {
  assert.equal(
    mapDocumentKind("resorts-temporary/slope_10m_osm/sample.geojson")
      ?.primaryKey,
    "resorts-temporary/slope_before_osm/sample.geojson",
  );
  assert.equal(
    mapDocumentKind("resorts-temporary/latest_status_mapping/sample.json")
      ?.mapping,
    true,
  );
  assert.equal(
    mapDocumentKind("resorts-temporary/slope_detail/sample.json")?.detail,
    true,
  );
  assert.equal(
    mapDocumentKind("resorts-temporary/latest_data/sample.json"),
    null,
  );
  assert.equal(mapDocumentKind("reviews/sample/detail.json"), null);
});

test("elevation range reads only numeric altitudes of line strings", () => {
  assert.deepEqual(
    elevationRange({
      type: "LineString",
      coordinates: [
        [140, 43, 812.4],
        [140, 43],
        [140, 43, 655.6],
      ],
    }),
    { minElevation: 655.6, maxElevation: 812.4 },
  );
  assert.deepEqual(
    elevationRange({ type: "LineString", coordinates: [[140, 43]] }),
    { minElevation: null, maxElevation: null },
  );
  assert.deepEqual(
    elevationRange({ type: "Point", coordinates: [140, 43, 900] }),
    { minElevation: null, maxElevation: null },
  );
});

test("resort elevation uses the highest and lowest course points", () => {
  assert.deepEqual(
    summarizeCourseElevation([
      { minElevation: 600.4, maxElevation: 990.6 },
      { minElevation: 421.6, maxElevation: 700 },
      { minElevation: null, maxElevation: null },
    ]),
    { top: 991, base: 422 },
  );
  assert.equal(
    summarizeCourseElevation([{ minElevation: null, maxElevation: null }]),
    null,
  );
  assert.equal(summarizeCourseElevation([]), null);
});
