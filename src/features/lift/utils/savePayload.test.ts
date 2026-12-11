import assert from "node:assert/strict";
import { test } from "node:test";
import type { LiftSourceData } from "../types";
import { collectLiftChanges } from "./diff";
import { sourceDataToLifts } from "./loadSource";
import { liftToSavePayload } from "./savePayload";

test("「表示しない」を読み込み、付けたリフトの lift_before だけに書き戻す", () => {
  const feature = (entityId: string, hidden?: boolean) => ({
    type: "Feature" as const,
    properties: {
      entityId,
      name: entityId,
      aerialway: "chair_lift",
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
  const source: LiftSourceData = {
    geojson: {
      type: "FeatureCollection",
      features: [feature("shown"), feature("hidden", true)],
    },
    details: null,
    fileHash: null,
  };
  const { lifts } = sourceDataToLifts("test", source);
  assert.deepEqual(
    lifts.map(lift => lift.hidden),
    [false, true],
  );
  // 読み込んだままなら、変更なし・元の properties のまま
  for (const lift of lifts)
    assert.deepEqual(collectLiftChanges(lift).fieldChanges, []);
  const [shown, hidden] = lifts.map(liftToSavePayload);
  assert.equal(Object.hasOwn(shown.properties, "hidden"), false);
  assert.equal(hidden.properties.hidden, true);
  assert.equal(hidden.properties.aerialway, "chair_lift");
  // 外したら、読み込んだときの値を引きずらない
  const shownAgain = { ...lifts[1], hidden: false };
  assert.equal(
    Object.hasOwn(liftToSavePayload(shownAgain).properties, "hidden"),
    false,
  );
  assert.deepEqual(collectLiftChanges(shownAgain).fieldChanges, [
    {
      key: "hidden",
      label: "サイトでの表示",
      before: "表示しない",
      after: "表示する",
    },
  ]);
});
