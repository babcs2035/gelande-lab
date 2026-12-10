"use client";

import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { ResortFinalizedMap } from "@/features/map/components/ResortFinalizedMap";
import {
  BASE_BACKGROUND_LAYER_ID,
  BASE_RASTER_LAYER_ID,
} from "@/features/map/maplibre/baseStyle";
import type { MapTileVariant } from "@/features/map/types";
import { useGoogleTileUrl } from "@/features/slope/components/EditorMap/useGoogleTileSession";
import type { FinalizedResortMapData } from "@/lib/finalizedResortGeojsonShared";
import { cn } from "@/lib/utils";
import { LoadingSpinner } from "@/shared/components/LoadingSpinner";
import { getResortMapDataForCompare } from "@/shared/queries/resorts";
import type { MapSkiResort } from "@/types/skiResorts";
import { bearingBetween, drawCameraGlyph } from "./cameraHeading";

const DynamicMap = dynamic(
  () =>
    import("@/features/map/MapLibreResortMap").then(m => m.MapLibreResortMap),
  { ssr: false },
);
const nothing = () => undefined;

export type AdminMapCamera = {
  key: string;
  /** 一覧と同じ番号（1始まり） */
  number: number;
  name: string;
  lat: number | null;
  lng: number | null;
  heading: number | null;
};

type GoogleTile = "googleSatellite" | "googleHybrid";
/** 地図の背景。Google はコースの管理画面と同じ2種類（Map Tiles API） */
export type AdminMapTile = MapTileVariant | GoogleTile;

export const isGoogleTile = (tile: AdminMapTile): tile is GoogleTile =>
  tile === "googleSatellite" || tile === "googleHybrid";

/** Google の背景のタイル URL。選ばれるまでセッションを作らない */
export const useAdminGoogleTileUrl = (
  apiKey: string | null,
  tile: AdminMapTile,
) => useGoogleTileUrl(apiKey, isGoogleTile(tile) ? tile : "gsiPale");

const googleSourceId = (tile: GoogleTile) => `live-camera-admin-${tile}`;
const googleLayerId = (tile: GoogleTile) => `live-camera-admin-${tile}-layer`;
const GOOGLE_TILES: GoogleTile[] = ["googleSatellite", "googleHybrid"];
const BASE_LAYER_IDS = new Set<string>([
  BASE_BACKGROUND_LAYER_ID,
  ...Object.values(BASE_RASTER_LAYER_ID),
]);

const roundCoordinate = (value: number) => Math.round(value * 1e6) / 1e6;

/** 向きのつまみを置く、印の中心からの距離（px） */
const HANDLE_DISTANCE = 44;
const MARKER_RADIUS = 16;
const GLYPH_SIZE = 17;

/** 公開の地図と同じカメラの絵の印に、一覧の番号を添える */
const markerElement = (camera: AdminMapCamera, active: boolean) => {
  const element = document.createElement("div");
  element.className = cn(
    "relative flex size-8 cursor-grab items-center justify-center rounded-full border-2 border-white text-white shadow-md active:cursor-grabbing",
    active ? "bg-amber-500" : "bg-sky-600",
  );
  drawCameraGlyph(element, GLYPH_SIZE, camera.heading, 0);
  const badge = document.createElement("span");
  badge.className =
    "absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-slate-900 text-[10px] leading-none font-bold text-white ring-1 ring-white";
  badge.textContent = String(camera.number);
  element.append(badge);
  element.title = camera.name;
  element.dataset.liveCameraAdminMarker = camera.key;
  return element;
};

/**
 * ライブカメラの位置と向きを決める地図。公開の詳細と同じコース・リフトの地図に、
 * カメラの絵の印（レンズが向きの方を向く）を番号つきで出す。
 * 印はドラッグで動かせ、「置く」を選んだカメラは地図を押した場所に置く。
 * 開いているカメラには向きのつまみが出て、つまみをドラッグして向きを変える。
 */
