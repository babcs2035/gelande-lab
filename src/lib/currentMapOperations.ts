import { createMapCourseStatusSummary } from "@/features/resort-detail/utils/courseStatusSummary";
import type { FinalizedResortMapData } from "./finalizedResortGeojsonShared";
import type { LatestSuccessfulStatus } from "./latestStatusFiles";
import {
  createOperationStatusResolver,
  operationItemSourceUrls,
  usedSourceUrls,
} from "./operationStatusResolver";

export const CURRENT_MAP_OPERATION_VERSION = 2;

/** 採用済みカテゴリの中で、対応先を一意に特定できた場合だけ状態を使う。 */
export function createCurrentOperationProjector(
  current: LatestSuccessfulStatus | null,
) {
  const resolve = createOperationStatusResolver(current?.items);
  return (names: string[] | undefined) => {
    const { item: match, status } = resolve(names);
    return {
      latestStatusName: typeof match?.name === "string" ? match.name : null,
      sourceUrls: operationItemSourceUrls(match, current?.sourceUrls ?? []),
      status,
      update: typeof match?.update === "string" ? match.update : null,
      latestNote: typeof match?.note === "string" ? match.note : null,
    };
  };
}

/** 地図に残る過去の営業情報は使わず、採用済みの現在値だけを対応付ける。 */
export function applyCurrentMapOperations(
  data: FinalizedResortMapData | null,
  currents: Record<"courses" | "lifts", LatestSuccessfulStatus | null>,
): FinalizedResortMapData | null {
  if (!data) return null;
  const courseProjector = createCurrentOperationProjector(currents.courses);
  const liftProjector = createCurrentOperationProjector(currents.lifts);
  const courseFeatures = data.courses?.features.map(feature => {
    const { latestStatusName, sourceUrls, ...properties } = courseProjector(
      feature.statusMappingNames,
    );
    return {
      ...feature,
      latestStatusName,
      statusSnapshotId: null,
      sourceUrls,
      properties: { ...feature.properties, ...properties },
    };
  });
  const liftFeatures = data.lifts?.features.map(feature => {
    const { latestStatusName, sourceUrls, ...properties } = liftProjector(
      feature.statusMappingNames,
    );
    return {
      ...feature,
      latestStatusName,
      statusSnapshotId: null,
      sourceUrls,
      properties: { ...feature.properties, ...properties },
    };
  });
  const courses =
    data.courses && courseFeatures
      ? {
          ...data.courses,
          observedAt: currents.courses?.time ?? null,
          sourceUrls: usedSourceUrls(
            courseFeatures,
            currents.courses?.sourceUrls ?? [],
          ),
          features: courseFeatures,
        }
      : null;
  const lifts =
    data.lifts && liftFeatures
      ? {
          ...data.lifts,
          observedAt: currents.lifts?.time ?? null,
          sourceUrls: usedSourceUrls(
            liftFeatures,
            currents.lifts?.sourceUrls ?? [],
          ),
          features: liftFeatures,
        }
      : null;
  const summary = createMapCourseStatusSummary(courses);
  return {
    ...data,
    courses,
    lifts,
    courseStatusSummary: summary
      ? { ...summary, sourceLabels: currents.courses?.sourceLabels }
      : null,
  };
}
