import type {
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  Map as MapLibreMap,
} from "maplibre-gl";
import type {
  CourseColorMode,
  MapTileVariant,
  SelectedMapFeature,
} from "../types";
import { SELECTED_LIFT_COLOR } from "../utils/lineStyle";

export const FINALIZED_SOURCE = {
  courses: "finalized-courses",
  courseOutlines: "finalized-course-outlines",
  lifts: "finalized-lifts",
  liftStations: "finalized-lift-stations",
  /** 止まっているリフトの山形を置く点。名前と重ならない位置を useLineLabelMarkers が決める */
  liftArrows: "finalized-lift-arrows",
} as const;

export const FINALIZED_LAYER = {
  courseNightCasing: "finalized-course-night-casing",
  liftNightCasing: "finalized-lift-night-casing",
  courseCasing: "finalized-course-casing",
  courseLine: "finalized-course-line",
  courseUngroomedMask: "finalized-course-ungroomed-mask",
  courseVariableMask: "finalized-course-variable-mask",
  courseArrow: "finalized-course-arrow",
  liftArrow: "finalized-lift-arrow",
  liftCasing: "finalized-lift-casing",
  liftSelectionHalo: "finalized-lift-selection-halo",
  liftSelectionCasing: "finalized-lift-selection-casing",
  liftLine: "finalized-lift-line",
  liftBlink: "finalized-lift-blink",
  liftFlowSlow: "finalized-lift-flow-slow",
  liftFlowNormal: "finalized-lift-flow-normal",
  liftFlowFast: "finalized-lift-flow-fast",
  liftFlowSlowOpen: "finalized-lift-flow-slow-open",
  liftFlowNormalOpen: "finalized-lift-flow-normal-open",
  liftFlowFastOpen: "finalized-lift-flow-fast-open",
  liftStation: "finalized-lift-station",
  courseHit: "finalized-course-hit",
  liftHit: "finalized-lift-hit",
} as const;

/**
 * 何かを選択しているときの、それ以外の線。
 * 薄くしすぎると形も位置も分からなくなるので、コースは濃いめの灰色に
 * 白い縁を残して形を読めるようにする。リフトは目印になるので、
 * コースより濃い紺で実線にして、どこにあるかをはっきり残す。
 */
const DIMMED_STYLE = {
  course: { color: "#64748B", opacity: 0.72, casingOpacity: 0.5 },
  lift: { color: "#1E293B", opacity: 0.8, casingOpacity: 0.55 },
} as const;
export const MUTED_LINE_OPACITY = 0.2;
/** 投稿を出しているときのコース・リフトの濃さ。選択中の線は薄くしない */
const COMMUNITY_LINE_OPACITY = 0.5;
export const ARROW_ICON_ID = "finalized-direction-arrow";
/** 止まっているリフトの上り方向の山形。数が速さ（低速 1・標準 2・高速 3） */
export const LIFT_ARROW_ICON_ID = {
  slow: "finalized-lift-arrow-slow",
  normal: "finalized-lift-arrow-normal",
  fast: "finalized-lift-arrow-fast",
} as const;

export const EMPTY_STYLE_STATE: FinalizedStyleState = {
  courseColorMode: "difficulty",
  showOpenOnly: false,
  selectedFeature: null,
  isFocusMode: false,
  tileVariant: "pale",
};

export type FinalizedStyleState = {
  courseColorMode: CourseColorMode;
  showOpenOnly: boolean;
  showUngroomed?: boolean;
  selectedFeature: SelectedMapFeature | null;
  isFocusMode: boolean;
  tileVariant: MapTileVariant;
  /** 投稿を地図に出しているか。写真や点を目立たせるため、コースとリフトを薄くする */
  showCommunityPosts?: boolean;
  /**
   * 運行中でないリフト（待機・運休・不明）も流すか（設定「止まっているリフトも流す」）。
   * 既定は流さず、上り方向の山形（数が速さ）を線の上に置く。
   */
  flowStoppedLifts?: boolean;
};

/** ズーム別の線幅。難易度モードと斜度モードで同じ太さにする */
const widthByZoom = (
  stops: readonly (readonly [number, number])[],
): DataDrivenPropertyValueSpecification<number> =>
  [
    "interpolate",
    ["linear"],
    ["zoom"],
    ...stops.flat(),
  ] as unknown as DataDrivenPropertyValueSpecification<number>;

export const FINALIZED_LINE_WIDTH_STOPS = {
  course: [
    [12, 2],
    [14, 3],
    [16, 4.4],
    [18, 6],
  ],
  // コースに埋もれないよう、リフトはコースと同じくらいの太さにする
  lift: [
    [12, 2.2],
    [14, 3.1],
    [16, 4.4],
    [18, 5.8],
  ],
} as const;
export const FINALIZED_CASING_EXTRA = { pale: 1.8, photo: 2.2 } as const;
export const FINALIZED_NIGHT_EXTRA = { course: 3, lift: 5 } as const;
const COURSE_WIDTH = FINALIZED_LINE_WIDTH_STOPS.course;
const LIFT_WIDTH = FINALIZED_LINE_WIDTH_STOPS.lift;

