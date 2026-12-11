import {
  featureIdentity,
  legacyCourseGrouping,
  readCourseGrouping,
} from "@/shared/course-lift/identity";
import { omitPublishedCourseMetrics } from "@/shared/course-lift/publishedMetrics";
import { LEVEL_OPTIONS } from "../constants";
import type {
  BinaryMark,
  CourseDetail,
  EditorCourse,
  LngLat,
  PisteMark,
  SlopeBeforeFeature,
  SlopeDetailEntry,
  SlopeSourceData,
} from "../types";
import { createEmptyCourse } from "./courseOps";

const EDITABLE_DETAIL_KEYS = new Set([
  "resort",
  "name",
  "level",
  "distance",
  "avg",
  "max",
  "piste",
  "morning",
  "night",
  "image",
  "youtubeUrl",
  "searchWord",
  "note",
  // 「表示しない」は EditorCourse.hidden で持ち、extras には残さない
  "hidden",
]);

const toDetailString = (value: unknown): string => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return typeof value === "string" ? value.trim() : "";
};

export type LevelNormalization = {
  level: string;
  raw: string;
  issue: "conflict" | "empty" | "no-marker" | null;
};

const LEVEL_BY_MARKERS: Record<string, (typeof LEVEL_OPTIONS)[number]> = {
  初: "初級",
  初中: "初中級",
  中: "中級",
  中上: "中上級",
  上: "上級",
};

// 既定の5段階ではない表記は、含まれる「初」「中」「上」から判定する。
// 「初+上」「初+中+上」は競合として扱い、該当文字がなければ判定しない。
export const normalizeLevel = (value: unknown): LevelNormalization => {
  const raw = toDetailString(value);
  if (raw === "") return { level: "", raw, issue: "empty" };

  const normalized = raw.replace(/[・･]/g, "");
  if (LEVEL_OPTIONS.includes(normalized as (typeof LEVEL_OPTIONS)[number])) {
    return { level: normalized, raw, issue: null };
  }

  const markers = ["初", "中", "上"]
    .filter(marker => raw.includes(marker))
    .join("");
  const inferredLevel = LEVEL_BY_MARKERS[markers];
  if (inferredLevel) {
    return { level: inferredLevel, raw, issue: null };
  }

  return {
    level: "",
    raw,
    issue: markers === "" ? "no-marker" : "conflict",
  };
};

export const buildLevelNormalizationWarning = (
  courseName: string,
  courseIndex: number,
  normalization: LevelNormalization,
): string | null => {
  if (!normalization.issue) return null;
  const label = courseName || `${courseIndex + 1}番目のコース`;
  if (normalization.issue === "empty") {
    return `「${label}」の level が空欄のため、難易度も空欄にしました。`;
  }
  if (normalization.issue === "no-marker") {
    return `「${label}」の level「${normalization.raw}」に「初」「中」「上」が含まれず判定できないため、難易度を空欄にしました。`;
  }
  return `「${label}」の level「${normalization.raw}」では「初」「中」「上」の組み合わせが競合するため、難易度を空欄にしました。`;
};

const normalizeMark = (value: unknown, allowed: string[]): string => {
  if (typeof value !== "string") return "";
  const mark = value.trim().replace(/[〇◯]/g, "○");
  return allowed.includes(mark) ? mark : "";
};

const buildDetail = (entry: SlopeDetailEntry): CourseDetail => ({
  level: normalizeLevel(entry.level).level,
  piste: normalizeMark(entry.piste, ["○", "△", "×"]) as PisteMark,
  morning: normalizeMark(entry.morning, ["○", "×"]) as BinaryMark,
  night: normalizeMark(entry.night, ["○", "×"]) as BinaryMark,
  image: toDetailString(entry.image),
  youtubeUrl: toDetailString(entry.youtubeUrl),
  searchWord: toDetailString(entry.searchWord),
  note: toDetailString(entry.note),
});

const buildExtras = (entry: SlopeDetailEntry): Record<string, unknown> => {
  const extras: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entry)) {
    if (!EDITABLE_DETAIL_KEYS.has(key)) extras[key] = value;
  }
  return extras;
};

