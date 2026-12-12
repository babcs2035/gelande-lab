"use client";

import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { COMMUNITY_CLUSTER_DISTANCE } from "@/features/community/mapOverlay";
import { openCommunityMapPosts } from "@/features/community/mapPostStore";
import { FINALIZED_RESORT_LABEL_HIDE_MIN_ZOOM } from "@/features/map/constants";
import { getDetailPanelOverlapRightWidth } from "@/features/map/maplibre/viewport";
import { getMapMarkGrowth } from "@/features/map/utils/lineOverlayLayout";
import {
  getMapSheetInset,
  subscribeMapSheetInset,
} from "@/features/map/utils/mapSheetInset";
import { drawCameraGlyph } from "./cameraHeading";
import type { ResortLiveCameraView } from "./model";
import {
  type LiveCameraFocus,
  openLiveCamera,
  openLiveCameras,
  useOpenLiveCameras,
} from "./openCameraStore";
import { useResortLiveCameras } from "./useResortLiveCameras";

/**
 * これより引いた地図では出さない。スキー場の名前の札が消えてコースの図に変わるところと揃え、
 * スキー場を開いたときの地図（スマホで 11 強）では最初から出す。
 * それより引くと、スキー場の点・名前と重なり、カメラを見る人もいない
 */
const MIN_ZOOM = FINALIZED_RESORT_LABEL_HIDE_MIN_ZOOM;
// 投稿の印（5）より下、コースの名前より上
const MARKER_Z_INDEX = "4";
/** 開いているカメラの印。重なったほかのカメラ・投稿の印より上に出す */
const OPENED_MARKER_Z_INDEX = "20";
const GLYPH_SIZE = 18;
/** 開いたカメラの印を、パネル・シートの縁からこれだけ離して見せる */
const VISIBLE_MARGIN = 40;
/** シートが中段に収まるのを待つ時間。これを過ぎたら寄せ直さない */
const SHEET_SETTLE_WAIT_MS = 1500;
/** 「地点を表示」で寄せるときの拡大の度合い（これより寄っていれば変えない） */
const POINT_FOCUS_ZOOM = 15;
/** まとめた印を押して広げるときの拡大の上限 */
const SPREAD_MAX_ZOOM = 17.5;
/** まとめた印を広げたあとの、いちばん近い2台の画面上の距離（印が重ならない程度） */
const SPREAD_DISTANCE = COMMUNITY_CLUSTER_DISTANCE * 1.5;

// MapLibre が付ける position: absolute を上書きしない（relative を付けない）。
// 台数の数字は、その absolute の印を基準に右上へ置く
const MARKER_CLASSES =
  "live-camera-marker flex cursor-pointer items-center justify-center rounded-full border-2 shadow-md".split(
    " ",
  );
/**
 * 印の直径（px）。縮小時は小さく、寄せると 32px。コースの営業状況の印と
 * 同じ調子（getMapMarkGrowth）で大きくし、大きさの釣り合いを保つ
 */
const MARKER_MIN_SIZE = 24;
const MARKER_MAX_SIZE = 32;
const getMarkerSize = (zoom: number) =>
  MARKER_MIN_SIZE +
  (MARKER_MAX_SIZE - MARKER_MIN_SIZE) * getMapMarkGrowth(zoom);
const OPENED_CLASSES = "border-white bg-sky-600 text-white".split(" ");
const CLOSED_CLASSES = "border-sky-600 bg-white text-sky-700".split(" ");

/**
 * 開閉の色だけを付け替える。className を丸ごと書き換えると、MapLibre が付けた
 * maplibregl-marker（position: absolute）まで消え、印が地図からずれる
 */
const setMarkerOpen = (element: HTMLElement, opened: boolean) => {
  element.classList.remove(...(opened ? CLOSED_CLASSES : OPENED_CLASSES));
  element.classList.add(...(opened ? OPENED_CLASSES : CLOSED_CLASSES));
  element.style.zIndex = opened ? OPENED_MARKER_Z_INDEX : MARKER_Z_INDEX;
};

