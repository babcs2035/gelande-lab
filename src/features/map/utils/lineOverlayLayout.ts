/**
 * コース名・リフト名のラベルと、滑走／上り方向の矢羽をどこに置くかを決める。
 *
 * Leaflet と DOM に依存しない純関数だけを置く。呼び出し側が緯度経度を
 * レイヤーピクセルへ投影してから渡す。
 *
 * 配置は「線の長さ」と「ズーム」だけで決まり、地図をどこにパンしているかには
 * 依存しない（FR-3.3）。長い線には一定間隔でラベルと矢羽が並ぶため、
 * 拡大しても近くに必ず名前と方向がある。
 */

import {
  createProjectedLine,
  getBendAngle,
  getDistanceAlongLine,
  getLabelDistances,
  getPointAtDistance,
  getSpacedDistances,
  getTangentAngle,
  isPointInsideOrientedRect,
  type LayoutPoint,
  type OrientedRect,
  orientedRectsOverlap,
  refineAnchor,
  toUprightAngle,
} from "./lineLayout";

export type OverlayKind = "course" | "lift";

/** 名前の前に添える営業状況の印。tone は一覧の ○△× と同じ色分けに使う */
export type LabelMark = {
  symbol: "○" | "△" | "×" | "?";
  tone: "open" | "limited" | "closed" | "unknown";
};

/** 印と名前の間の空き（文字の大きさに対する割合） */
export const LABEL_MARK_GAP_EM = 0.25;

export type LabelSource = {
  kind: OverlayKind;
  /** 選択判定に使う id 群（同名のコースが複数フィーチャに分かれている） */
  sourceIds: string[];
  /** クリックで選択する代表 id */
  primaryId: string;
  name: string;
  /** 名前の前に添える営業状況の印（コースの ○・△・×・?）。出さないときは省く */
  mark?: LabelMark;
  /** 種別の重み（リフトはゴンドラ・高速リフトを優先） */
  weight: number;
  points: LayoutPoint[];
  isSelected: boolean;
  /** 「営業中のみ」表示で沈ませる対象か */
  isMuted: boolean;
  /** 名前を重ねない線上の点（リフトの中間駅など） */
  avoidPoints?: LayoutPoint[];
};

export type LabelPlacement = {
  id: string;
  kind: OverlayKind;
  selectId: string;
  name: string;
  mark?: LabelMark;
  x: number;
  y: number;
  /** 度。group の回転角 */
  angle: number;
  isSelected: boolean;
  isMuted: boolean;
  fontSize: number;
  boxWidth: number;
  boxHeight: number;
};

export type LabelCandidate = {
  placement: LabelPlacement;
  rect: OrientedRect;
  score: number;
  order: number;
};

export type DirectionMark = {
  id: string;
  x: number;
  y: number;
  /** 度。矢羽が指す実際の進行方向（読みやすさのための折り返しはしない） */
  angle: number;
  scale: number;
  isSelected: boolean;
};

const COURSE_SECTION_SUFFIX_RE = /_#?(上部|中部|下部)$/u;
const COURSE_INDEX_SUFFIX_RE = /_\d+$/u;

/** 名前が線の長さに占める割合の上限。線の色（斜度）を名前で隠しすぎない */
const MAX_LABEL_LINE_RATIO = 0.5;
/** 名前の範囲で、線が直線から離れてよい距離（文字高さに対する割合） */
const MAX_LABEL_DEVIATION_RATIO = 0.5;
/** 名前の範囲で、線が曲がってよい角度（度） */
const MAX_LABEL_BEND_DEG = 20;

/** 中間駅の印と名前のあいだに空ける距離（px）。印の半径と縁を含む */
export const LINE_POINT_CLEARANCE_PX = 14;

/**
 * 名前の中心を、避けたい点から名前の半分＋余白だけ離した位置へずらす。
 * 前後どちらにも置けなければ null。
 */
const shiftAwayFromPoints = ({
  target,
  avoidDistances,
  clearance,
  min,
  max,
}: {
  target: number;
  avoidDistances: number[];
  clearance: number;
  min: number;
  max: number;
}): number | null => {
  const isClear = (distance: number) =>
    distance >= min &&
    distance <= max &&
    avoidDistances.every(avoid => Math.abs(distance - avoid) >= clearance);
  if (isClear(target)) return target;
  const options = avoidDistances
    .flatMap(avoid => [avoid - clearance, avoid + clearance])
    .filter(isClear)
    .sort((a, b) => Math.abs(a - target) - Math.abs(b - target));
  return options[0] ?? null;
};

/** コース名・リフト名の文字サイズ。globals.css の --map-label-font-size と揃える */
export const MAP_LABEL_FONT_SIZE = 14;

export const getLabelFontSize = (_zoom: number) => MAP_LABEL_FONT_SIZE;

