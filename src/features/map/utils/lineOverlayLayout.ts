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

/**
 * 名前の前に添える営業状況の印。白い丸の下地に形（○△×?）だけで描き、
 * 色は名前と同じにする（線が難易度・斜度で色分けされているので、印まで
 * 色を変えると読み分けにくい）
 */
export type LabelMark = {
  symbol: "○" | "△" | "×" | "?";
  tone: "open" | "limited" | "closed" | "unknown";
};

/** 印の白い丸の直径（文字の大きさに対する割合）。CSS の .finalized-line-label-mark と揃える */
export const LABEL_MARK_SIZE_EM = 1.6;

/** 印と名前の間の空き（文字の大きさに対する割合）。CSS と揃える */
export const LABEL_MARK_GAP_EM = 0.3;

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

/**
 * コース名・リフト名の文字サイズの既定（文字サイズ設定が最大・PC のとき）。
 * 実際の大きさは globals.css の --map-label-font-size が端末の文字サイズ設定で
 * 決めるので、地図側はそれを読んで labelFontSize に渡す
 */
export const MAP_LABEL_FONT_SIZE = 14;

export const getLabelFontSize = (
  _zoom: number,
  labelFontSize = MAP_LABEL_FONT_SIZE,
) => labelFontSize;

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
  labelFontSize,
}: {
  sources: LabelSource[];
  zoom: number;
  /** これ以上長い線だけ 2 箇所に名前を出す */
  twoLabelMinLength: number;
  measureWidth: (text: string, fontSize: number) => number;
  /** 画面での文字の大きさ（--map-label-font-size）。省くと既定 */
  labelFontSize?: number;
}): LabelCandidate[] => {
  const fontSize = getLabelFontSize(zoom, labelFontSize);
  const labelHeight = fontSize + 3;
  const candidates: LabelCandidate[] = [];

  for (const source of sources) {
    const line = createProjectedLine(source.points);
    if (!line) continue;

    const markWidth = source.mark
      ? fontSize * (LABEL_MARK_SIZE_EM + LABEL_MARK_GAP_EM)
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
      // 印の白い丸は文字より高いので、重なりの判定はその高さで取る
      const boxHeight = source.mark
        ? Math.max(labelHeight, fontSize * LABEL_MARK_SIZE_EM)
        : labelHeight;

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

/** 印だけの丸の直径（px）。縮小時は小さく、寄せるにつれて名前の横の印と同じ大きさまで育てる */
const MARK_ONLY_MIN_SIZE_PX = 12;
const MARK_GROW_FROM_ZOOM = 12;
const MARK_GROW_TO_ZOOM = 14.5;

/**
 * 縮小時の 0 から、寄せた時の 1 まで。地図の上の印（営業状況の印・ライブカメラの印）を
 * 同じ調子で大きくするのに使う
 */
export const getMapMarkGrowth = (zoom: number) =>
  Math.max(
    0,
    Math.min(
      1,
      (zoom - MARK_GROW_FROM_ZOOM) / (MARK_GROW_TO_ZOOM - MARK_GROW_FROM_ZOOM),
    ),
  );

export const getMarkOnlySize = (
  zoom: number,
  labelFontSize = MAP_LABEL_FONT_SIZE,
) => {
  const max = getLabelFontSize(zoom, labelFontSize) * LABEL_MARK_SIZE_EM;
  return (
    MARK_ONLY_MIN_SIZE_PX +
    (max - MARK_ONLY_MIN_SIZE_PX) * getMapMarkGrowth(zoom)
  );
};

/** 印だけを置くときに、他の線から空ける距離（px）。線の太さの半分と縁を含む */
export const MARK_ONLY_LINE_CLEARANCE_PX = 4;

/** 印だけを置く線。positions は良い順の置き場所（courseMarkPlan で前もって決める） */
export type MarkOnlyTarget = {
  id: string;
  kind: OverlayKind;
  primaryId: string;
  mark: LabelMark;
  /** 画面上の点列 */
  points: LayoutPoint[];
  /** 線の実際の長さ（m）。画面の 1px が何 m かを出すのに使う */
  lengthM: number;
  positions: { fraction: number; clearanceM: number }[];
};

/**
 * 営業状況の印だけを置く。どの線にも 1 つずつ必ず置く。
 * 長い線から順に、前もって決めた良い順の位置で試す。
 * 1 巡目: 他の線から丸 1 つぶん離れていて、置いた名前・印と重ならない位置
 * 2 巡目: 他の線にはかかってよいが、名前・印とは重ならない位置
 * 3 巡目: いちばん良い位置に重ねて置く（印の有る無しがまだらにならないように）
 * 印は回さない（△を傾けない）。
 */
export const placeMarkOnlyLabels = ({
  targets,
  zoom,
  placedRects,
  padding,
  labelFontSize,
}: {
  targets: MarkOnlyTarget[];
  zoom: number;
  placedRects: OrientedRect[];
  padding: number;
  /** 画面での文字の大きさ（--map-label-font-size）。省くと既定 */
  labelFontSize?: number;
}): LabelPlacement[] => {
  const size = getMarkOnlySize(zoom, labelFontSize);
  // 要素の文字の大きさから丸の大きさ（1.4em）が決まるので、逆算して渡す
  const fontSize = size / LABEL_MARK_SIZE_EM;
  const clearancePx = size / 2 + MARK_ONLY_LINE_CLEARANCE_PX;
  const placements: LabelPlacement[] = [];

  const lines = targets
    .flatMap(target => {
      const line = createProjectedLine(target.points);
      return line && target.positions.length > 0 ? [{ target, line }] : [];
    })
    .sort((a, b) => b.line.length - a.line.length);

  const toRect = (point: LayoutPoint): OrientedRect => ({
    cx: point.x,
    cy: point.y,
    halfWidth: size / 2 + padding,
    halfHeight: size / 2 + padding,
    angle: 0,
  });
  const place = (
    { target }: (typeof lines)[number],
    point: LayoutPoint,
    rect: OrientedRect,
  ) => {
    placedRects.push(rect);
    placements.push({
      id: `${target.kind}:${target.id}:mark`,
      kind: target.kind,
      selectId: target.primaryId,
      name: "",
      mark: target.mark,
      x: point.x,
      y: point.y,
      angle: 0,
      isSelected: false,
      isMuted: false,
      fontSize,
      boxWidth: size,
      boxHeight: size,
    });
  };
  const tryPlace = (entry: (typeof lines)[number], avoidLines: boolean) => {
    const metersPerPixel = entry.target.lengthM / entry.line.length;
    for (const position of entry.target.positions) {
      if (avoidLines && position.clearanceM / metersPerPixel < clearancePx) {
        continue;
      }
      const point = getPointAtDistance(
        entry.line,
        entry.line.length * position.fraction,
      );
      const rect = toRect(point);
      if (placedRects.some(placed => orientedRectsOverlap(rect, placed))) {
        continue;
      }
      place(entry, point, rect);
      return true;
    }
    return false;
  };

  const second = lines.filter(entry => !tryPlace(entry, true));
  const third = second.filter(entry => !tryPlace(entry, false));
  for (const entry of third) {
    const best = entry.target.positions[0];
    if (!best) continue;
    const point = getPointAtDistance(
      entry.line,
      entry.line.length * best.fraction,
    );
    place(entry, point, toRect(point));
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