/** 流れる破線の太さ。細すぎると動きが読めないので、線幅の 3/4 で描く */
export const LIFT_FLOW_WIDTH_FACTOR = 0.74;

/**
 * 流れる破線のコマ。単位は線幅なので、線幅を変えても見え方が揃う。
 *
 * MapLibre の line-dasharray は要素数が奇数だとパターンを 2 回繰り返して
 * 偶数に直す（塗りと隙間が入れ替わった 2 周期になる）。そのため
 * コマごとに要素数が変わると周期そのものが変わり、リフトによって
 * 色の並びが崩れて見える。どのコマも必ず [塗り, 隙間, 塗り, 隙間] の
 * 4 要素・同じ周期になるように組み立てる。
 */
const FLOW_PERIOD = 14;

/** 1 周期のコマ数。速さごとの frameMs × この数で 1 周期を流し終える */
const FLOW_STEPS = 14;
/** 縞を伸ばし始めるズームと、1 ズームごとに伸ばす倍率 */
const FLOW_GROWTH_START_ZOOM = 14;
const FLOW_GROWTH_PER_ZOOM = 2 ** 0.2;

/**
 * ズームに合う縞の段階（z14 以下は 0、そこから 1 ズームごとに 1）。
 *
 * 縞の位置はいつもリフトの始点から数えるので、縞の長さを変えると
 * すべての縞が始点を中心に伸び縮みする。拡大の途中で付け直すと、
 * 縞が始点側（流れと逆向き）へずれて見えるため、途中では変えない。
 *
 * MapLibre は破線の 1 周期を
 * 「line-dasharray の合計 × 整数ズームでの線幅 × 2^(ズームの小数部)」px で描く。
 * 整数ズームの間は地図と一緒に伸び、整数ズームをまたぐ所で
 * MapLibre 自身が縞を付け直す（約 0.3 秒で切り替える）。
 * 段階を変えるのはその付け直しと同じ所だけにして、縞が大きくなるぶんを
 * 少し足す（線幅は拡大してもあまり太くならず、そのままだと
 * 拡大するほど 1 本のリフトに縞が詰まって細かく見えるため）。
 */
export const getFlowDashLevel = (zoom: number) =>
  Math.max(0, Math.floor(zoom) - FLOW_GROWTH_START_ZOOM);

const round3 = (value: number) => Math.round(value * 1000) / 1000;

const FLOW_DASH_FRAMES_BY_LEVEL = new Map<number, number[][]>();

/**
 * 段階ごとの流れる破線のコマ。1 コマで 1/14 周期ずつ送る。
 * 2 色が同じ長さになるように、周期のちょうど半分を塗る。
 */
export const getFlowDashFrames = (level: number): number[][] => {
  const cached = FLOW_DASH_FRAMES_BY_LEVEL.get(level);
  if (cached) return cached;
  const period = round3(FLOW_PERIOD * FLOW_GROWTH_PER_ZOOM ** level);
  const dash = round3(period / 2);
  const frames = Array.from({ length: FLOW_STEPS }, (_, index) => {
    const phase = round3((period * index) / FLOW_STEPS);
    // 丸めの誤差で 0.001 の切れ端ができないよう、少しの差は周期内とみなす
    if (phase + dash <= period + 0.002) {
      return [0, phase, dash, Math.max(0, round3(period - phase - dash))];
    }
    // 周期をまたぐぶんは先頭に回す。末尾の隙間 0 で次の周期の頭とつながる
    const head = round3(phase + dash - period);
    return [head, round3(period - dash), round3(dash - head), 0];
  });
  FLOW_DASH_FRAMES_BY_LEVEL.set(level, frames);
  return frames;
};

export const FLOW_STEP_COUNT = FLOW_STEPS;
export const FLOW_DASH_FRAMES = getFlowDashFrames(0);

/**
 * 速さごとの流れるレイヤー。line-dasharray は式にできないので分ける。
 *
 * frameMs は 1 コマぶんの間隔で、1 周期を流し終えるまでの時間はその 14 倍になる。
 * 高速リフトと低速リフトの差が読み取りにくかったため、
 * fast:normal:slow をおよそ 1:2.5:5 まで広げている（以前は 1:1.7:2.5 程度）。
 */
export const LIFT_FLOW_LAYERS = [
  {
    id: FINALIZED_LAYER.liftFlowSlowOpen,
    speed: "slow",
    frameMs: 200,
    open: true,
  },
  {
    id: FINALIZED_LAYER.liftFlowNormalOpen,
    speed: "normal",
    frameMs: 100,
    open: true,
  },
  {
    id: FINALIZED_LAYER.liftFlowFastOpen,
    speed: "fast",
    frameMs: 40,
    open: true,
  },
  {
    id: FINALIZED_LAYER.liftFlowSlow,
    speed: "slow",
    frameMs: 200,
    open: false,
  },
  {
    id: FINALIZED_LAYER.liftFlowNormal,
    speed: "normal",
    frameMs: 100,
    open: false,
  },
  { id: FINALIZED_LAYER.liftFlowFast, speed: "fast", frameMs: 40, open: false },
] as const;

