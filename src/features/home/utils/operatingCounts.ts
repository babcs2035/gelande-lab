import { createMapCourseStatusSummary } from "@/features/resort-detail/utils/courseStatusSummary";
import type { CourseStatusSummary } from "@/lib/courseStatusSummary";
import type {
  FinalizedCourseFeature,
  FinalizedLiftFeature,
  FinalizedResortMapData,
} from "@/lib/finalizedResortGeojsonShared";

export type OperatingCount = {
  active: number | null;
  total: number;
};

/**
 * 滑走距離（m）。open は営業状況の出典があるときだけ。
 * known は状況が分かる（○△×）コースの距離（古い集計・古いAPIでは無い）
 */
export type CourseDistanceTotals = {
  total: number;
  open: number | null;
  known?: number | null;
};

export type ResortOperatingCounts = {
  hasMap: boolean;
  courses: OperatingCount | null;
  lifts: OperatingCount | null;
  /** 保存済み集計から読んだ滑走距離。地図のコースが無ければ null */
  courseDistance?: CourseDistanceTotals | null;
  /** 地図のコースから出した山頂・山麓の標高（m）。地図に標高が無ければ null */
  elevation?: { top: number; base: number } | null;
  /** ○・△のコースだけの山頂・山麓（m）。営業状況が無いか滑走できるコースが無ければ null */
  openElevation?: { top: number; base: number } | null;
};

const isMapped = (feature: { statusMappingNames?: string[] }) =>
  feature.statusMappingNames?.some(name => name.trim() !== "") ?? false;

/** リフトは○だけを稼働に数える。△は動いていない扱い。 */
const isOpen = (status: string | null | undefined) =>
  status && /[○〇◯]/u.test(status);

const isPartial = (status: string | null | undefined) =>
  status?.includes("△") ?? false;

const isClosed = (status: string | null | undefined) =>
  status && /[×✕✖]/u.test(status);

const summarize = (states: Array<boolean | null>): OperatingCount | null => {
  if (states.length === 0) return null;
  if (states.includes(null)) return { active: null, total: states.length };
  return {
    active: states.filter(Boolean).length,
    total: states.length,
  };
};

const unknownCount = (total: number): OperatingCount | null =>
  total > 0 ? { active: null, total } : null;

export const summarizeCourseStatusForList = (
  summary: CourseStatusSummary,
): OperatingCount | null => {
  if (summary.total === 0) return null;
  return {
    active: summary.unknown === 0 ? summary.open + summary.partial : null,
    total: summary.total,
  };
};

/**
 * 営業情報に対応付けたコースだけを一覧の分母にする。
 * 対応表が1件もない地図は、地図のコース数で「不明/N」にする。
 */
export const summarizeCoursesForList = (
  mapData: FinalizedResortMapData | null,
  fallbackTotal: number,
): OperatingCount | null => {
  const section = mapData?.courses;
  const courses = section?.features;
  if (!section || !courses?.length) return unknownCount(fallbackTotal);
  if (courses.some(isMapped)) return summarizeMappedCourses(courses);
  const summary = createMapCourseStatusSummary(section);
  return unknownCount(summary?.total ?? 0);
};

export const summarizeMappedCourses = (
  courses: FinalizedCourseFeature[],
): OperatingCount | null => {
  const summary = createMapCourseStatusSummary({
    source: "mixed",
    baseSource: "mixed",
    fileName: "",
    sourceUrls: [],
    features: courses.filter(isMapped),
  });
  return summary ? summarizeCourseStatusForList(summary) : null;
};

export const summarizeMappedLifts = (
  lifts: FinalizedLiftFeature[],
): OperatingCount | null =>
  summarize(
    lifts.filter(isMapped).map(lift => {
      if (isOpen(lift.properties.status)) return true;
      if (isClosed(lift.properties.status) || isPartial(lift.properties.status))
        return false;
      return null;
    }),
  );
