import type { Map as MapLibreMap } from "maplibre-gl";
import { ARROW_ICON_ID, LIFT_ARROW_ICON_ID } from "./finalizedLayers";

const ICON_SIZE = 48;
const PIXEL_RATIO = 2;

const createIconCanvas = () => {
  const size = ICON_SIZE * PIXEL_RATIO;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return null;

  context.scale(PIXEL_RATIO, PIXEL_RATIO);
  return { context, size };
};

const addCanvasImage = (
  map: MapLibreMap,
  id: string,
  context: CanvasRenderingContext2D,
  size: number,
) => {
  const imageData = context.getImageData(0, 0, size, size);
  map.addImage(
    id,
    { width: size, height: size, data: new Uint8Array(imageData.data.buffer) },
    { pixelRatio: PIXEL_RATIO },
  );
};

/**
 * コースの滑走方向を示す矢羽。
 *
 * 線色に依存しない白い矢に薄い暗色の縁を付ける。細い線の上でも向きが読め、
 * 難易度色・斜度色のどちらにも干渉しない。
 * symbol-placement: "line" で線に沿って並ぶので、配置計算は MapLibre 任せ。
 */
export const registerArrowIcon = (map: MapLibreMap) => {
  if (map.hasImage(ARROW_ICON_ID)) return;

  const canvas = createIconCanvas();
  if (!canvas) return;

  const { context, size } = canvas;
  const center = ICON_SIZE / 2;
  const length = ICON_SIZE * 0.72;
  const halfWidth = ICON_SIZE * 0.38;
  const tip = center + length / 2;
  const back = center - length / 2;
  const notch = center - length * 0.14;

  context.beginPath();
  context.moveTo(tip, center);
  context.lineTo(back, center - halfWidth);
  context.lineTo(notch, center);
  context.lineTo(back, center + halfWidth);
  context.closePath();

  context.fillStyle = "rgba(255, 255, 255, 0.97)";
  context.strokeStyle = "rgba(15, 23, 42, 0.55)";
  context.lineWidth = 3;
  context.lineJoin = "round";
  context.fill();
  context.stroke();

  addCanvasImage(map, ARROW_ICON_ID, context, size);
};

/**
 * 止まっているリフトの上り方向を示す山形（›）。数が速さ: 低速 1・標準 2・高速 3。
 *
 * 塗りつぶした矢羽だとリフトの細い線の上では塊に見えてしまい、コースの矢羽とも
 * 見分けにくいので、線を重ねただけの開いた形にする。高さはコースの矢羽と揃えてある。
 */
const LIFT_ARROW_COUNT = { slow: 1, normal: 2, fast: 3 } as const;

export const registerLiftArrowIcons = (map: MapLibreMap) => {
  for (const [speed, count] of Object.entries(LIFT_ARROW_COUNT) as Array<
    [keyof typeof LIFT_ARROW_COUNT, number]
  >) {
    const id = LIFT_ARROW_ICON_ID[speed];
    if (map.hasImage(id)) continue;

    const canvas = createIconCanvas();
    if (!canvas) continue;

    const { context, size } = canvas;
    const center = ICON_SIZE / 2;
    // 開きは約 80°。開きすぎると山形が横に寝て向きが読みにくく、線からのはみ出しも大きい
    const halfHeight = ICON_SIZE * 0.21;
    const depth = ICON_SIZE * 0.25;
    const gap = ICON_SIZE * 0.23;
    const start = center - ((count - 1) * gap) / 2 - depth / 2;

    const trace = () => {
      context.beginPath();
      for (let index = 0; index < count; index += 1) {
        const back = start + index * gap;
        context.moveTo(back, center - halfHeight);
        context.lineTo(back + depth, center);
        context.lineTo(back, center + halfHeight);
      }
    };
    context.lineCap = "round";
    context.lineJoin = "round";
    // 暗い縁を先に引き、その上に白を重ねる。灰色・赤・紫のどの線の上でも読める
    trace();
    context.strokeStyle = "rgba(15, 23, 42, 0.6)";
    context.lineWidth = 8;
    context.stroke();
    trace();
    context.strokeStyle = "rgba(255, 255, 255, 0.98)";
    context.lineWidth = 4.5;
    context.stroke();

    addCanvasImage(map, id, context, size);
  }
};