/**
 * 流れる破線を重ねるリフト。
 *
 * 流れるのは運行中のリフトだけ（流れている＝動いている）。運行中以外のレイヤーは、
 * 設定「止まっているリフトも流す」を入れたときだけ出す（getStoppedLiftFlowVisibility）。
 * そのときも「営業中のみ」では運行中以外のコマ送りを止めるので、
 * 押した瞬間の縞のまま止まり、外すとその位置から流れ出す。
 */
export const getLiftFlowFilter = (
  layer: (typeof LIFT_FLOW_LAYERS)[number],
): FilterSpecification => [
  "all",
  ["==", ["coalesce", ["get", "flowSpeed"], "normal"], layer.speed],
  [layer.open ? "==" : "!=", ["get", "status"], "open"],
];

/**
 * 流れる破線の濃さ。
 * 二色の差が読めないと動きが見えないので、どの状態でも濃いまま出す。
 * 「薄さ」は流れる色そのものと、下の地の線の濃さ（LINE_STATUS_OPACITY）で作る。
 */
const FLOW_STATUS_OPACITY: ExpressionSpecification = [
  "match",
  ["get", "status"],
  "open",
  0.95,
  "limited",
  0.95,
  "closed",
  0.9,
  0.95,
];

/** リフトの地の線の濃さ。運休・不明はここで沈める */
const LINE_STATUS_OPACITY: ExpressionSpecification = [
  "match",
  ["get", "status"],
  "closed",
  0.72,
  "unknown",
  0.88,
  1,
];

const scaleWidth = (
  stops: readonly (readonly [number, number])[],
  factor: number,
  extra = 0,
): DataDrivenPropertyValueSpecification<number> =>
  widthByZoom(
    stops.map(
      ([zoom, width]) => [zoom, width * factor + extra] as [number, number],
    ),
  );

const isSelectedExpression = (
  selected: SelectedMapFeature | null,
  kind: "course" | "lift",
): ExpressionSpecification =>
  selected && selected.kind === kind
    ? selected.kind === "course" && selected.routeId
      ? ["==", ["get", "routeId"], selected.routeId]
      : ["==", ["get", "sourceId"], selected.id]
    : ["literal", false];

/**
 * 何かを選択しているときの、それ以外の線。
 * コースを選んでいるときのリフトは沈めない。動きと色で位置と向きが読めるので、
 * 選んだコースへの行き方の目印としてふだんどおり見せる。
 */
const isDimmedExpression = (
  state: FinalizedStyleState,
  kind: "course" | "lift",
): ExpressionSpecification =>
  state.selectedFeature &&
  (kind === "course" || state.selectedFeature.kind === "lift")
    ? ["!", isSelectedExpression(state.selectedFeature, kind)]
    : ["literal", false];

/** 投稿を出しているときに、選択中以外の線へ掛ける濃さ */
const communityFade = (state: FinalizedStyleState) =>
  state.showCommunityPosts ? COMMUNITY_LINE_OPACITY : 1;

export const getLineOpacity = (
  state: FinalizedStyleState,
  kind: "course" | "lift",
): DataDrivenPropertyValueSpecification<number> =>
  kind === "lift"
    ? [
        "case",
        isSelectedExpression(state.selectedFeature, "lift"),
        1,
        isDimmedExpression(state, kind),
        DIMMED_STYLE[kind].opacity * communityFade(state),
        state.showCommunityPosts
          ? ["*", LINE_STATUS_OPACITY, COMMUNITY_LINE_OPACITY]
          : LINE_STATUS_OPACITY,
      ]
    : state.showCommunityPosts
      ? [
          "case",
          isSelectedExpression(state.selectedFeature, "course"),
          1,
          isDimmedExpression(state, kind),
          DIMMED_STYLE[kind].opacity * COMMUNITY_LINE_OPACITY,
          COMMUNITY_LINE_OPACITY,
        ]
      : [
          "case",
          isDimmedExpression(state, kind),
          DIMMED_STYLE[kind].opacity,
          1,
        ];

export const getLineColor = (
  state: FinalizedStyleState,
  kind: "course" | "lift",
): DataDrivenPropertyValueSpecification<string> => [
  "case",
  isDimmedExpression(state, kind),
  DIMMED_STYLE[kind].color,
  ["get", "color"],
];

/**
 * ズーム別の線幅。ズームごとの値を case で出し分ける。
 *
 * case の枝それぞれに interpolate を置くと
 * 「zoom を使った interpolate は式にひとつだけ」という制約に触れるため、
 * interpolate を外側、case を内側にする。
 */