/** まとめた台数。投稿の印の数と同じ形で、印の右上に出す */
const countBadge = (count: number) => {
  const badge = document.createElement("span");
  badge.className =
    "pointer-events-none absolute -top-2 -right-2 h-5 min-w-5 rounded-full border-2 border-white bg-slate-900 px-1 text-center text-[11px] leading-4 font-bold text-white tabular-nums shadow";
  badge.textContent = String(count);
  return badge;
};

type CameraGroup = {
  key: string;
  cameras: ResortLiveCameraView[];
  coordinates: [number, number];
};

const pointOf = (camera: ResortLiveCameraView): [number, number] => [
  camera.lng as number,
  camera.lat as number,
];

/**
 * 画面上で重なるカメラをまとめる（投稿の印と同じ距離）。
 * 1台だけ開いているときは、そのカメラはまとめずに単独で出す。
 */
const groupCameras = (
  map: MapLibreMap,
  cameras: ResortLiveCameraView[],
  single: string | null,
): CameraGroup[] => {
  const groups: { cameras: ResortLiveCameraView[]; x: number; y: number }[] =
    [];
  const alone: ResortLiveCameraView[] = [];
  for (const camera of cameras) {
    if (camera.id === single) {
      alone.push(camera);
      continue;
    }
    const { x, y } = map.project(pointOf(camera));
    const near = groups.find(
      group =>
        Math.hypot(group.x - x, group.y - y) < COMMUNITY_CLUSTER_DISTANCE,
    );
    if (near) near.cameras.push(camera);
    else groups.push({ cameras: [camera], x, y });
  }
  return [...groups.map(group => group.cameras), ...alone.map(c => [c])].map(
    members => {
      const lng =
        members.reduce((sum, camera) => sum + (camera.lng as number), 0) /
        members.length;
      const lat =
        members.reduce((sum, camera) => sum + (camera.lat as number), 0) /
        members.length;
      return {
        key: members.map(camera => camera.id).join(","),
        cameras: members,
        coordinates: [lng, lat],
      };
    },
  );
};

/** 地図のうち、右パネル・下シートに隠れていない範囲の余白 */
const visiblePadding = (map: MapLibreMap) => {
  const right = getDetailPanelOverlapRightWidth(map);
  const bottom = getMapSheetInset();
  return {
    top: VISIBLE_MARGIN + 16,
    left: VISIBLE_MARGIN,
    right: right + VISIBLE_MARGIN,
    bottom: bottom + VISIBLE_MARGIN,
  };
};

const motionDuration = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 500;

/**
 * まとめた印を押したとき。印どうしが重ならなくなるところまでだけ拡大する
 * （まとめたカメラが全部見える範囲まで・引くことはしない）。パネルは開かない。
 * 同じ柱に向きの違うカメラを付けたときなど、上限まで拡大しても離れないときは、
 * 上限まで寄せて1台目を開く（ほかのカメラは「‹ ›」で送る）。
 */
const spreadCameras = (
  map: MapLibreMap,
  resortId: string,
  cameras: ResortLiveCameraView[],
) => {
  const points = cameras.map(pointOf);
  // 拡大を1段上げると画面上の距離は2倍になるので、いちばん近い2台の距離から決める
  const projected = points.map(point => map.project(point));
  let nearest = Number.POSITIVE_INFINITY;
  for (let i = 0; i < projected.length; i++)
    for (let j = i + 1; j < projected.length; j++)
      nearest = Math.min(
        nearest,
        Math.hypot(
          projected[i].x - projected[j].x,
          projected[i].y - projected[j].y,
        ),
      );
  const zoom = map.getZoom();
  const needed =
    nearest > 0 && Number.isFinite(nearest)
      ? zoom + Math.log2(SPREAD_DISTANCE / nearest)
      : Number.POSITIVE_INFINITY;
  const padding = visiblePadding(map);
  const lngs = points.map(point => point[0]);
  const lats = points.map(point => point[1]);
  const west = Math.min(...lngs);
  const east = Math.max(...lngs);
  const south = Math.min(...lats);
  const north = Math.max(...lats);
  // まとめたカメラが全部、パネル・シートに隠れない範囲に収まるところまでしか寄らない。
  // 引いた地図で遠いカメラまでまとまっていたときに、近い2台だけを見て寄りすぎ、
  // ほかのカメラが画面の外へ出てしまうのを防ぐ（まだ重なる組は、また数字の印になる）
  const fitZoom =
    map.cameraForBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding },
    )?.zoom ?? SPREAD_MAX_ZOOM;
  const target = Math.min(needed, fitZoom, SPREAD_MAX_ZOOM);
  map.easeTo({
    center: [(west + east) / 2, (south + north) / 2],
    // 広げるだけで、引くことはしない
    zoom: Math.max(zoom, target),
    offset: [
      (padding.left - padding.right) / 2,
      (padding.top - padding.bottom) / 2,
    ],
    duration: motionDuration(),
  });
  // 上限まで寄っても離れない（同じ柱に向きの違うカメラを付けたときなど）ときだけ、1台目を開く
  if (needed > SPREAD_MAX_ZOOM && fitZoom >= SPREAD_MAX_ZOOM && cameras[0]) {
    openCommunityMapPosts(resortId, null);
    openLiveCamera(resortId, cameras[0].id);
  }
};

