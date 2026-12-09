"use client";

import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import {
  openCommunityMapPosts,
  useOpenCommunityMapPosts,
} from "@/features/community/mapPostStore";
import { PanelCloseButton } from "@/shared/components/PanelCloseButton";
import { drawCameraGlyph } from "./cameraHeading";
import { markLiveCameraFailed } from "./failedCameras";
import { LiveCameraLinkChip } from "./LiveCameraLinkChip";
import { LiveCameraPlayer } from "./LiveCameraPlayer";
import { useResortLiveCameras } from "./useResortLiveCameras";

/** これより引いた地図では出さない（スキー場の点・名前と重なる） */
const MIN_ZOOM = 10;
// 投稿の印（5）より下、コースの名前より上
const MARKER_Z_INDEX = "4";
const GLYPH_SIZE = 18;

const MARKER_CLASSES =
  "flex size-8 cursor-pointer items-center justify-center rounded-full border-2 shadow-md".split(
    " ",
  );
const OPENED_CLASSES = "border-white bg-sky-600 text-white".split(" ");
const CLOSED_CLASSES = "border-sky-600 bg-white text-sky-700".split(" ");

/**
 * 開閉の色だけを付け替える。className を丸ごと書き換えると、MapLibre が付けた
 * maplibregl-marker（position: absolute）まで消え、印が地図からずれる
 */
const setMarkerOpen = (element: HTMLElement, opened: boolean) => {
  element.classList.remove(...(opened ? CLOSED_CLASSES : OPENED_CLASSES));
  element.classList.add(...(opened ? OPENED_CLASSES : CLOSED_CLASSES));
};

/**
 * 位置の付いたライブカメラを、詳細の地図に印で出す。
 * 印を押すと地図の左上にそのカメラを開く。埋め込めないカメラと、映らなかったカメラは
 * 見出しの行（地点名・配信元・×）だけにして、地図を隠さない。
 */
export function LiveCameraMapOverlay({
  map,
  resortId,
}: {
  map: MapLibreMap;
  resortId: string;
}) {
  const cameras = useResortLiveCameras(resortId);
  const [openId, setOpenId] = useState<string | null>(null);
  const [small, setSmall] = useState(false);
  const elementsRef = useRef(new Map<string, HTMLElement>());
  // 印を作り直したときも、開いているカメラの色を保つ
  const openIdRef = useRef(openId);
  openIdRef.current = openId;
  const { open: communityOpen } = useOpenCommunityMapPosts(resortId);

  useEffect(() => {
    const placed = cameras.filter(
      camera => camera.lat !== null && camera.lng !== null,
    );
    if (placed.length === 0) return;
    const elements = elementsRef.current;
    const markers = placed.map(camera => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.liveCameraMarker = camera.id;
      button.setAttribute("aria-label", `ライブカメラ ${camera.name}`);
      button.title = camera.name;
      button.style.zIndex = MARKER_Z_INDEX;
      // 向きの分かるカメラはビデオカメラの絵のレンズを向きの方へ回し、
      // 向きの無いカメラは正面のカメラの絵にする
      drawCameraGlyph(button, GLYPH_SIZE, camera.heading, map.getBearing());
      button.classList.add(...MARKER_CLASSES);
      setMarkerOpen(button, camera.id === openIdRef.current);
      button.addEventListener("click", event => {
        event.stopPropagation();
        // 同じ場所に出す投稿のプレビューは閉じる
        openCommunityMapPosts(resortId, null);
        setOpenId(camera.id);
      });
      elements.set(camera.id, button);
      return new Marker({ element: button, anchor: "center" })
        .setLngLat([camera.lng as number, camera.lat as number])
        .addTo(map);
    });
    const rotateGlyphs = () => {
      for (const camera of placed) {
        const element = elements.get(camera.id);
        if (element)
          drawCameraGlyph(
            element,
            GLYPH_SIZE,
            camera.heading,
            map.getBearing(),
          );
      }
    };
    const updateVisibility = () => {
      const visible = map.getZoom() >= MIN_ZOOM;
      for (const element of elements.values())
        element.style.display = visible ? "" : "none";
      setSmall(map.getCanvas().clientHeight < 320);
    };
    const close = () => setOpenId(null);
    updateVisibility();
    rotateGlyphs();
    map.on("zoom", updateVisibility);
    map.on("resize", updateVisibility);
    map.on("rotate", rotateGlyphs);
    map.on("click", close);
    return () => {
      map.off("zoom", updateVisibility);
      map.off("resize", updateVisibility);
      map.off("rotate", rotateGlyphs);
      map.off("click", close);
      for (const marker of markers) marker.remove();
      elements.clear();
    };
  }, [map, cameras, resortId]);

  // 別のスキー場へ移ったとき・投稿のプレビューが開いたときは閉じる
  const hasCommunityOpen = communityOpen !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: スキー場が変わったら閉じる
  useEffect(() => {
    setOpenId(null);
  }, [resortId, hasCommunityOpen]);

  useEffect(() => {
    for (const [id, element] of elementsRef.current)
      setMarkerOpen(element, id === openId);
  }, [openId]);

  const open = cameras.find(camera => camera.id === openId) ?? null;
  if (!open) return null;
  return (
    <div
      className={
        small
          ? "absolute top-2 left-12 z-[770] max-w-[calc(100%-3.5rem)]"
          : "absolute top-14 left-2 z-[770] max-w-[calc(100%-1rem)]"
      }
    >
      <div
        data-live-camera-preview="true"
        className="flex w-[min(320px,calc(100vw-1.5rem))] max-w-full flex-col overflow-hidden rounded-lg border bg-white shadow-xl"
      >
        {/* スマホは地図が狭いので、配信元へのリンクも見出しの行に置いて高さを抑える */}
        <div className="flex items-center gap-1 py-0.5 pr-1 pl-3">
          <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">
            {open.name}
          </h3>
          <LiveCameraLinkChip href={open.linkUrl}>配信元</LiveCameraLinkChip>
          <PanelCloseButton onClose={() => setOpenId(null)} />
        </div>
        {open.embed && !small && (
          <LiveCameraPlayer
            key={open.id}
            camera={open}
            onFailed={() => markLiveCameraFailed(open.id)}
          />
        )}
      </div>
    </div>
  );
}