const widthByZoomAndCase = (
  stops: readonly (readonly [number, number])[],
  toValue: (width: number) => ExpressionSpecification,
): DataDrivenPropertyValueSpecification<number> =>
  [
    "interpolate",
    ["linear"],
    ["zoom"],
    ...stops.flatMap(([zoom, width]) => [zoom, toValue(width)]),
  ] as unknown as DataDrivenPropertyValueSpecification<number>;

export const getLineWidth = (
  state: FinalizedStyleState,
  kind: "course" | "lift",
): DataDrivenPropertyValueSpecification<number> => {
  const stops = kind === "course" ? COURSE_WIDTH : LIFT_WIDTH;
  const focus = state.isFocusMode ? 0.3 : 0;
  const base = focus;

  return widthByZoomAndCase(stops, width => [
    "case",
    isSelectedExpression(state.selectedFeature, kind),
    width + focus + 1.6,
    width + base,
  ]);
};

/**
 * 流れる破線の濃さ。
 * リフトを選んでいるときのほかのリフトや投稿を出しているときも、流れは止めずに薄くして残す。
 */
export const getFlowOpacity = (
  state: FinalizedStyleState,
): DataDrivenPropertyValueSpecification<number> => [
  "case",
  isSelectedExpression(state.selectedFeature, "lift"),
  FLOW_STATUS_OPACITY,
  isDimmedExpression(state, "lift"),
  ["*", FLOW_STATUS_OPACITY, 0.45 * communityFade(state)],
  ["*", FLOW_STATUS_OPACITY, communityFade(state)],
];

/**
 * 点滅中のリフトの濃さ。
 * 生の数値で上書きすると選択中の沈み込みが消えてしまうので、
 * 同じ case を通してから点滅の値を入れる。
 */
export const getBlinkOpacity = (
  state: FinalizedStyleState,
  blink: number,
): DataDrivenPropertyValueSpecification<number> => [
  "case",
  isSelectedExpression(state.selectedFeature, "lift"),
  blink,
  isDimmedExpression(state, "lift"),
  DIMMED_STYLE.lift.opacity * communityFade(state),
  blink * communityFade(state),
];

export const getCasingWidth = (
  state: FinalizedStyleState,
  kind: "course" | "lift",
): DataDrivenPropertyValueSpecification<number> => {
  const stops = kind === "course" ? COURSE_WIDTH : LIFT_WIDTH;
  const isPhoto = state.tileVariant === "photo";
  const extra =
    (state.isFocusMode ? 0.3 : 0) +
    (isPhoto ? FINALIZED_CASING_EXTRA.photo : FINALIZED_CASING_EXTRA.pale);
  // 選択時の芯線の拡幅に追従し、白い縁の幅を保つ。
  return widthByZoomAndCase(stops, width => [
    "case",
    isSelectedExpression(state.selectedFeature, kind),
    width + extra + 1.6,
    width + extra,
  ]);
};

export const getCasingOpacity = (
  state: FinalizedStyleState,
  kind: "course" | "lift",
): ExpressionSpecification => [
  "case",
  isDimmedExpression(state, kind),
  DIMMED_STYLE[kind].casingOpacity,
  state.tileVariant === "photo" ? 0.74 : 0.56,
];

/** 夜間営業の黄色い外側。選択中の線幅と白い縁に追従する。 */
const getNightCasingWidth = (
  state: FinalizedStyleState,
  kind: "course" | "lift",
): DataDrivenPropertyValueSpecification<number> => {
  const stops = kind === "course" ? COURSE_WIDTH : LIFT_WIDTH;
  const isPhoto = state.tileVariant === "photo";
  const casingExtra =
    (state.isFocusMode ? 0.3 : 0) +
    (isPhoto ? FINALIZED_CASING_EXTRA.photo : FINALIZED_CASING_EXTRA.pale);
  const nightExtra = FINALIZED_NIGHT_EXTRA[kind];
  return widthByZoomAndCase(stops, width => [
    "case",
    isSelectedExpression(state.selectedFeature, kind),
    kind === "lift"
      ? width + 8 + nightExtra
      : width + casingExtra + 1.6 + nightExtra,
    width + casingExtra + nightExtra,
  ]);
};

const getNightCasingFilter = (
  state: FinalizedStyleState,
  kind: "course" | "lift",
): FilterSpecification => [
  "all",
  ["literal", kind === "lift" || state.courseColorMode === "difficulty"],
  ["==", ["get", "night"], true],
  ["!", isDimmedExpression(state, kind)],
];

const getNightCasingOpacity = (
  state: FinalizedStyleState,
  kind: "course" | "lift",
): ExpressionSpecification => [
  "case",
  isDimmedExpression(state, kind),
  DIMMED_STYLE[kind].casingOpacity,
  1,
];

