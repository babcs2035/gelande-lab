import type { CourseColorMode, MapTileVariant } from "../types";
import {
  ALL_COURSE_STATUSES,
  DEFAULT_MAP_DISPLAY_SETTINGS,
  type MapDisplaySettings,
} from "./mapDisplaySettings";

// 地図の表示設定をブラウザ (localStorage) に保存し、画面遷移でリセットされないようにする。
// 同じページに地図が何枚あっても 1 つの値を見るよう、モジュール内に 1 つだけ持つ。

/**
 * 背景（標準／航空写真・白黒／カラー）を覚える単位。
 *
 * - overview: スキー場を探す地図（ホームの一覧・比較のアクセス）
 * - resort: コースとリフトを出す地図（詳細・比較のゲレンデ・コース比較・現地レポート）
 *
 * 用途が違うので既定も保存も分ける。コースの表示項目や色分けは全地図で共有する。
 */
export type MapBackgroundScope = "overview" | "resort";
export type MapBackground = {
  tileVariant: MapTileVariant;
  monochrome: boolean;
};

export const DEFAULT_MAP_BACKGROUNDS: Record<
  MapBackgroundScope,
  MapBackground
> = {
  // 地名と道路が読める標準地図をカラーで出す
  overview: { tileVariant: "pale", monochrome: false },
  // 地形が分かる航空写真を白黒にして、コースの色だけが目に入るようにする
  resort: { tileVariant: "photo", monochrome: true },
};

export type MapSettingsState = {
  /** monochrome は backgrounds 側が持つので、ここの値は使わない */
  settings: MapDisplaySettings;
  backgrounds: Record<MapBackgroundScope, MapBackground>;
  courseColorMode: CourseColorMode;
  showOpenOnly: boolean;
};

const SETTINGS_KEY = "rusutsu.mapDisplaySettings.v1";
// 全地図で 1 つだった "rusutsu.mapTileVariant.v1" と settings.monochrome は読まない。
// 画面ごとの既定へ戻すため、以前の保存は引き継がない。
const BACKGROUNDS_KEY = "rusutsu.mapBackgrounds.v1";
const COURSE_COLOR_MODE_KEY = "rusutsu.courseColorMode.v1";
// 「営業中のみ」は保存しない（スキー場を開くたびにオフから始める）。以前の保存は読まずに消す
const LEGACY_SHOW_OPEN_ONLY_KEY = "rusutsu.mapShowOpenOnly.v1";

export const DEFAULT_MAP_SETTINGS_STATE: MapSettingsState = {
  settings: DEFAULT_MAP_DISPLAY_SETTINGS,
  backgrounds: DEFAULT_MAP_BACKGROUNDS,
  // コースの色分けは斜度（詳細・比較で使う既定）
  courseColorMode: "slope",
  // 「営業中のみ」は既定で切っている
  showOpenOnly: false,
};

function readItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    // プライベートモードなどで読めないときは既定値を使う
    return null;
  }
}

function writeItem(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // プライベートモード・容量超過などの書き込み失敗は無視する
  }
}

function readJson(key: string): unknown {
  const raw = readItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function readSettings(): MapDisplaySettings {
  const parsed = readJson(SETTINGS_KEY) as Partial<MapDisplaySettings> | null;
  if (!parsed || typeof parsed !== "object") {
    return DEFAULT_MAP_DISPLAY_SETTINGS;
  }
  // 将来の項目追加に備え、欠けたキーはデフォルトで埋める
  return {
    ...DEFAULT_MAP_DISPLAY_SETTINGS,
    ...parsed,
    courseStatuses: {
      ...DEFAULT_MAP_DISPLAY_SETTINGS.courseStatuses,
      ...parsed.courseStatuses,
    },
  };
}

function readBackground(value: unknown, fallback: MapBackground) {
  const stored = (value ?? {}) as Partial<MapBackground>;
  return {
    tileVariant:
      stored.tileVariant === "pale" || stored.tileVariant === "photo"
        ? stored.tileVariant
        : fallback.tileVariant,
    monochrome:
      typeof stored.monochrome === "boolean"
        ? stored.monochrome
        : fallback.monochrome,
  };
}

function readBackgrounds(): Record<MapBackgroundScope, MapBackground> {
  const parsed = readJson(BACKGROUNDS_KEY) as Partial<
    Record<MapBackgroundScope, unknown>
  > | null;
  if (!parsed || typeof parsed !== "object") return DEFAULT_MAP_BACKGROUNDS;
  return {
    overview: readBackground(parsed.overview, DEFAULT_MAP_BACKGROUNDS.overview),
    resort: readBackground(parsed.resort, DEFAULT_MAP_BACKGROUNDS.resort),
  };
}

function removeItem(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // 保存が禁止されていても地図は使える
  }
}

