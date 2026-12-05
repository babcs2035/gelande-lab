"use client";

import { useMemo } from "react";
import type { FinalizedResortMapData } from "@/lib/finalizedResortGeojsonShared";
import type { CourseColorMode, SelectedMapFeature } from "../types";
import {
  buildCourseFeatureCollection,
  buildCourseOutlineFeatureCollection,
  buildLiftFeatureCollection,
  EMPTY_FINALIZED_COURSES,
  EMPTY_FINALIZED_LIFTS,
  getFeatureStatusKind,
  getFinalizedMapDataBounds,
  toDownhillCourses,
} from "../utils/finalizedMapData";
import {
  DEFAULT_MAP_DISPLAY_SETTINGS,
  getCourseDisplayStatuses,
  isCourseStatusVisible,
  type MapDisplaySettings,
} from "../utils/mapDisplaySettings";

type UseFinalizedMapFeaturesParams = {
  showOpenOnly?: boolean;
  mapDisplaySettings?: MapDisplaySettings;
  courseColorMode: CourseColorMode;
  finalizedMapData: FinalizedResortMapData | null;
  interactionMode: "default" | "detail" | "compare";
  selectedFinalizedFeature: SelectedMapFeature | null;
  /**
   * 線の GeoJSON（色分けの区間・縁取り・リフト）も作るか。
   * MapLibre の地図は自分のソース用に別の形で作るので false にする。
   * 作ると、詳細を開くたびに全コースの色分けの区間を二重に計算してしまう。
   */
  buildLineCollections?: boolean;
};

export const useFinalizedMapFeatures = ({
  mapDisplaySettings = DEFAULT_MAP_DISPLAY_SETTINGS,
  courseColorMode,
  finalizedMapData,
  interactionMode,
  selectedFinalizedFeature,
  buildLineCollections = true,
}: UseFinalizedMapFeaturesParams) => {
  const sourceCourses =
    finalizedMapData?.courses?.features ?? EMPTY_FINALIZED_COURSES;
  const allLifts = finalizedMapData?.lifts?.features ?? EMPTY_FINALIZED_LIFTS;
  const finalizedLifts = mapDisplaySettings.showLifts
    ? allLifts
    : EMPTY_FINALIZED_LIFTS;

  // 滑走方向（標高降順）に揃えたコースを唯一の入力にする。
  // 線・ラベル・方向記号がすべて同じ向きを前提にできる（FR-4.1）。
  const allCourses = useMemo(
    () =>
      sourceCourses.length > 0
        ? toDownhillCourses(sourceCourses)
        : EMPTY_FINALIZED_COURSES,
    [sourceCourses],
  );
  const courseStatuses = getCourseDisplayStatuses(
    finalizedMapData,
    mapDisplaySettings,
  );
  const finalizedCourses = useMemo(
    () =>
      mapDisplaySettings.showCourses
        ? allCourses.filter(course =>
            isCourseStatusVisible(
              getFeatureStatusKind(course.properties.status),
              courseStatuses,
            ),
          )
        : EMPTY_FINALIZED_COURSES,
    [allCourses, courseStatuses, mapDisplaySettings.showCourses],
  );
  const hasFinalizedCourses = allCourses.length > 0;
  const hasFinalizedLifts = allLifts.length > 0;
  const isFinalizedFocusMode =
    interactionMode === "detail" && (hasFinalizedCourses || hasFinalizedLifts);
  const finalizedBounds = useMemo(
    () => getFinalizedMapDataBounds(allCourses, allLifts),
    [allCourses, allLifts],
  );

  // ズームには依存させない。営業状態による表示対象の変更だけを反映する。
  // ズームで変わるのは線幅・不透明度だけなので setStyle 側で処理する。
  const courseFeatureCollection = useMemo(
    () =>
      buildLineCollections && hasFinalizedCourses
        ? buildCourseFeatureCollection(finalizedCourses, courseColorMode)
        : null,
    [
      buildLineCollections,
      courseColorMode,
      finalizedCourses,
      hasFinalizedCourses,
    ],
  );
  const courseOutlineFeatureCollection = useMemo(
    () =>
      buildLineCollections && hasFinalizedCourses
        ? buildCourseOutlineFeatureCollection(finalizedCourses)
        : null,
    [buildLineCollections, finalizedCourses, hasFinalizedCourses],
  );
  const liftFeatureCollection = useMemo(
    () =>
      buildLineCollections && hasFinalizedLifts
        ? buildLiftFeatureCollection(finalizedLifts)
        : null,
    [buildLineCollections, finalizedLifts, hasFinalizedLifts],
  );
  const selectedCourses = useMemo(() => {
    if (selectedFinalizedFeature?.kind !== "course") return null;
    const { routeId } = selectedFinalizedFeature;
    const route = routeId
      ? finalizedCourses.filter(
          course => (course.routeKey ?? course.id) === routeId,
        )
      : [];
    if (route.length > 0) return route;
    const matchedCourses = finalizedCourses.filter(
      course =>
        course.groupId === selectedFinalizedFeature.id ||
        course.id === selectedFinalizedFeature.id,
    );
    return matchedCourses.length > 0 ? matchedCourses : null;
  }, [finalizedCourses, selectedFinalizedFeature]);
  const selectedLift = useMemo(() => {
    if (selectedFinalizedFeature?.kind !== "lift") return null;
    return (
      finalizedLifts.find(lift => lift.id === selectedFinalizedFeature.id) ??
      null
    );
  }, [finalizedLifts, selectedFinalizedFeature]);

  return {
    allFinalizedCourses: allCourses,
    allFinalizedLifts: allLifts,
    courseFeatureCollection,
    courseOutlineFeatureCollection,
    finalizedBounds,
    finalizedCourses,
    finalizedLifts,
    hasFinalizedCourses,
    hasFinalizedLifts,
    isFinalizedFocusMode,
    liftFeatureCollection,
    selectedCourses,
    selectedLift,
  };
};