const getNightAwareCasingOpacity = (
  state: FinalizedStyleState,
  kind: "course" | "lift",
): DataDrivenPropertyValueSpecification<number> => [
  "case",
  [
    "all",
    ["==", ["get", "night"], true],
    ["literal", kind === "lift" || state.courseColorMode === "difficulty"],
  ],
  getNightCasingOpacity(state, kind),
  getCasingOpacity(state, kind),
];

/**
 * 非圧雪コースの破線。
 *
 * 色付きの線そのものを破線にはしない。斜度モードではコースを頂点ごとに
 * 分割して色を変えており、line-dasharray は地物ごとに先頭から描き直されるため、
 * 縮小して 1 片が破線 1 周期より短くなると「線が途切れる前に地物が終わる」状態に
 * なって実線に見えてしまう。
 *
 * そこで、分割していないコース 1 本ぶんの線（courseOutlines）を白で重ねて
 * 「隙間」の側を描く。破線の周期はコース全長に対して連なるので、
 * どこまで縮小しても点線のまま、色は分割した線のグラデーションが残る。
 *
 * dasharray の単位は「線幅」なので、そのまま固定値にすると縮小したときに
 * 破線が線幅ごと縮む。ズームごとに線幅で割り戻して、画面上ではどの倍率でも
 * だいたい 6px 描いて 4.5px 空ける形に揃える。
 *
 * 先頭の 0 は「塗らない区間」から始める指定。[0, 描く, 空ける] の並びで、
 * 元の破線とちょうど裏返しの位置（＝隙間になるところ）だけを白く塗る。
 */
export const UNGROOMED_MASK_DASH_AT_ZOOM_16 = [0, 1.5, 1.1] as const;
export const VARIABLE_MASK_DASH_AT_ZOOM_16 = [0, 3, 1.1] as const;

export const UNGROOMED_MASK_DASH: DataDrivenPropertyValueSpecification<
  number[]
> = [
  "step",
  ["zoom"],
  // 配列そのものを式の戻り値にするので literal で包む。
  // 素の配列は式の呼び出しとして読まれ、レイヤーごと弾かれてしまう。
  ["literal", [0, 3, 2.2]],
  13,
  ["literal", [0, 2.4, 1.8]],
  14,
  ["literal", [0, 2, 1.5]],
  15,
  ["literal", [0, 1.7, 1.25]],
  16,
  ["literal", [...UNGROOMED_MASK_DASH_AT_ZOOM_16]],
  17,
  ["literal", [0, 1.3, 0.95]],
] as unknown as DataDrivenPropertyValueSpecification<number[]>;

export const VARIABLE_MASK_DASH: DataDrivenPropertyValueSpecification<
  number[]
> = [
  "step",
  ["zoom"],
  ["literal", [0, 6, 2.2]],
  13,
  ["literal", [0, 4.8, 1.8]],
  14,
  ["literal", [0, 4, 1.5]],
  15,
  ["literal", [0, 3.4, 1.25]],
  16,
  ["literal", [...VARIABLE_MASK_DASH_AT_ZOOM_16]],
  17,
  ["literal", [0, 2.6, 0.95]],
] as unknown as DataDrivenPropertyValueSpecification<number[]>;

/**
 * 隙間を空ける対象。全体を見ているときだけ点線にする。
 * コースを選んでいる間は圧雪を詳細の名前横と断面図で示すので、地図は実線で形を見せる。
 */
const getUngroomedMaskFilter = (
  state: FinalizedStyleState,
  variable = false,
): FilterSpecification => [
  "all",
  ["literal", state.showUngroomed !== false],
  ["literal", state.selectedFeature?.kind !== "course"],
  ["==", ["get", "grooming"], variable ? "variable" : "ungroomed"],
];

/** 運行中以外の流れる破線を出すか（設定を入れたときだけ） */
export const getStoppedLiftFlowVisibility = (state: FinalizedStyleState) =>
  state.flowStoppedLifts ? "visible" : "none";

/** 止まっているリフトの山形を出すか（流していないときだけ） */
export const getLiftArrowVisibility = (state: FinalizedStyleState) =>
  state.flowStoppedLifts ? "none" : "visible";

const getLiftArrowOpacity = (
  state: FinalizedStyleState,
): DataDrivenPropertyValueSpecification<number> => [
  "case",
  isSelectedExpression(state.selectedFeature, "lift"),
  1,
  isDimmedExpression(state, "lift"),
  0.45 * communityFade(state),
  communityFade(state),
];

/** 矢羽の間隔。線幅ではなく画面上の読みやすさで決める */
const ARROW_SPACING: DataDrivenPropertyValueSpecification<number> = [
  "interpolate",
  ["linear"],
  ["zoom"],
  13,
  200,
  15,
  145,
  17,
  105,
  18,
  95,
];

const ARROW_SIZE: DataDrivenPropertyValueSpecification<number> = [
  "interpolate",
  ["linear"],
  ["zoom"],
  13,
  0.44,
  15,
  0.5,
  17,
  0.55,
  18,
  0.6,
];

