/**
 * コース名・営業状況の印を「どの線のどこに置くか」の下ごしらえ。
 *
 * 地図のデータを読んだときに 1 回だけ計算する（地図を動かすたびには計算しない）。
 * - 区間に分かれたコースは区間を順につないで 1 本として扱う
 * - 別ルートは、いちばん長いルート（メインルート）だけを使う
 * - 区間ごとに営業状況が違えば（上部だけ滑れる など）、同じ状況が続く区間ごとに印を置く
 * - 印の置き場所の候補は、他の線からの離れ具合（メートル）と線の中ほどへの近さで
 *   順位を付けておく。距離の比はズームで変わらないので、順位は縮尺によらない
 */

import type { FinalizedCourseFeature } from "@/lib/finalizedResortGeojsonShared";
import { getCourseLabelName, shouldSkipCourseLabel } from "./lineOverlayLayout";

export type CourseStatusKind = "open" | "limited" | "closed" | "unknown";

type Point = { x: number; y: number };
type Coordinate = number[];

/** 印の置き場所の候補。fraction は線の長さに対する位置、clearanceM は他の線までの距離 */
export type RankedMarkPosition = { fraction: number; clearanceM: number };

export type CourseMarkRun = {
  /** 印ごとに一意 */
  id: string;
  status: Exclude<CourseStatusKind, "unknown">;
  coordinates: Coordinate[];
  lengthM: number;
  /** 良い順 */
  positions: RankedMarkPosition[];
};

export type CourseLabelPlan = {
  name: string;
  /** 選択に使う代表 id（コースの groupId） */
  primaryId: string;
  /** 選択中かを見る線の id */
  featureIds: string[];
  /** 名前を置く線（区間をつないだもののうち、いちばん長いもの） */
  nameCoordinates: Coordinate[];
  /** 全区間が同じ状況のとき、その状況（名前の前に印を添える）。違えば null */
  uniformStatus: Exclude<CourseStatusKind, "unknown"> | null;
  /** 印を置く線。uniformStatus があれば 1 本だけ */
  runs: CourseMarkRun[];
};

/** つながった区間とみなす端点どうしの距離（m） */
const CHAIN_GAP_M = 50;
/** 他の線からの離れ具合を見る上限（m）。これ以上離れていれば十分 */
const CLEARANCE_CAP_M = 120;
/** 置き場所の候補（線の長さに対する割合）。端は他の線と交わりやすいので外す */
const SAMPLE_FRACTIONS = Array.from({ length: 17 }, (_, index) =>
  Number((0.1 + index * 0.05).toFixed(2)),
);
/** 中ほどから離れるほど下げる重み（CLEARANCE_CAP_M に対する割合） */
const CENTER_WEIGHT = 0.5;

const toLocalMeters = (latitude: number) => {
  const cos = Math.cos((latitude * Math.PI) / 180);
  return (coordinate: Coordinate): Point => ({
    x: (coordinate[0] ?? 0) * 111_320 * cos,
    y: (coordinate[1] ?? 0) * 110_540,
  });
};

const polylineLength = (points: Point[]) => {
  let length = 0;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    if (a && b) length += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return length;
};

const pointAtFraction = (points: Point[], fraction: number): Point => {
  const target = polylineLength(points) * fraction;
  let walked = 0;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    if (!a || !b) continue;
    const segment = Math.hypot(b.x - a.x, b.y - a.y);
    if (walked + segment >= target && segment > 0) {
      const t = (target - walked) / segment;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    walked += segment;
  }
  return points[points.length - 1] ?? { x: 0, y: 0 };
};

export const distanceToSegment = (point: Point, a: Point, b: Point) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared,
          ),
        );
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
};