/** 開き方に合わせて地図を動かす */
const focusCameras = (
  map: MapLibreMap,
  points: [number, number][],
  focus: LiveCameraFocus,
) => {
  if (points.length === 0) return;
  const canvas = map.getCanvas();
  const padding = visiblePadding(map);
  const offset: [number, number] = [
    (padding.left - padding.right) / 2,
    (padding.top - padding.bottom) / 2,
  ];
  if (focus === "point") {
    map.easeTo({
      center: points[0],
      zoom: Math.max(map.getZoom(), POINT_FOCUS_ZOOM),
      offset,
      duration: motionDuration(),
    });
    return;
  }
  // 地図は動かさない。印が隠れているときだけ、見えている範囲の真ん中へずらす
  const { x, y } = map.project(points[0]);
  const visible =
    x >= padding.left &&
    x <= canvas.clientWidth - padding.right &&
    y >= padding.top - 16 &&
    y <= canvas.clientHeight - padding.bottom;
  if (visible) return;
  map.easeTo({ center: points[0], offset, duration: motionDuration() });
};

/**
 * 位置の付いたライブカメラを、詳細の地図に印で出す。
 * 印を押すと、投稿1件・コースと同じく、スキー場詳細のパネル（スマホは下シート）に
 * そのカメラを開く（`LiveCameraDetail`）。画面の上で重なるカメラは台数の付いた1つの印に
 * まとめ、押すと印が離れて見えるところまで拡大する。
 */