/**
 * 中間駅の白丸。線の太さより大きくして、線の上でも駅だと分かるようにする。
 * 縁はリフトと同じ色にし、どのリフトの駅かを色でも結びつける。
 */
export const LIFT_STATION_MIN_ZOOM = 13;
const LIFT_STATION_RADIUS: DataDrivenPropertyValueSpecification<number> = [
  "interpolate",
  ["linear"],
  ["zoom"],
  13,
  4.6,
  15,
  6.4,
  17,
  8,
  18,
  9,
];
const LIFT_STATION_STROKE: DataDrivenPropertyValueSpecification<number> = [
  "interpolate",
  ["linear"],
  ["zoom"],
  13,
  2.2,
  16,
  3,
  18,
  3.6,
];

const getLiftStationStrokeColor = (
  state: FinalizedStyleState,
): DataDrivenPropertyValueSpecification<string> => [
  "case",
  isDimmedExpression(state, "lift"),
  DIMMED_STYLE.lift.color,
  ["get", "color"],
];

/** タップ判定用の透明な線。細い線をそのまま狙わせると当たらない */
const createHitLayer = (
  id: string,
  source: string,
  hitWidth: number,
): LayerSpecification => ({
  id,
  type: "line",
  source,
  layout: { "line-cap": "round", "line-join": "round" },
  paint: { "line-color": "#000000", "line-opacity": 0, "line-width": hitWidth },
});

const getLiftSelectionFilter = (
  state: FinalizedStyleState,
): FilterSpecification => isSelectedExpression(state.selectedFeature, "lift");