export const getLabelFont = (fontSize: number) =>
  `700 ${fontSize}px "Murecho", sans-serif`;

export const getLabelCollisionPadding = (zoom: number) => {
  if (zoom >= 16) return 3;
  if (zoom >= 15) return 5;
  return 7;
};

/**
 * 表示用のラベル名。
 * 旧実装は `_` を含む名前をまるごと除外していたため、`ホワイトラバー_2` のような
 * コースには名前が出なかった（P5）。区間・連番の接尾辞だけを落として表示する。
 */
export const getCourseLabelName = (displayName: string) =>
  displayName
    .replace(COURSE_SECTION_SUFFIX_RE, "")
    .replace(COURSE_INDEX_SUFFIX_RE, "")
    .trim();

export const shouldSkipCourseLabel = (labelName: string) =>
  labelName.length === 0 ||
  labelName.startsWith("無名") ||
  labelName === "名前不明";

export const collectLabelCandidates = ({
  sources,
  zoom,
  twoLabelMinLength,
  measureWidth,
}: {
  sources: LabelSource[];
  zoom: number;
  /** これ以上長い線だけ 2 箇所に名前を出す */
  twoLabelMinLength: number;
  measureWidth: (text: string, fontSize: number) => number;
}): LabelCandidate[] => {
  const fontSize = getLabelFontSize(zoom);
  const labelHeight = fontSize + 3;
  const candidates: LabelCandidate[] = [];

  for (const source of sources) {
    const line = createProjectedLine(source.points);
    if (!line) continue;

    const markWidth = source.mark
      ? measureWidth(source.mark.symbol, fontSize) +
        fontSize * LABEL_MARK_GAP_EM
      : 0;
    const labelWidth = measureWidth(source.name, fontSize) + markWidth + 2;
    if (labelWidth > line.length * MAX_LABEL_LINE_RATIO) continue;

    const distances = getLabelDistances({
      length: line.length,
      labelWidth,
      twoLabelMinLength,
    });
    const score = source.isSelected
      ? Number.POSITIVE_INFINITY
      : line.length * source.weight;

    const half = labelWidth / 2;
    const avoidDistances = (source.avoidPoints ?? []).map(point =>
      getDistanceAlongLine(line, point),
    );
    const clearance = half + LINE_POINT_CLEARANCE_PX;
    const isAwayFromPoints = (distance: number) =>
      avoidDistances.every(avoid => Math.abs(distance - avoid) >= clearance);

    distances.forEach((distance, index) => {
      // 中間駅の印に名前がかぶらないよう、駅の前後へずらす
      const target = shiftAwayFromPoints({
        target: distance,
        avoidDistances,
        clearance,
        min: half,
        max: line.length - half,
      });
      if (target === null) return;
      // 探索半径を狭くして、1/4・1/2・3/4 から大きくずれないようにする
      const refined = refineAnchor({
        line,
        targetDistance: target,
        span: labelWidth,
        searchRadius: Math.min(line.length * 0.06, 36),
      });
      // 直線に寄せた結果が駅に戻ってしまうときは、ずらした位置に置く
      const anchor = isAwayFromPoints(refined.distance)
        ? refined
        : refineAnchor({
            line,
            targetDistance: target,
            span: labelWidth,
            searchRadius: 0,
          });
      // まっすぐな場所が見つからなければ名前を出さない。曲がった線の上に
      // まっすぐな文字を置くと、どの線の名前か分からなくなる
      if (
        anchor.deviation > labelHeight * MAX_LABEL_DEVIATION_RATIO ||
        getBendAngle(line, anchor.distance - half, anchor.distance + half) >
          MAX_LABEL_BEND_DEG
      ) {
        return;
      }
      // 文字は線の向きに沿わせる。呼び出し側が山頂側を始点にした点列を渡すので、
      // コースもリフトも山頂側から書き始まる。ただし地図を回すと画面上で
      // 天地が逆になることがあるので、そこだけ 180° 折り返す。
      const angle = toUprightAngle(anchor.angle);
      const boxWidth = labelWidth;
      const boxHeight = labelHeight;

      candidates.push({
        score,
        order: index,
        placement: {
          id: `${source.kind}:${source.primaryId}:${index}`,
          kind: source.kind,
          selectId: source.primaryId,
          name: source.name,
          mark: source.mark,
          x: anchor.point.x,
          y: anchor.point.y,
          angle,
          isSelected: source.isSelected,
          isMuted: source.isMuted,
          fontSize,
          boxWidth,
          boxHeight,
        },
        // 回転を含んだ矩形。group の回転と同じ角度で判定する（FR-3.7）
        rect: {
          cx: anchor.point.x,
          cy: anchor.point.y,
          halfWidth: boxWidth / 2,
          halfHeight: boxHeight / 2,
          angle,
        },
      });
    });
  }

  return candidates;
};