export function LiveCameraMapOverlay({
  map,
  resortId,
}: {
  map: MapLibreMap;
  resortId: string;
}) {
  const cameras = useResortLiveCameras(resortId);
  const open = useOpenLiveCameras(resortId);
  const openIds = open?.cameraIds ?? null;
  const openKey = openIds?.join(",") ?? null;
  // 印を作り直したときも、開いているカメラの色を保つ
  const openIdsRef = useRef<string[] | null>(openIds);
  openIdsRef.current = openIds;
  const refreshRef = useRef<() => void>(() => {});

  useEffect(() => {
    const placed = cameras.filter(
      camera => camera.lat !== null && camera.lng !== null,
    );
    if (placed.length === 0) return;
    const markers = new Map<
      string,
      { marker: Marker; element: HTMLElement; group: CameraGroup }
    >();
    const paint = () => {
      const ids = openIdsRef.current ?? [];
      for (const { element, group } of markers.values())
        setMarkerOpen(
          element,
          group.cameras.some(camera => ids.includes(camera.id)),
        );
    };
    const render = () => {
      const visible = map.getZoom() >= MIN_ZOOM;
      const ids = openIdsRef.current;
      const groups = visible
        ? groupCameras(map, placed, ids?.length === 1 ? ids[0] : null)
        : [];
      const keys = new Set(groups.map(group => group.key));
      for (const [key, { marker }] of markers)
        if (!keys.has(key)) {
          marker.remove();
          markers.delete(key);
        }
      for (const group of groups) {
        if (markers.has(group.key)) continue;
        const button = document.createElement("button");
        button.type = "button";
        const single = group.cameras.length === 1 ? group.cameras[0] : null;
        if (single) button.dataset.liveCameraMarker = single.id;
        else button.dataset.liveCameraGroup = group.key;
        const names = group.cameras.map(camera => camera.name).join("、");
        button.setAttribute(
          "aria-label",
          single
            ? `ライブカメラ ${single.name}`
            : `ライブカメラ ${group.cameras.length}台（${names}）`,
        );
        button.title = names;
        // 向きの分かるカメラはビデオカメラの絵のレンズを向きの方へ回し、
        // 向きの無いカメラとまとめた印は正面のカメラの絵にする
        drawCameraGlyph(
          button,
          GLYPH_SIZE,
          single?.heading ?? null,
          map.getBearing(),
        );
        button.classList.add(...MARKER_CLASSES);
        if (!single) button.append(countBadge(group.cameras.length));
        button.addEventListener("click", event => {
          event.stopPropagation();
          // まとめた印は、離れて見えるところまで拡大するだけ（投稿のように並べて開かない）
          if (!single) {
            spreadCameras(map, resortId, group.cameras);
            return;
          }
          // 詳細の同じ場所に出す投稿は閉じる
          openCommunityMapPosts(resortId, null);
          openLiveCamera(resortId, single.id);
        });
        markers.set(group.key, {
          group,
          element: button,
          marker: new Marker({ element: button, anchor: "center" })
            .setLngLat(group.coordinates)
            .addTo(map),
        });
      }
      paint();
    };
    const rotateGlyphs = () => {
      for (const { element, group } of markers.values())
        if (group.cameras.length === 1)
          drawCameraGlyph(
            element,
            GLYPH_SIZE,
            group.cameras[0].heading,
            map.getBearing(),
          );
    };
    // 地図の何もない所を押したら閉じる（投稿1件と同じ）
    const close = () => openLiveCameras(resortId, null);
    // 印の大きさは拡大・縮小の途中も追わせる（変数 1 つを書き換えるだけ）
    const container = map.getContainer();
    const resize = () =>
      container.style.setProperty(
        "--live-camera-marker-size",
        `${getMarkerSize(map.getZoom()).toFixed(1)}px`,
      );
    refreshRef.current = render;
    resize();
    render();
    map.on("moveend", render);
    map.on("resize", render);
    map.on("zoom", resize);
    map.on("rotate", rotateGlyphs);
    map.on("click", close);
    return () => {
      refreshRef.current = () => {};
      map.off("moveend", render);
      map.off("resize", render);
      map.off("zoom", resize);
      map.off("rotate", rotateGlyphs);
      map.off("click", close);
      container.style.removeProperty("--live-camera-marker-size");
      for (const { marker } of markers.values()) marker.remove();
      markers.clear();
    };
  }, [map, cameras, resortId]);

  // 開いたカメラが変わったら、色と、まとめ方（1台だけ開いたカメラは単独で出す）を直す
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開いたカメラが変わったら描き直す
  useEffect(() => {
    refreshRef.current();
  }, [openKey]);

  // 開き方に合わせて地図を動かす。スマホは下シートが中段へ動き終わってから測り直す
  const openSeq = open?.seq;
  const openFocus = open?.focus ?? "none";
  const camerasRef = useRef(cameras);
  camerasRef.current = cameras;
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開くたびに（seq）寄せる
  useEffect(() => {
    if (!openIdsRef.current) return;
    const ids = openIdsRef.current;
    const points = camerasRef.current
      .filter(
        camera =>
          ids.includes(camera.id) && camera.lat !== null && camera.lng !== null,
      )
      .map(pointOf);
    if (points.length === 0) return;
    const startedAt = performance.now();
    // 右パネル・シートの中身が差し替わってから測る
    const frame = requestAnimationFrame(() =>
      focusCameras(map, points, openFocus),
    );
    const unsubscribe = subscribeMapSheetInset((_inset, settled) => {
      if (!settled) return;
      if (performance.now() - startedAt > SHEET_SETTLE_WAIT_MS) return;
      focusCameras(map, points, openFocus);
    });
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, [map, openSeq]);

  return null;
}