function readState(): MapSettingsState {
  removeItem(LEGACY_SHOW_OPEN_ONLY_KEY);
  const courseColorMode = readItem(COURSE_COLOR_MODE_KEY);
  return {
    settings: readSettings(),
    backgrounds: readBackgrounds(),
    courseColorMode:
      courseColorMode === "difficulty" || courseColorMode === "slope"
        ? courseColorMode
        : DEFAULT_MAP_SETTINGS_STATE.courseColorMode,
    showOpenOnly: false,
  };
}

let state: MapSettingsState | null = null;
const listeners = new Set<() => void>();

/** ブラウザでの現在値。最初の 1 回だけ保存値を読む */
export function getMapSettingsState(): MapSettingsState {
  state ??= readState();
  return state;
}

export function subscribeMapSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 変わった項目だけ保存し、同じページの全地図へ知らせる */
function setState(next: MapSettingsState): void {
  const previous = getMapSettingsState();
  state = next;
  if (next.settings !== previous.settings) {
    writeItem(SETTINGS_KEY, JSON.stringify(next.settings));
  }
  if (next.backgrounds !== previous.backgrounds) {
    writeItem(BACKGROUNDS_KEY, JSON.stringify(next.backgrounds));
  }
  if (next.courseColorMode !== previous.courseColorMode) {
    writeItem(COURSE_COLOR_MODE_KEY, next.courseColorMode);
  }
  for (const listener of listeners) listener();
}

function withBackground(
  current: MapSettingsState,
  scope: MapBackgroundScope,
  background: Partial<MapBackground>,
): MapSettingsState["backgrounds"] {
  const previous = current.backgrounds[scope];
  const next = { ...previous, ...background };
  if (
    next.tileVariant === previous.tileVariant &&
    next.monochrome === previous.monochrome
  ) {
    return current.backgrounds;
  }
  return { ...current.backgrounds, [scope]: next };
}

export function setMapTileVariant(
  scope: MapBackgroundScope,
  tileVariant: MapTileVariant,
): void {
  const current = getMapSettingsState();
  const backgrounds = withBackground(current, scope, { tileVariant });
  if (backgrounds !== current.backgrounds) {
    setState({ ...current, backgrounds });
  }
}

/** 白黒／カラーは scope の背景へ、それ以外は全地図で共有する設定へ保存する */
export function setMapDisplaySettings(
  scope: MapBackgroundScope,
  settings: MapDisplaySettings,
): void {
  const current = getMapSettingsState();
  setState({
    ...current,
    settings,
    backgrounds: withBackground(current, scope, {
      monochrome: settings.monochrome,
    }),
  });
}

export function setCourseColorMode(courseColorMode: CourseColorMode): void {
  const current = getMapSettingsState();
  if (courseColorMode !== current.courseColorMode) {
    setState({ ...current, courseColorMode });
  }
}

export function setShowOpenOnly(showOpenOnly: boolean): void {
  const current = getMapSettingsState();
  if (showOpenOnly !== current.showOpenOnly) {
    setState({ ...current, showOpenOnly });
  }
}

/**
 * スキー場を開いたときに呼ぶ。「営業中のみ」を切り、コースの ○△×・不明を全部出す状態に戻す。
 * 前のスキー場で付けたまま、別のスキー場でコースが出ないと思わせないため。
 */
export function resetShowOpenOnly(): void {
  const current = getMapSettingsState();
  const statuses = current.settings.courseStatuses;
  const allShown = Object.entries(ALL_COURSE_STATUSES).every(
    ([status, shown]) => statuses[status as keyof typeof statuses] === shown,
  );
  if (!current.showOpenOnly && allShown) return;
  setState({
    ...current,
    showOpenOnly: false,
    settings: allShown
      ? current.settings
      : { ...current.settings, courseStatuses: ALL_COURSE_STATUSES },
  });
}

/** 試験用。保存値を読み直す */
export function resetMapSettingsStateForTest(): void {
  state = null;
}