// slope_detail の非空項目を優先し、空欄は slope_before の値を残す。
// lift で lift_detail を結合するときと同じ扱いにする。
const mergeDetail = (
  beforeEntry: SlopeDetailEntry,
  detailEntry: SlopeDetailEntry | undefined,
): { detail: CourseDetail; levelNormalization: LevelNormalization } => {
  const before = buildDetail(beforeEntry);
  const detailLevel = detailEntry ? toDetailString(detailEntry.level) : "";
  const levelNormalization = normalizeLevel(
    detailLevel !== "" ? detailEntry?.level : beforeEntry.level,
  );
  if (!detailEntry) {
    return {
      detail: { ...before, level: levelNormalization.level },
      levelNormalization,
    };
  }
  const detail = buildDetail(detailEntry);
  return {
    detail: {
      level: levelNormalization.level,
      piste: detail.piste || before.piste,
      morning: detail.morning || before.morning,
      night: detail.night || before.night,
      image: detail.image || before.image,
      // 空文字も管理画面で明示的に削除した値として保持する。
      youtubeUrl: Object.hasOwn(beforeEntry, "youtubeUrl")
        ? before.youtubeUrl
        : detail.youtubeUrl,
      searchWord: detail.searchWord || before.searchWord,
      // 保存済みの備考を優先する。空文字も明示的な削除として保持する。
      note: Object.hasOwn(beforeEntry, "note") ? before.note : detail.note,
    },
    levelNormalization,
  };
};

// サーバーから読み込んだ既存データを編集用のコース配列へ変換する
export const sourceDataToCourses = (
  resortId: string,
  source: SlopeSourceData,
): {
  courses: EditorCourse[];
  preservedFeatures: SlopeBeforeFeature[];
  preservedDetails: SlopeDetailEntry[];
  warnings: string[];
} => {
  const detailEntries = source.details ?? [];
  const detailCountByName = new Map<string, number>();
  for (const entry of detailEntries) {
    if (typeof entry.name !== "string" || entry.name === "") continue;
    detailCountByName.set(
      entry.name,
      (detailCountByName.get(entry.name) ?? 0) + 1,
    );
  }
  const featureCountByName = new Map<string, number>();
  for (const feature of source.geojson?.features ?? []) {
    const name = feature.properties?.name;
    if (typeof name !== "string" || name === "") continue;
    featureCountByName.set(name, (featureCountByName.get(name) ?? 0) + 1);
  }
  const detailByName = new Map<
    string,
    { entry: SlopeDetailEntry; index: number }
  >();
  const detailById = new Map<
    string,
    { entry: SlopeDetailEntry; index: number }
  >();
  detailEntries.forEach((entry, index) => {
    if (typeof entry.entityId === "string" && entry.entityId)
      detailById.set(entry.entityId, { entry, index });
    const name = typeof entry.name === "string" ? entry.name : "";
    if (
      name !== "" &&
      detailCountByName.get(name) === 1 &&
      featureCountByName.get(name) === 1
    ) {
      detailByName.set(name, { entry, index });
    }
  });
  const matchedDetailIndexes = new Set<number>();

  const courses: EditorCourse[] = [];
  const preservedFeatures: SlopeBeforeFeature[] = [];
  const warnings: string[] = [];
  for (const [featureIndex, feature] of (
    source.geojson?.features ?? []
  ).entries()) {
    if (
      feature.geometry?.type !== "LineString" ||
      !Array.isArray(feature.geometry.coordinates)
    ) {
      preservedFeatures.push(feature);
      continue;
    }

    const coordinates = (feature.geometry.coordinates as unknown[])
      .map(value => {
        if (!Array.isArray(value) || value.length < 2) return null;
        const lng = Number(value[0]);
        const lat = Number(value[1]);
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
        return [lng, lat] as LngLat;
      })
      .filter((coordinate): coordinate is LngLat => coordinate !== null);
    if (coordinates.length < 2) {
      preservedFeatures.push(feature);
      continue;
    }

    const rawName = feature.properties?.name;
    const name = typeof rawName === "string" ? rawName : "";
    const entityId = featureIdentity(
      feature.properties,
      `resorts-temporary/${source.sourceKind === "osm" ? "slope_before_osm" : "slope_before"}/${resortId}.geojson`,
      featureIndex,
    );
    const detailMatch = detailById.get(entityId) ?? detailByName.get(name);
    if (detailMatch) matchedDetailIndexes.add(detailMatch.index);
    // slope_before の線・properties を土台に、同名の slope_detail が一意に
    // 対応する場合は、非空の詳細項目を優先して編集初期値へ取り込む。
    const combinedDetailEntry: SlopeDetailEntry = {
      ...(feature.properties ?? {}),
      ...(detailMatch?.entry ?? {}),
    };
    const beforeExtras = { ...(feature.properties ?? {}) };
    delete beforeExtras.name;
    for (const key of EDITABLE_DETAIL_KEYS) delete beforeExtras[key];
    const mergedDetail = mergeDetail(
      feature.properties ?? {},
      detailMatch?.entry,
    );
    const levelWarning = buildLevelNormalizationWarning(
      name,
      courses.length,
      mergedDetail.levelNormalization,
    );
    if (levelWarning) warnings.push(levelWarning);

    courses.push({
      ...createEmptyCourse(),
      id: entityId,
      grouping: Object.hasOwn(feature.properties ?? {}, "courseGrouping")
        ? readCourseGrouping(feature.properties?.courseGrouping)
        : legacyCourseGrouping(name, `${resortId}:${source.sourceKind}`),
      groupingReviewed:
        typeof feature.properties?.groupingReviewed === "string"
          ? feature.properties.groupingReviewed
          : undefined,
      skiId: resortId,
      originalSkiId: resortId,
      name,
      unnamed: feature.properties?.nameUnknown === true || name === "",
      hidden: feature.properties?.hidden === true,
      coordinates,
      rawEndpoints: [
        feature.geometry.coordinates[0],
        feature.geometry.coordinates[feature.geometry.coordinates.length - 1],
      ] as number[][],
      detail: mergedDetail.detail,
      loadedDetail: { ...mergedDetail.detail },
      rawDetail: combinedDetailEntry,
      beforeExtras,
      detailExtras:
        Object.keys(combinedDetailEntry).length > 0
          ? buildExtras(combinedDetailEntry)
          : null,
    });
  }

  const preservedDetails = detailEntries
    .filter((_, index) => !matchedDetailIndexes.has(index))
    .map(entry => omitPublishedCourseMetrics(entry));
  return { courses, preservedFeatures, preservedDetails, warnings };
};

