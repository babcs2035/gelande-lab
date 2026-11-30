import type { EditorCourse, LngLat, SlopeBeforeFeature } from "../types";
import { createCourseId, createEmptyCourse } from "./courseOps";
import { sourceDataToCourses } from "./loadSource";

export type ImportResult = {
  courses: EditorCourse[];
  skipped: number;
};

const toLngLat = (value: unknown): LngLat | null => {
  if (!Array.isArray(value) || value.length < 2) return null;
  const lng = Number(value[0]);
  const lat = Number(value[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  return [lng, lat];
};

const toLineCoordinates = (value: unknown): LngLat[] | null => {
  if (!Array.isArray(value)) return null;
  const coordinates = value
    .map(toLngLat)
    .filter((coordinate): coordinate is LngLat => coordinate !== null);
  return coordinates.length >= 2 ? coordinates : null;
};

const buildCourse = (name: string, coordinates: LngLat[]): EditorCourse => ({
  ...createEmptyCourse(),
  name,
  coordinates,
});

// 管理画面から書き出した GeoJSON は entityId・courseGrouping・詳細を
// properties に持つ。管理画面で開くときと同じ変換を通し、区間に分かれた
// 1コースが別々のコースとして増えないようにする。
const buildCourseFromFeature = (
  properties: Record<string, unknown>,
  coordinates: LngLat[],
): EditorCourse => {
  const feature: SlopeBeforeFeature = {
    type: "Feature",
    properties,
    geometry: { type: "LineString", coordinates },
  };
  const [course] = sourceDataToCourses("", {
    sourceKind: "curated",
    geojson: { type: "FeatureCollection", features: [feature] },
    details: null,
    fileHash: null,
    detailFileHash: null,
  }).courses;
  const hasEntityId =
    typeof properties.entityId === "string" && properties.entityId !== "";
  return hasEntityId ? course : { ...course, id: createCourseId() };
};

const parseGeojson = (text: string): ImportResult => {
  const parsed: unknown = JSON.parse(text);
  const root = parsed as Record<string, unknown>;

  const features: Array<Record<string, unknown>> =
    root.type === "FeatureCollection" && Array.isArray(root.features)
      ? (root.features as Array<Record<string, unknown>>)
      : root.type === "Feature"
        ? [root]
        : [];

  if (features.length === 0) {
    throw new Error("FeatureCollection または Feature が見つかりません。");
  }

  const courses: EditorCourse[] = [];
  let skipped = 0;

  for (const feature of features) {
    const properties = (feature.properties ?? {}) as Record<string, unknown>;
    const name = typeof properties.name === "string" ? properties.name : "";
    const geometry = (feature.geometry ?? {}) as Record<string, unknown>;

    if (geometry.type === "LineString") {
      const coordinates = toLineCoordinates(geometry.coordinates);
      if (coordinates) {
        courses.push(buildCourseFromFeature(properties, coordinates));
        continue;
      }
    } else if (
      geometry.type === "MultiLineString" &&
      Array.isArray(geometry.coordinates)
    ) {
      const lines = (geometry.coordinates as unknown[])
        .map(toLineCoordinates)
        .filter((line): line is LngLat[] => line !== null);
      if (lines.length > 0) {
        lines.forEach((line, index) => {
          const suffix = lines.length > 1 ? `_${index + 1}` : "";
          courses.push(
            buildCourse(name === "" ? "" : `${name}${suffix}`, line),
          );
        });
        continue;
      }
    }
    skipped += 1;
  }

  return { courses, skipped };
};

// KML / GPX は構造が固定されているため、DOM に展開せず正規表現で
// タグ単位に抽出する。DOMParser 経由だと未信頼テキストから DOM を作る
// 形になり CodeQL の xss-through-dom に検出されるが、ここでは座標・名称
// というデータだけを読み取るため DOM 展開は不要である。
const tagText = (block: string, tag: string): string =>
  new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "iu").exec(
    block,
  )?.[1] ?? "";

const kmlPlacemarkPattern = /<Placemark\b[\s\S]*?<\/Placemark>/giu;
const kmlLineStringPattern = /<LineString\b[\s\S]*?<\/LineString>/giu;

const parseKml = (text: string): ImportResult => {
  const courses: EditorCourse[] = [];
  let skipped = 0;

  for (const placemark of text.matchAll(kmlPlacemarkPattern)) {
    const block = placemark[0];
    const name = tagText(block, "name").trim();
    let foundLineString = false;
    for (const lineString of block.matchAll(kmlLineStringPattern)) {
      foundLineString = true;
      const coordinates = tagText(lineString[0], "coordinates")
        .trim()
        .split(/\s+/)
        .map(token => toLngLat(token.split(",")))
        .filter((coordinate): coordinate is LngLat => coordinate !== null);
      if (coordinates.length >= 2) {
        courses.push(buildCourse(name, coordinates));
      } else {
        skipped += 1;
      }
    }
    if (!foundLineString) skipped += 1;
  }

  return { courses, skipped };
};

const gpxTrackPattern = /<trk\b[\s\S]*?<\/trk>/giu;
const gpxRoutePattern = /<rte\b[\s\S]*?<\/rte>/giu;
const gpxSegmentPattern = /<trkseg\b[\s\S]*?<\/trkseg>/giu;

const readGpxPoints = (block: string, pointTag: string): LngLat[] =>
  Array.from(block.matchAll(new RegExp(`<${pointTag}\\b[^>]*>`, "giu")))
    .map(match => {
      const lon = /lon="([^"]*)"/u.exec(match[0])?.[1];
      const lat = /lat="([^"]*)"/u.exec(match[0])?.[1];
      return toLngLat([lon, lat]);
    })
    .filter((coordinate): coordinate is LngLat => coordinate !== null);