/** 優先度の高い順に置いていき、重なるものを落とす（FR-3.8） */
export const placeLabelCandidates = (
  candidates: LabelCandidate[],
  placedRects: OrientedRect[],
  padding: number,
): LabelPlacement[] => {
  const sorted = [...candidates].sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    return a.order - b.order;
  });
  const placements: LabelPlacement[] = [];

  for (const candidate of sorted) {
    const rect: OrientedRect = {
      ...candidate.rect,
      halfWidth: candidate.rect.halfWidth + padding,
      halfHeight: candidate.rect.halfHeight + padding,
    };
    if (placedRects.some(placed => orientedRectsOverlap(rect, placed))) {
      continue;
    }

    placedRects.push(rect);
    placements.push(candidate.placement);
  }

  return placements;
};

/**
 * 進行方向の矢羽を線上に等間隔で置く（FR-4.2）。
 * ラベルの矩形と重なる位置は空ける。
 */
export const collectDirectionMarks = ({
  id,
  points,
  spacing,
  markLength,
  maxCount,
  avoidRects,
  isSelected,
  scale,
}: {
  id: string;
  points: LayoutPoint[];
  spacing: number;
  markLength: number;
  maxCount: number;
  avoidRects: OrientedRect[];
  isSelected: boolean;
  scale: number;
}): DirectionMark[] => {
  const line = createProjectedLine(points);
  if (!line) return [];
  if (line.length < markLength * 4) return [];

  const distances = getSpacedDistances({
    length: line.length,
    spacing,
    margin: markLength,
    maxCount,
  });

  return distances.flatMap((distance, index) => {
    const point = getPointAtDistance(line, distance);
    const isCovered = avoidRects.some(rect =>
      isPointInsideOrientedRect(point, rect, markLength * 0.6),
    );
    if (isCovered) return [];

    return [
      {
        id: `${id}:${index}`,
        x: point.x,
        y: point.y,
        angle: getTangentAngle(line, distance, Math.max(8, markLength)),
        scale,
        isSelected,
      },
    ];
  });
};

/** 山形を線の途中に置き直すときに試す位置（線の長さに対する割合） */
const LIFT_ARROW_FALLBACK_RATIOS = [0.25, 0.75, 0.15, 0.85] as const;

/**
 * 止まっているリフトの上り方向の山形を置く位置。
 *
 * 名前（avoidRects）を先に置き、山形は名前と重ならない所だけに置く。
 * 短いリフトは真ん中に 1 つ、長いリフトは等間隔に並べる。
 * 等間隔の位置がすべて名前に隠れるときは、線の途中の空いている所へ 1 つ置く。
 * どこにも置けなければ出さない（名前を優先する）。
 */
export const collectLiftArrowMarks = ({
  id,
  points,
  spacing,
  markLength,
  avoidRects,
}: {
  id: string;
  /** 下の駅から上の駅へ向かう画面上の点 */
  points: LayoutPoint[];
  spacing: number;
  /** 山形 1 組の、線に沿った長さ（px） */
  markLength: number;
  avoidRects: OrientedRect[];
}): Array<{ id: string; x: number; y: number; angle: number }> => {
  const line = createProjectedLine(points);
  if (!line || line.length < markLength * 2) return [];

  const clearance = markLength / 2 + 3;
  const isFree = (distance: number) => {
    const point = getPointAtDistance(line, distance);
    return !avoidRects.some(rect =>
      isPointInsideOrientedRect(point, rect, clearance),
    );
  };
  const regular =
    line.length < spacing * 1.5
      ? [line.length / 2]
      : getSpacedDistances({
          length: line.length,
          spacing,
          margin: markLength,
          maxCount: 6,
        });
  let distances = regular.filter(isFree);
  if (distances.length === 0) {
    const fallback = LIFT_ARROW_FALLBACK_RATIOS.map(
      ratio => line.length * ratio,
    ).find(
      distance =>
        distance >= markLength &&
        distance <= line.length - markLength &&
        isFree(distance),
    );
    distances = fallback === undefined ? [] : [fallback];
  }

  return distances.map((distance, index) => {
    const point = getPointAtDistance(line, distance);
    return {
      id: `${id}:${index}`,
      x: point.x,
      y: point.y,
      angle: getTangentAngle(line, distance, Math.max(8, markLength)),
    };
  });
};

/** 矢羽のパス。単純な三角形より、切り欠きのある矢の方が向きが読める */
export const getDirectionMarkPath = (length: number, halfWidth: number) => {
  const tip = length * 0.5;
  const back = -length * 0.5;
  const notch = -length * 0.14;

  return [
    `M ${tip.toFixed(2)} 0`,
    `L ${back.toFixed(2)} ${(-halfWidth).toFixed(2)}`,
    `L ${notch.toFixed(2)} 0`,
    `L ${back.toFixed(2)} ${halfWidth.toFixed(2)}`,
    "Z",
  ].join(" ");
};