export function LiveCameraAdminMap({
  resort,
  cameras,
  placingKey,
  activeKey,
  tile,
  googleTileUrl,
  onPlace,
  onTurn,
  onActivate,
}: {
  resort: MapSkiResort;
  cameras: AdminMapCamera[];
  /** 次に地図を押した場所へ置くカメラ */
  placingKey: string | null;
  /** 一覧で開いているカメラ（印の色を変え、向きのつまみを出す） */
  activeKey: string | null;
  tile: AdminMapTile;
  /** Google を選んだときのタイル URL（取得中・失敗は undefined / null） */
  googleTileUrl: string | null | undefined;
  onPlace: (key: string, lat: number, lng: number) => void;
  onTurn: (key: string, heading: number) => void;
  onActivate: (key: string) => void;
}) {
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [mapData, setMapData] = useState<{
    resortId: string;
    data: FinalizedResortMapData | null;
  } | null>(null);
  const resortId = resort.id;
  useEffect(() => {
    const controller = new AbortController();
    getResortMapDataForCompare([resortId], controller.signal).then(
      ([entry]) =>
        setMapData({ resortId, data: entry?.finalizedMapData ?? null }),
      () => {
        if (!controller.signal.aborted) setMapData({ resortId, data: null });
      },
    );
    return () => controller.abort();
  }, [resortId]);

  // Google は共通の地図の背景（地理院の写真）とコースの線の間に差し込む。
  // 読めないあいだは下の地理院の写真が見える
  const shownGoogle =
    isGoogleTile(tile) && typeof googleTileUrl === "string" ? tile : null;
  useEffect(() => {
    if (!map) return;
    if (
      shownGoogle &&
      googleTileUrl &&
      !map.getSource(googleSourceId(shownGoogle))
    ) {
      map.addSource(googleSourceId(shownGoogle), {
        type: "raster",
        tiles: [googleTileUrl],
        tileSize: 256,
        maxzoom: 21,
        attribution: "&copy; Google",
      });
      const firstOverlay = map
        .getStyle()
        .layers.find(layer => !BASE_LAYER_IDS.has(layer.id));
      map.addLayer(
        {
          id: googleLayerId(shownGoogle),
          type: "raster",
          source: googleSourceId(shownGoogle),
          paint: { "raster-fade-duration": 120 },
        },
        firstOverlay?.id,
      );
    }
    for (const google of GOOGLE_TILES) {
      if (!map.getLayer(googleLayerId(google))) continue;
      map.setLayoutProperty(
        googleLayerId(google),
        "visibility",
        google === shownGoogle ? "visible" : "none",
      );
    }
  }, [map, shownGoogle, googleTileUrl]);

  const handlers = useRef({ onPlace, onTurn, onActivate });
  handlers.current = { onPlace, onTurn, onActivate };

  // 置いてあるカメラの印。ドラッグで動かし、開いているカメラはつまみで回す
  useEffect(() => {
    if (!map) return;
    const cleanups: (() => void)[] = [];
    for (const camera of cameras) {
      if (camera.lat === null || camera.lng === null) continue;
      const active = camera.key === activeKey || camera.key === placingKey;
      const element = markerElement(camera, active);
      let heading = camera.heading;
      element.addEventListener("click", event => {
        event.stopPropagation();
        handlers.current.onActivate(camera.key);
      });
      const marker = new Marker({ element, draggable: true, anchor: "center" })
        .setLngLat([camera.lng, camera.lat])
        .addTo(map);
      marker.on("dragend", () => {
        const { lat, lng } = marker.getLngLat();
        handlers.current.onPlace(
          camera.key,
          roundCoordinate(lat),
          roundCoordinate(lng),
        );
      });

      // つまみと印をつなぐ線（印の縁から、つまみの手前まで）
      const line = active ? document.createElement("div") : null;
      const handleElement = active ? document.createElement("div") : null;
      const drawGlyph = () => {
        const bearing = map.getBearing();
        drawCameraGlyph(element, GLYPH_SIZE, heading, bearing);
        if (line) {
          line.style.transform = `rotate(${(heading ?? 90) - bearing}deg)`;
          line.style.opacity = heading === null ? "0.5" : "1";
        }
        if (handleElement)
          handleElement.style.opacity = heading === null ? "0.6" : "1";
      };
      drawGlyph();
      if (!line || !handleElement) {
        map.on("rotate", drawGlyph);
        cleanups.push(() => {
          map.off("rotate", drawGlyph);
          marker.remove();
        });
        continue;
      }
      Object.assign(line.style, {
        position: "absolute",
        left: "calc(50% - 1px)",
        bottom: `calc(50% + ${MARKER_RADIUS}px)`,
        width: "2px",
        height: `${HANDLE_DISTANCE - MARKER_RADIUS - 6}px`,
        transformOrigin: `50% calc(100% + ${MARKER_RADIUS}px)`,
        background: "rgb(245 158 11)",
        pointerEvents: "none",
      });
      element.prepend(line);
      handleElement.className =
        "size-5 cursor-grab rounded-full border-[3px] border-white bg-amber-500 shadow-md active:cursor-grabbing";
      handleElement.title = "ドラッグで向きを変える";
      handleElement.setAttribute("aria-label", `${camera.name}の向き`);
      handleElement.dataset.liveCameraHeadingHandle = camera.key;
      const handle = new Marker({
        element: handleElement,
        draggable: true,
        anchor: "center",
      })
        .setLngLat(marker.getLngLat())
        .addTo(map);
      // つまみは、印から向きの方へ一定の画面距離に置く（向きが無ければ右）
      const placeHandle = () => {
        const angle = (((heading ?? 90) - map.getBearing()) * Math.PI) / 180;
        const center = map.project(marker.getLngLat());
        handle.setLngLat(
          map.unproject([
            center.x + Math.sin(angle) * HANDLE_DISTANCE,
            center.y - Math.cos(angle) * HANDLE_DISTANCE,
          ]),
        );
      };
      const redraw = () => {
        drawGlyph();
        placeHandle();
      };
      handle.on("drag", () => {
        heading = bearingBetween(marker.getLngLat(), handle.getLngLat());
        drawGlyph();
      });
      handle.on("dragend", () => {
        placeHandle();
        if (heading !== null) handlers.current.onTurn(camera.key, heading);
      });
      marker.on("drag", placeHandle);
      redraw();
      map.on("move", redraw);
      cleanups.push(() => {
        map.off("move", redraw);
        handle.remove();
        marker.remove();
      });
    }
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [map, cameras, activeKey, placingKey]);

  // 「置く」を選んでいる間は、地図を押した場所がそのカメラの位置になる
  useEffect(() => {
    if (!map || !placingKey) return;
    const canvas = map.getCanvas();
    const previousCursor = canvas.style.cursor;
    canvas.style.cursor = "crosshair";
    const place = (event: { lngLat: { lat: number; lng: number } }) =>
      handlers.current.onPlace(
        placingKey,
        roundCoordinate(event.lngLat.lat),
        roundCoordinate(event.lngLat.lng),
      );
    map.on("click", place);
    return () => {
      canvas.style.cursor = previousCursor;
      map.off("click", place);
    };
  }, [map, placingKey]);

  const ready = mapData?.resortId === resortId;
  return (
    <div className="relative h-full w-full bg-slate-100">
      {ready ? (
        <ResortFinalizedMap
          key={resortId}
          DynamicMap={DynamicMap}
          resortId={resortId}
          finalizedMapData={mapData.data}
          mapResorts={[resort]}
          presentation="expanded"
          embedded
          showToolbar={false}
          showOpenOnlyControl={false}
          showLocationControl={false}
          showOpenOnly={false}
          // Google の下地とコースの色は航空写真に合わせる
          mapTileVariant={isGoogleTile(tile) ? "photo" : tile}
          selectedFinalizedFeature={null}
          selectedElevationProfilePoint={null}
          onSelectedFinalizedFeatureChange={nothing}
          onSelectedElevationProfilePointChange={nothing}
          onMapReady={setMap}
        />
      ) : (
        <div className="flex h-full items-center justify-center">
          <LoadingSpinner />
        </div>
      )}
    </div>
  );
}