export const createFinalizedLayers = (
  state: FinalizedStyleState,
  hitWidth: number,
): LayerSpecification[] => [
  {
    id: FINALIZED_LAYER.courseNightCasing,
    type: "line",
    source: FINALIZED_SOURCE.courseOutlines,
    filter: getNightCasingFilter(state, "course"),
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#FACC15",
      "line-width": getNightCasingWidth(state, "course"),
      "line-opacity": getLineOpacity(state, "course"),
    },
  },
  {
    id: FINALIZED_LAYER.liftNightCasing,
    type: "line",
    source: FINALIZED_SOURCE.lifts,
    filter: getNightCasingFilter(state, "lift"),
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#FACC15",
      "line-width": getNightCasingWidth(state, "lift"),
      "line-opacity": getNightCasingOpacity(state, "lift"),
    },
  },
  {
    id: FINALIZED_LAYER.courseCasing,
    type: "line",
    source: FINALIZED_SOURCE.courseOutlines,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#f8fafc",
      "line-width": getCasingWidth(state, "course"),
      "line-opacity": getNightAwareCasingOpacity(state, "course"),
    },
  },
  {
    id: FINALIZED_LAYER.liftCasing,
    type: "line",
    source: FINALIZED_SOURCE.lifts,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#f8fafc",
      "line-width": getCasingWidth(state, "lift"),
      "line-opacity": getNightAwareCasingOpacity(state, "lift"),
    },
  },
  // 圧雪・非圧雪をまとめて実線で描く。斜度モードでは 1 コースが
  // 頂点ごとの細片に分かれていて、そのグラデーションをそのまま出す。
  {
    id: FINALIZED_LAYER.courseLine,
    type: "line",
    source: FINALIZED_SOURCE.courses,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": getLineColor(state, "course"),
      "line-width": getLineWidth(state, "course"),
      "line-opacity": getLineOpacity(state, "course"),
    },
  },
  // 非圧雪コースの隙間。分割していない 1 本の線から破線の裏返しを白で重ねて、
  // 上の色付きの線を点線に見せる。
  {
    id: FINALIZED_LAYER.courseUngroomedMask,
    type: "line",
    source: FINALIZED_SOURCE.courseOutlines,
    filter: getUngroomedMaskFilter(state),
    layout: { "line-cap": "butt", "line-join": "round" },
    paint: {
      "line-color": "#f8fafc",
      "line-width": getLineWidth(state, "course"),
      "line-opacity": getLineOpacity(state, "course"),
      "line-dasharray": UNGROOMED_MASK_DASH,
    },
  },
  {
    id: FINALIZED_LAYER.courseVariableMask,
    type: "line",
    source: FINALIZED_SOURCE.courseOutlines,
    filter: getUngroomedMaskFilter(state, true),
    layout: { "line-cap": "butt", "line-join": "round" },
    paint: {
      "line-color": "#f8fafc",
      "line-width": getLineWidth(state, "course"),
      "line-opacity": getLineOpacity(state, "course"),
      "line-dasharray": VARIABLE_MASK_DASH,
    },
  },
  {
    id: FINALIZED_LAYER.liftSelectionHalo,
    type: "line",
    source: FINALIZED_SOURCE.lifts,
    filter: getLiftSelectionFilter(state),
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": SELECTED_LIFT_COLOR,
      "line-width": scaleWidth(LIFT_WIDTH, 1, 8),
      "line-opacity": 0.95,
    },
  },
  {
    id: FINALIZED_LAYER.liftSelectionCasing,
    type: "line",
    source: FINALIZED_SOURCE.lifts,
    filter: getLiftSelectionFilter(state),
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#f8fafc",
      "line-width": scaleWidth(LIFT_WIDTH, 1, 4),
      "line-opacity": 1,
    },
  },
  {
    id: FINALIZED_LAYER.liftLine,
    type: "line",
    source: FINALIZED_SOURCE.lifts,
    filter: ["!=", ["get", "status"], "limited"],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": getLineColor(state, "lift"),
      "line-width": getLineWidth(state, "lift"),
      "line-opacity": getLineOpacity(state, "lift"),
    },
  },
  // 待機中のリフトは赤く点滅させる。opacity は useLiftAnimation が動かす
  {
    id: FINALIZED_LAYER.liftBlink,
    type: "line",
    source: FINALIZED_SOURCE.lifts,
    filter: ["==", ["get", "status"], "limited"],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": getLineColor(state, "lift"),
      "line-width": getLineWidth(state, "lift"),
      "line-opacity": getLineOpacity(state, "lift"),
    },
  },
  // 運行中のリフトに流れる破線を重ねる。速さで流す間隔を変えたいので、
  // line-dasharray を式にできない都合上、速さごとにレイヤーを分ける。
  // 運行中以外のレイヤーは、設定を入れたときだけ出す
  ...LIFT_FLOW_LAYERS.map(
    (layer): LayerSpecification => ({
      id: layer.id,
      type: "line",
      source: FINALIZED_SOURCE.lifts,
      filter: getLiftFlowFilter(layer),
      // キャップは butt のまま。round にすると MapLibre が周期をまたぐ
      // 塗り（先頭の切れ端と末尾）をつなげてくれず、コマによって
      // 短い点が余分に描かれてしまう。
      layout: {
        "line-cap": "butt",
        "line-join": "round",
        visibility: layer.open
          ? "visible"
          : getStoppedLiftFlowVisibility(state),
      },
      paint: {
        "line-color": ["get", "flowColor"],
        "line-width": scaleWidth(LIFT_WIDTH, LIFT_FLOW_WIDTH_FACTOR),
        "line-opacity": getFlowOpacity(state),
        "line-dasharray": FLOW_DASH_FRAMES[0],
        // MapLibre は line-dasharray を「前の柄と次の柄のクロスフェード」で
        // 補間する。既定の 300ms のままコマ送りすると、常に 2 つの柄が
        // 重なって見え、塗りの長さが伸び縮みしているように見える。
        "line-dasharray-transition": { duration: 0, delay: 0 },
      },
    }),
  ),
  {
    id: FINALIZED_LAYER.liftStation,
    type: "circle",
    source: FINALIZED_SOURCE.liftStations,
    minzoom: LIFT_STATION_MIN_ZOOM,
    paint: {
      "circle-radius": LIFT_STATION_RADIUS,
      "circle-color": "#f8fafc",
      "circle-stroke-color": getLiftStationStrokeColor(state),
      "circle-stroke-width": LIFT_STATION_STROKE,
      // 下の線が透けて見えないよう、白丸は常に不透明にする
      "circle-opacity": 1,
      "circle-stroke-opacity": 1,
      "circle-pitch-alignment": "map",
    },
  },
  createHitLayer(
    FINALIZED_LAYER.courseHit,
    FINALIZED_SOURCE.courseOutlines,
    hitWidth,
  ),
  createHitLayer(FINALIZED_LAYER.liftHit, FINALIZED_SOURCE.lifts, hitWidth),
  {
    id: FINALIZED_LAYER.courseArrow,
    type: "symbol",
    source: FINALIZED_SOURCE.courseOutlines,
    minzoom: 13,
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": ARROW_SPACING,
      "icon-image": ARROW_ICON_ID,
      "icon-size": ARROW_SIZE,
      "icon-rotation-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
    paint: {
      "icon-opacity": ["case", isDimmedExpression(state, "course"), 0.45, 1],
    },
  },
  // 止まっているリフトは流さず、上り方向の山形を置く。山形の数が速さ。
  // 置く点と向きは、名前と重ならないよう useLineLabelMarkers が決めて渡す
  {
    id: FINALIZED_LAYER.liftArrow,
    type: "symbol",
    source: FINALIZED_SOURCE.liftArrows,
    layout: {
      "icon-image": [
        "match",
        ["coalesce", ["get", "flowSpeed"], "normal"],
        "slow",
        LIFT_ARROW_ICON_ID.slow,
        "fast",
        LIFT_ARROW_ICON_ID.fast,
        LIFT_ARROW_ICON_ID.normal,
      ],
      "icon-size": ARROW_SIZE,
      "icon-rotate": ["get", "rotation"],
      "icon-rotation-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      visibility: getLiftArrowVisibility(state),
    },
    paint: { "icon-opacity": getLiftArrowOpacity(state) },
  },
];