/**
 * 下書きの空欄を、いまの slope_before / slope_detail の値で埋める。
 *
 * 下書きは「その時の編集画面が持っていた値」しか覚えていない。読み込みが
 * 不十分だった頃の下書きを開くと、ファイルには項目があるのに
 * 画面は空、という食い違いが起きる。名前が一致するコースについてだけ、
 * 空いている項目を埋め直す（入っている値は書き換えない）。
 */
export const fillDraftDetailFromSource = (
  courses: EditorCourse[],
  source: SlopeSourceData,
): { courses: EditorCourse[]; filledCourseNames: string[] } => {
  const sourceCourses = sourceDataToCourses("", source).courses;
  const byId = new Map(sourceCourses.map(course => [course.id, course]));
  const byName = new Map<string, EditorCourse>();
  const duplicated = new Set<string>();
  for (const course of sourceCourses) {
    if (course.name === "") continue;
    if (byName.has(course.name)) duplicated.add(course.name);
    byName.set(course.name, course);
  }

  const filledCourseNames: string[] = [];
  const nextCourses = courses.map(course => {
    const byIdentity = byId.get(course.id);
    const origin = byIdentity ?? byName.get(course.name);
    // 同じ名前が複数あると、どれの値か決められないので触らない
    if (!origin || (!byIdentity && duplicated.has(course.name))) return course;

    const detail = { ...course.detail };
    let filled = false;
    for (const key of Object.keys(detail) as Array<keyof CourseDetail>) {
      if (detail[key] !== "" || origin.detail[key] === "") continue;
      // biome-ignore lint/suspicious/noExplicitAny: CourseDetail の値はすべて文字列
      (detail as any)[key] = origin.detail[key];
      filled = true;
    }
    if (!filled) return course;
    filledCourseNames.push(course.name);
    return {
      ...course,
      detail,
      // 元 properties も、下書きが持っていなければ拾い直す
      beforeExtras:
        Object.keys(course.beforeExtras).length === 0
          ? origin.beforeExtras
          : course.beforeExtras,
      detailExtras: course.detailExtras ?? origin.detailExtras,
    };
  });

  return { courses: nextCourses, filledCourseNames };
};
