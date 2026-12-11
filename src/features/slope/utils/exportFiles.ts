import { omitPublishedCourseMetrics } from "@/shared/course-lift/publishedMetrics";
import type { EditorCourse, SaveCoursePayload } from "../types";

const buildCourseDetailProperties = (
  resortId: string,
  course: EditorCourse,
): Record<string, unknown> => {
  const properties: Record<string, unknown> = {
    maxWidth: "",
    minWidth: "",
    snowboard: "",
    ...(course.detailExtras ?? {}),
    resort: resortId,
    name: course.name,
    entityId: course.id,
    level: course.detail.level,
    piste: course.detail.piste,
    morning: course.detail.morning,
    night: course.detail.night,
    image: course.detail.image,
    youtubeUrl: course.detail.youtubeUrl.trim(),
    searchWord: course.detail.searchWord,
    note: course.detail.note,
  };
  const cleanProperties = omitPublishedCourseMetrics(properties);
  if (course.loadedDetail && course.rawDetail) {
    for (const key of Object.keys(course.detail) as Array<
      keyof typeof course.detail
    >) {
      if (course.detail[key] !== course.loadedDetail[key]) continue;
      if (Object.hasOwn(course.rawDetail, key))
        cleanProperties[key] = course.rawDetail[key];
      else delete cleanProperties[key];
    }
  }
  return omitPublishedCourseMetrics(cleanProperties);
};

const buildCourseBeforeProperties = (
  resortId: string,
  course: EditorCourse,
): Record<string, unknown> => ({
  ...omitPublishedCourseMetrics(course.beforeExtras),
  ...buildCourseDetailProperties(resortId, course),
  // 詳細側の extras は読み込み時の slope_before properties を含むため、
  // 識別子・まとめ方は最後に置き、編集後の値が古い値で上書きされないようにする。
  entityId: course.id,
  nameUnknown: course.unnamed,
  // 「表示しない」は付けたコースだけに書く（slope_detail には書かない）
  ...(course.hidden ? { hidden: true } : {}),
  courseGrouping: course.grouping ?? null,
  groupingReviewed: course.groupingReviewed ?? null,
  ...(course.skiId !== course.originalSkiId
    ? { assignment_method: "manual" }
    : {}),
});

export const courseToSavePayload = (
  course: EditorCourse,
): SaveCoursePayload => ({
  targetSkiId: course.skiId,
  properties: buildCourseBeforeProperties(course.skiId, course),
  coordinates: course.coordinates,
  // slope_detail 形式のダウンロードにも同じ詳細を出力する。
  detail: buildCourseDetailProperties(course.skiId, course),
});

// slope_before と同じ形式（詳細情報を properties に含む）の GeoJSON
export const buildRusutsuGeojson = (
  resortId: string,
  courses: EditorCourse[],
): string =>
  JSON.stringify(
    {
      type: "FeatureCollection",
      features: courses.map(course => ({
        type: "Feature",
        properties: buildCourseBeforeProperties(
          course.skiId || resortId,
          course,
        ),
        geometry: {
          type: "LineString",
          coordinates: course.coordinates,
        },
      })),
    },
    null,
    2,
  );

// slope_detail/<resortId>.json と同じ形式の配列
export const buildSlopeDetailJson = (
  resortId: string,
  courses: EditorCourse[],
): string =>
  JSON.stringify(
    courses.map(course =>
      buildCourseDetailProperties(course.skiId || resortId, course),
    ),
    null,
    2,
  );

// 詳細情報を properties に含めた標準 GeoJSON
export const buildStandardGeojson = (courses: EditorCourse[]): string =>
  JSON.stringify(
    {
      type: "FeatureCollection",
      features: courses.map(course => ({
        type: "Feature",
        properties: buildCourseBeforeProperties(course.skiId, course),
        geometry: {
          type: "LineString",
          coordinates: course.coordinates,
        },
      })),
    },
    null,
    2,
  );

const escapeCsvCell = (value: string): string =>
  /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

export const buildCsv = (courses: EditorCourse[]): string => {
  const rows = ["name,longitude,latitude,order"];
  for (const course of courses) {
    course.coordinates.forEach((coordinate, index) => {
      rows.push(
        [
          escapeCsvCell(course.name),
          String(coordinate[0]),
          String(coordinate[1]),
          String(index + 1),
        ].join(","),
      );
    });
  }
  return `${rows.join("\n")}\n`;
};

const escapeXml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export const buildKml = (title: string, courses: EditorCourse[]): string => {
  const placemarks = courses
    .map(course => {
      const coordinates = course.coordinates
        .map(coordinate => `${coordinate[0]},${coordinate[1]},0`)
        .join(" ");
      return [
        "    <Placemark>",
        `      <name>${escapeXml(course.name)}</name>`,
        "      <LineString>",
        `        <coordinates>${coordinates}</coordinates>`,
        "      </LineString>",
        "    </Placemark>",
      ].join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    "  <Document>",
    `    <name>${escapeXml(title)}</name>`,
    placemarks,
    "  </Document>",
    "</kml>",
    "",
  ].join("\n");
};

export const buildGpx = (title: string, courses: EditorCourse[]): string => {
  const tracks = courses
    .map(course => {
      const points = course.coordinates
        .map(
          coordinate =>
            `      <trkpt lat="${coordinate[1]}" lon="${coordinate[0]}"/>`,
        )
        .join("\n");
      return [
        "  <trk>",
        `    <name>${escapeXml(course.name)}</name>`,
        "    <trkseg>",
        points,
        "    </trkseg>",
        "  </trk>",
      ].join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<gpx version="1.1" creator="${escapeXml(title)}" xmlns="http://www.topografix.com/GPX/1/1">`,
    tracks,
    "</gpx>",
    "",
  ].join("\n");
};

export const downloadTextFile = (
  fileName: string,
  content: string,
  mimeType: string,
): void => {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};