/** 状態が変わったときに、レイヤーを作り直さず paint だけ差し替える */
export const applyFinalizedStyleState = (
  map: MapLibreMap,
  state: FinalizedStyleState,
) => {
  const set = (layerId: string, property: string, value: unknown) => {
    if (!map.getLayer(layerId)) return;
    map.setPaintProperty(
      layerId,
      property as "line-color",
      value as DataDrivenPropertyValueSpecification<string>,
    );
  };

  if (map.getLayer(FINALIZED_LAYER.courseUngroomedMask)) {
    map.setFilter(
      FINALIZED_LAYER.courseUngroomedMask,
      getUngroomedMaskFilter(state),
    );
  }
  if (map.getLayer(FINALIZED_LAYER.courseVariableMask)) {
    map.setFilter(
      FINALIZED_LAYER.courseVariableMask,
      getUngroomedMaskFilter(state, true),
    );
  }
  set(
    FINALIZED_LAYER.courseVariableMask,
    "line-width",
    getLineWidth(state, "course"),
  );
  set(
    FINALIZED_LAYER.courseVariableMask,
    "line-opacity",
    getLineOpacity(state, "course"),
  );

  if (map.getLayer(FINALIZED_LAYER.courseNightCasing)) {
    map.setFilter(
      FINALIZED_LAYER.courseNightCasing,
      getNightCasingFilter(state, "course"),
    );
  }
  if (map.getLayer(FINALIZED_LAYER.liftNightCasing)) {
    map.setFilter(
      FINALIZED_LAYER.liftNightCasing,
      getNightCasingFilter(state, "lift"),
    );
  }

  for (const layerId of [
    FINALIZED_LAYER.liftSelectionHalo,
    FINALIZED_LAYER.liftSelectionCasing,
  ]) {
    if (map.getLayer(layerId))
      map.setFilter(layerId, getLiftSelectionFilter(state));
  }

  for (const [layerId, kind] of [
    [FINALIZED_LAYER.courseLine, "course"],
    [FINALIZED_LAYER.liftLine, "lift"],
    [FINALIZED_LAYER.liftBlink, "lift"],
  ] as const) {
    set(layerId, "line-color", getLineColor(state, kind));
    set(layerId, "line-width", getLineWidth(state, kind));
    set(layerId, "line-opacity", getLineOpacity(state, kind));
  }

  set(
    FINALIZED_LAYER.courseNightCasing,
    "line-width",
    getNightCasingWidth(state, "course"),
  );
  set(
    FINALIZED_LAYER.courseNightCasing,
    "line-opacity",
    getLineOpacity(state, "course"),
  );
  set(
    FINALIZED_LAYER.liftNightCasing,
    "line-width",
    getNightCasingWidth(state, "lift"),
  );
  set(
    FINALIZED_LAYER.liftNightCasing,
    "line-opacity",
    getNightCasingOpacity(state, "lift"),
  );
  // 隙間の線は白のままで、太さと濃さだけ色付きの線に追従させる
  set(
    FINALIZED_LAYER.courseUngroomedMask,
    "line-width",
    getLineWidth(state, "course"),
  );
  set(
    FINALIZED_LAYER.courseUngroomedMask,
    "line-opacity",
    getLineOpacity(state, "course"),
  );

  set(
    FINALIZED_LAYER.courseCasing,
    "line-width",
    getCasingWidth(state, "course"),
  );
  set(
    FINALIZED_LAYER.courseCasing,
    "line-opacity",
    getNightAwareCasingOpacity(state, "course"),
  );
  set(FINALIZED_LAYER.liftCasing, "line-width", getCasingWidth(state, "lift"));
  set(
    FINALIZED_LAYER.liftCasing,
    "line-opacity",
    getNightAwareCasingOpacity(state, "lift"),
  );
  for (const layer of LIFT_FLOW_LAYERS) {
    set(layer.id, "line-opacity", getFlowOpacity(state));
    if (!layer.open && map.getLayer(layer.id)) {
      map.setLayoutProperty(
        layer.id,
        "visibility",
        getStoppedLiftFlowVisibility(state),
      );
    }
  }
  if (map.getLayer(FINALIZED_LAYER.liftArrow)) {
    map.setLayoutProperty(
      FINALIZED_LAYER.liftArrow,
      "visibility",
      getLiftArrowVisibility(state),
    );
  }
  set(FINALIZED_LAYER.liftArrow, "icon-opacity", getLiftArrowOpacity(state));
  set(
    FINALIZED_LAYER.liftStation,
    "circle-stroke-color",
    getLiftStationStrokeColor(state),
  );

  set(FINALIZED_LAYER.courseArrow, "icon-opacity", [
    "case",
    isDimmedExpression(state, "course"),
    0.45,
    1,
  ]);
};
