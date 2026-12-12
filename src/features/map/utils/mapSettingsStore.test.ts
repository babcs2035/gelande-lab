import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  ALL_COURSE_STATUSES,
  DEFAULT_MAP_DISPLAY_SETTINGS,
  OPEN_COURSE_STATUSES,
} from "./mapDisplaySettings";
import {
  DEFAULT_MAP_BACKGROUNDS,
  getMapSettingsState,
  resetMapSettingsStateForTest,
  resetShowOpenOnly,
  setMapDisplaySettings,
  setMapTileVariant,
  setShowOpenOnly,
  subscribeMapSettings,
} from "./mapSettingsStore";

const stored = new Map<string, string>();
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        stored.set(key, value);
      },
      removeItem: (key: string) => {
        stored.delete(key);
      },
    },
  },
});

beforeEach(() => {
  stored.clear();
  resetMapSettingsStateForTest();
});

test("背景の既定は、一覧の地図が標準・カラー、コースの地図が航空写真・白黒", () => {
  assert.deepEqual(getMapSettingsState().backgrounds, {
    overview: { tileVariant: "pale", monochrome: false },
    resort: { tileVariant: "photo", monochrome: true },
  });
});

test("全地図で 1 つだった以前の背景の保存値は引き継がない", () => {
  stored.set("rusutsu.mapTileVariant.v1", "photo");
  stored.set(
    "rusutsu.mapDisplaySettings.v1",
    JSON.stringify({
      ...DEFAULT_MAP_DISPLAY_SETTINGS,
      monochrome: false,
      showLiftNames: false,
    }),
  );
  const state = getMapSettingsState();
  assert.deepEqual(state.backgrounds, DEFAULT_MAP_BACKGROUNDS);
  // 背景以外の設定は以前の保存値のまま
  assert.equal(state.settings.showLiftNames, false);
});

test("背景は一覧の地図とコースの地図で別々に保存し、読み直しても残る", () => {
  setMapTileVariant("overview", "photo");
  setMapDisplaySettings("resort", {
    ...DEFAULT_MAP_DISPLAY_SETTINGS,
    monochrome: false,
    showCourseNames: false,
  });
  const expected = {
    overview: { tileVariant: "photo", monochrome: false },
    resort: { tileVariant: "photo", monochrome: false },
  };
  assert.deepEqual(getMapSettingsState().backgrounds, expected);

  setMapTileVariant("resort", "pale");
  resetMapSettingsStateForTest();
  const reloaded = getMapSettingsState();
  assert.deepEqual(reloaded.backgrounds, {
    ...expected,
    resort: { tileVariant: "pale", monochrome: false },
  });
  // コースの表示項目は全地図で共有する
  assert.equal(reloaded.settings.showCourseNames, false);
});

test("壊れた保存値は既定に戻し、変更は開いている全地図へ知らせる", () => {
  stored.set(
    "rusutsu.mapBackgrounds.v1",
    JSON.stringify({ overview: { tileVariant: "satellite" }, resort: 1 }),
  );
  assert.deepEqual(getMapSettingsState().backgrounds, DEFAULT_MAP_BACKGROUNDS);

  let calls = 0;
  const unsubscribe = subscribeMapSettings(() => {
    calls += 1;
  });
  setMapTileVariant("overview", "photo");
  // 同じ値では知らせない
  setMapTileVariant("overview", "photo");
  unsubscribe();
  setMapTileVariant("overview", "pale");
  assert.equal(calls, 1);
});

test("「営業中のみ」は保存せず、スキー場を開いたら切って全部のコースを出す", () => {
  stored.set("rusutsu.mapShowOpenOnly.v1", "true");
  assert.equal(getMapSettingsState().showOpenOnly, false);
  assert.equal(stored.has("rusutsu.mapShowOpenOnly.v1"), false);

  setMapDisplaySettings("resort", {
    ...getMapSettingsState().settings,
    courseStatuses: OPEN_COURSE_STATUSES,
  });
  setShowOpenOnly(true);
  assert.equal(stored.has("rusutsu.mapShowOpenOnly.v1"), false);

  resetShowOpenOnly();
  assert.equal(getMapSettingsState().showOpenOnly, false);
  assert.deepEqual(
    getMapSettingsState().settings.courseStatuses,
    ALL_COURSE_STATUSES,
  );
});