type Obstacle = {
  key: string;
  points: Point[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

const createObstacle = (key: string, points: Point[]): Obstacle => ({
  key,
  points,
  minX: Math.min(...points.map(point => point.x)),
  minY: Math.min(...points.map(point => point.y)),
  maxX: Math.max(...points.map(point => point.x)),
  maxY: Math.max(...points.map(point => point.y)),
});

/** key の違う線までの距離。CLEARANCE_CAP_M より遠ければ CLEARANCE_CAP_M */
const clearanceFrom = (point: Point, key: string, obstacles: Obstacle[]) => {
  let nearest = CLEARANCE_CAP_M;
  for (const obstacle of obstacles) {
    if (
      obstacle.key === key ||
      point.x < obstacle.minX - nearest ||
      point.x > obstacle.maxX + nearest ||
      point.y < obstacle.minY - nearest ||
      point.y > obstacle.maxY + nearest
    ) {
      continue;
    }
    for (let index = 1; index < obstacle.points.length; index += 1) {
      const a = obstacle.points[index - 1];
      const b = obstacle.points[index];
      if (a && b) nearest = Math.min(nearest, distanceToSegment(point, a, b));
    }
  }
  return nearest;
};

/** 他の線から離れていて、線の中ほどに近い位置ほど上に並べる */
export const rankMarkPositions = (
  points: Point[],
  key: string,
  obstacles: Obstacle[],
): RankedMarkPosition[] =>
  SAMPLE_FRACTIONS.map(fraction => ({
    fraction,
    clearanceM: clearanceFrom(
      pointAtFraction(points, fraction),
      key,
      obstacles,
    ),
  }))
    .map(position => ({
      position,
      score:
        position.clearanceM -
        Math.abs(position.fraction - 0.5) * CLEARANCE_CAP_M * CENTER_WEIGHT,
    }))
    .sort((a, b) => b.score - a.score)
    .map(({ position }) => position);

const getSectionOrder = (course: FinalizedCourseFeature) => {
  if (typeof course.sectionOrder === "number") return course.sectionOrder;
  const digits = course.sectionName?.match(/\d+/u)?.[0];
  return digits ? Number(digits) : 0;
};

type ChainPiece = {
  course: FinalizedCourseFeature;
  coordinates: Coordinate[];
  status: CourseStatusKind;
};

/**
 * 区間を順につなぐ。次の区間は端点の近い向きでつなぎ、離れていれば別の鎖にする
 */
const buildChains = (
  lines: FinalizedCourseFeature[],
  toPoint: (coordinate: Coordinate) => Point,
  getStatus: (course: FinalizedCourseFeature) => CourseStatusKind,
): ChainPiece[][] => {
  const chains: ChainPiece[][] = [];
  const ordered = [...lines].sort(
    (a, b) => getSectionOrder(a) - getSectionOrder(b),
  );
  const distance = (a: Coordinate | undefined, b: Coordinate | undefined) =>
    a && b
      ? Math.hypot(toPoint(a).x - toPoint(b).x, toPoint(a).y - toPoint(b).y)
      : Number.POSITIVE_INFINITY;

  for (const course of ordered) {
    const coordinates = course.coordinates as Coordinate[];
    const piece: ChainPiece = {
      course,
      coordinates,
      status: getStatus(course),
    };
    const chain = chains[chains.length - 1];
    const last = chain?.[chain.length - 1];
    if (!chain || !last) {
      chains.push([piece]);
      continue;
    }
    const lastStart = last.coordinates[0];
    const lastEnd = last.coordinates[last.coordinates.length - 1];
    const start = coordinates[0];
    const end = coordinates[coordinates.length - 1];
    // 鎖の 1 本目だけは向きが決まっていないので、逆向きも試す
    const options = [
      { gap: distance(lastEnd, start), flipLast: false, flip: false },
      { gap: distance(lastEnd, end), flipLast: false, flip: true },
      ...(chain.length === 1
        ? [
            { gap: distance(lastStart, start), flipLast: true, flip: false },
            { gap: distance(lastStart, end), flipLast: true, flip: true },
          ]
        : []),
    ].sort((a, b) => a.gap - b.gap);
    const best = options[0];
    if (!best || best.gap > CHAIN_GAP_M) {
      chains.push([piece]);
      continue;
    }
    if (best.flipLast) last.coordinates = [...last.coordinates].reverse();
    if (best.flip) piece.coordinates = [...coordinates].reverse();
    chain.push(piece);
  }
  return chains;
};

const joinCoordinates = (pieces: ChainPiece[]) =>
  pieces.flatMap((piece, index) =>
    index === 0 ? piece.coordinates : piece.coordinates.slice(1),
  );

export const buildCourseLabelPlans = ({
  courses,
  lifts,
  getStatus,
}: {
  courses: FinalizedCourseFeature[];
  /** 印の置き場所で避ける線（リフト）。表示用の座標 */
  lifts: { id: string; coordinates: Coordinate[] }[];
  getStatus: (course: FinalizedCourseFeature) => CourseStatusKind;
}): CourseLabelPlan[] => {
  const firstCoordinate = courses[0]?.coordinates[0] as Coordinate | undefined;
  const toPoint = toLocalMeters(firstCoordinate?.[1] ?? 0);

  const groups = new Map<string, FinalizedCourseFeature[]>();
  for (const course of courses) {
    const name = getCourseLabelName(course.displayName);
    if (shouldSkipCourseLabel(name)) continue;
    const lines = groups.get(name) ?? [];
    lines.push(course);
    groups.set(name, lines);
  }

  const obstacles = [
    ...courses.map(course =>
      createObstacle(
        getCourseLabelName(course.displayName) || `course:${course.id}`,
        (course.coordinates as Coordinate[]).map(toPoint),
      ),
    ),
    ...lifts.map(lift =>
      createObstacle(`lift:${lift.id}`, lift.coordinates.map(toPoint)),
    ),
  ].filter(obstacle => obstacle.points.length > 1);

  const plans: CourseLabelPlan[] = [];
  for (const [name, groupLines] of groups) {
    const lengthOf = (course: FinalizedCourseFeature) =>
      polylineLength((course.coordinates as Coordinate[]).map(toPoint));

    // 別ルートはいちばん長いルート（メインルート）だけ
    const routeLengths = new Map<string, number>();
    for (const course of groupLines) {
      if (!course.routeKey) continue;
      routeLengths.set(
        course.routeKey,
        (routeLengths.get(course.routeKey) ?? 0) + lengthOf(course),
      );
    }
    const mainRoute = [...routeLengths].sort((a, b) => b[1] - a[1])[0]?.[0];
    const lines = mainRoute
      ? groupLines.filter(course => course.routeKey === mainRoute)
      : groupLines;

    const chains = buildChains(lines, toPoint, getStatus);
    const chainLength = (pieces: ChainPiece[]) =>
      polylineLength(joinCoordinates(pieces).map(toPoint));
    const longestChain = [...chains].sort(
      (a, b) => chainLength(b) - chainLength(a),
    )[0];
    const first = lines[0];
    if (!longestChain || !first) continue;

    const statuses = new Set(lines.map(getStatus));
    const onlyStatus = statuses.size === 1 ? [...statuses][0] : undefined;
    const uniformStatus =
      onlyStatus && onlyStatus !== "unknown" ? onlyStatus : null;

    // 印を置く線: 全区間が同じ状況なら名前と同じ線に 1 つ、
    // 違えば同じ状況が続く区間ごとに 1 つ（不明は置かない）
    const runPieces: ChainPiece[][] = [];
    if (statuses.size === 1) {
      if (uniformStatus) runPieces.push(longestChain);
    } else {
      for (const chain of chains) {
        let current: ChainPiece[] = [];
        for (const piece of chain) {
          const previous = current[current.length - 1];
          if (previous && previous.status !== piece.status) {
            runPieces.push(current);
            current = [];
          }
          current.push(piece);
        }
        if (current.length > 0) runPieces.push(current);
      }
    }

    const runs = runPieces.flatMap<CourseMarkRun>(pieces => {
      const status = pieces[0]?.status;
      if (!status || status === "unknown") return [];
      const coordinates = joinCoordinates(pieces);
      const points = coordinates.map(toPoint);
      return [
        {
          id: pieces.map(piece => piece.course.id).join("+"),
          status,
          coordinates,
          lengthM: polylineLength(points),
          positions: rankMarkPositions(points, name, obstacles),
        },
      ];
    });

    plans.push({
      name,
      primaryId: first.groupId,
      featureIds: groupLines.map(course => course.id),
      nameCoordinates: joinCoordinates(longestChain),
      uniformStatus,
      runs,
    });
  }
  return plans;
};
