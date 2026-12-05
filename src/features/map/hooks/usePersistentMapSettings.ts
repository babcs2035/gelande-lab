"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { MapTileVariant } from "../types";
import type { MapDisplaySettings } from "../utils/mapDisplaySettings";
import {
  DEFAULT_MAP_SETTINGS_STATE,
  getMapSettingsState,
  type MapBackgroundScope,
  setCourseColorMode,
  setShowOpenOnly,
  setMapDisplaySettings as storeMapDisplaySettings,
  setMapTileVariant as storeMapTileVariant,
  subscribeMapSettings,
} from "../utils/mapSettingsStore";

const getServerState = () => DEFAULT_MAP_SETTINGS_STATE;

/**
 * 地図の表示設定。ブラウザに保存し、同じページの全地図で同じ値を見る。
 *
 * 背景（標準／航空写真・白黒／カラー）だけは scope ごとに別の値を持つ。
 * 一覧の地図で変えてもコースの地図は変わらず、逆も同じ。
 * 1 枚の地図が一覧と詳細を行き来するとき（PC のホーム）は、scope を
 * 切り替えるだけでそれぞれの保存値に替わる。
 */
export function usePersistentMapSettings(scope: MapBackgroundScope) {
  const state = useSyncExternalStore(
    subscribeMapSettings,
    getMapSettingsState,
    getServerState,
  );
  const background = state.backgrounds[scope];
  const mapDisplaySettings = useMemo<MapDisplaySettings>(
    () => ({ ...state.settings, monochrome: background.monochrome }),
    [state.settings, background.monochrome],
  );
  const setMapDisplaySettings = useCallback(
    (settings: MapDisplaySettings) => storeMapDisplaySettings(scope, settings),
    [scope],
  );
  const setMapTileVariant = useCallback(
    (variant: MapTileVariant) => storeMapTileVariant(scope, variant),
    [scope],
  );

  return {
    mapDisplaySettings,
    setMapDisplaySettings,
    mapTileVariant: background.tileVariant,
    setMapTileVariant,
    courseColorMode: state.courseColorMode,
    setCourseColorMode,
    showOpenOnly: state.showOpenOnly,
    setShowOpenOnly,
  };
}