const parseGpx = (text: string): ImportResult => {
  const courses: EditorCourse[] = [];
  let skipped = 0;

  for (const track of text.matchAll(gpxTrackPattern)) {
    const block = track[0];
    const name = tagText(block, "name").trim();
    const segments = Array.from(block.matchAll(gpxSegmentPattern));
    const lines =
      segments.length > 0
        ? segments.map(segment => readGpxPoints(segment[0], "trkpt"))
        : [readGpxPoints(block, "trkpt")];
    const validLines = lines.filter(line => line.length >= 2);
    if (validLines.length === 0) {
      skipped += 1;
      continue;
    }
    validLines.forEach((line, index) => {
      const suffix = validLines.length > 1 ? `_${index + 1}` : "";
      courses.push(buildCourse(name === "" ? "" : `${name}${suffix}`, line));
    });
  }

  for (const route of text.matchAll(gpxRoutePattern)) {
    const block = route[0];
    const name = tagText(block, "name").trim();
    const coordinates = readGpxPoints(block, "rtept");
    if (coordinates.length >= 2) {
      courses.push(buildCourse(name, coordinates));
    } else {
      skipped += 1;
    }
  }

  return { courses, skipped };
};

// 1 行を CSV としてパースする（ダブルクォート対応）
const splitCsvLine = (line: string): string[] => {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (inQuotes) {
      if (char === '"' && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        current += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
};

// name,longitude,latitude,order 形式の CSV を LineString 群へ変換する
const parseCsv = (text: string): ImportResult => {
  const lines = text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line !== "");
  if (lines.length < 2) {
    throw new Error("CSV にデータ行がありません。");
  }

  const header = splitCsvLine(lines[0]).map(cell => cell.trim().toLowerCase());
  const nameIndex = header.indexOf("name");
  const lngIndex = header.indexOf("longitude");
  const latIndex = header.indexOf("latitude");
  const orderIndex = header.indexOf("order");
  if (nameIndex < 0 || lngIndex < 0 || latIndex < 0 || orderIndex < 0) {
    throw new Error(
      "CSV のヘッダーに name, longitude, latitude, order が必要です。",
    );
  }

  const pointsByName = new Map<
    string,
    Array<{ order: number; point: LngLat }>
  >();
  let skipped = 0;

  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line);
    const name = (cells[nameIndex] ?? "").trim();
    const point = toLngLat([cells[lngIndex], cells[latIndex]]);
    const order = Number(cells[orderIndex]);
    if (!point || !Number.isFinite(order)) {
      skipped += 1;
      continue;
    }
    const list = pointsByName.get(name) ?? [];
    list.push({ order, point });
    pointsByName.set(name, list);
  }

  const courses: EditorCourse[] = [];
  for (const [name, entries] of pointsByName) {
    entries.sort((a, b) => a.order - b.order);
    const coordinates = entries.map(entry => entry.point);
    if (coordinates.length >= 2) {
      courses.push(buildCourse(name, coordinates));
    } else {
      skipped += 1;
    }
  }

  return { courses, skipped };
};

export const importCoursesFromFile = async (
  file: File,
): Promise<ImportResult> => {
  const text = await file.text();
  const extension = file.name.toLowerCase().split(".").pop() ?? "";

  switch (extension) {
    case "geojson":
    case "json":
      return parseGeojson(text);
    case "kml":
      return parseKml(text);
    case "gpx":
      return parseGpx(text);
    case "csv":
      return parseCsv(text);
    default:
      throw new Error(
        `対応していない拡張子です: .${extension}（geojson / json / kml / gpx / csv に対応）`,
      );
  }
};
