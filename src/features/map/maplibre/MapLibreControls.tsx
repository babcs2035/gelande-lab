"use client";

import { Home, Layers } from "lucide-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { GSI_TILE_LAYERS, INITIAL_CENTER } from "../constants";
import type { MapTileVariant } from "../types";
import { MapCompassDial } from "./MapCompassDial";
import { getMapTopControlsOverlapHeight, getPanelOffset } from "./viewport";

// 現在地ボタン（MapLocationControl）と同じ大きさ・形。枠は Card と同じ ring で揃える
const MOBILE_SIDE_BUTTON_CLASS =
  "pointer-events-auto flex h-11 w-11 items-center justify-center rounded-xl bg-white text-gray-700 ring-1 ring-border";

const CONTROL_BUTTON_CLASS =
  "flex h-10 w-10 items-center justify-center rounded-none bg-white p-0 text-2xl font-medium text-gray-700 hover:bg-gray-50 hover:text-gray-900 min-w-0";
/** コース比較のような小さな地図では、地図を隠さないよう一回り小さくする */
const COMPACT_ZOOM_BUTTON_CLASS = "h-7 w-7 text-lg";
// +/- ボタン (h-10 w-10 = 40px) と同じ幅で揃える
const COMPASS_SIZE = 40;
const COMPACT_DIAL_SIZE = 28;

/**
 * ズーム・回転・ホーム・地図種別のボタン。
 *
 * 回転はスキー場詳細の地図だけに出す。スマホは 2 本指で簡単に回せるため
 * 方位ダイヤルは出さず、ドラッグ回転が気づかれにくい PC だけ +/- の隣に置く。
 *
 * スキー場未選択（ホーム）の地図では、ホームボタンを左上に、
 * 地図種別と設定ボタン（settingsControl）を右下に置く。選択中（詳細）や
 * コンパクトな地図では従来通り左下にまとめる。
 */
export const MapLibreControls = ({
  map,
  initialZoom,
  mapTileVariant,
  onMapTileVariantChange,
  showTileVariantControl,
  showHomeButton,
  canRotate,
  compact = false,
  onUserMapInteraction,
  onUserMapZoomInteraction,
  scaleAttribution,
  settingsControl,
}: {
  map: MapLibreMap | null;
  initialZoom: number;
  mapTileVariant: MapTileVariant;
  onMapTileVariantChange: (variant: MapTileVariant) => void;
  /** コースマップのツールバー側に地図/写真がある場合は false */
  showTileVariantControl: boolean;
  showHomeButton: boolean;
  canRotate: boolean;
  compact?: boolean;
  onUserMapInteraction?: () => void;
  onUserMapZoomInteraction?: () => void;
  /** 縮尺・出典。+/- ボタンの下部に出す（デスクトップのみ） */
  scaleAttribution?: ReactNode;
  /** 地図種別の隣に置く設定ボタン（未選択のホーム地図用） */
  settingsControl?: ReactNode;
}) => {
  const [bearing, setBearing] = useState(0);

  useEffect(() => {
    if (!map) return;

    const syncBearing = () => setBearing(map.getBearing());
    syncBearing();
    map.on("rotate", syncBearing);
    return () => {
      map.off("rotate", syncBearing);
    };
  }, [map]);

  const resetView = () => {
    onUserMapInteraction?.();
    map?.easeTo({
      center: [INITIAL_CENTER[1], INITIAL_CENTER[0]],
      zoom: initialZoom,
      offset: map
        ? getPanelOffset(0, 0, getMapTopControlsOverlapHeight(map))
        : undefined,
      duration: 0,
    });
  };

  const compassDial = (
    <Card className="gap-0 overflow-hidden rounded-full p-0">
      <CardContent className="p-0">
        <MapCompassDial
          map={map}
          bearing={bearing}
          size={compact ? COMPACT_DIAL_SIZE : COMPASS_SIZE}
        />
      </CardContent>
    </Card>
  );

  // 未選択のホーム地図。ホームボタンは左上、地図種別・設定は右下へ置く
  const isHomeMode = showHomeButton && !compact;
  const isPhoto = mapTileVariant === "photo";

  return (
    <>
      {isHomeMode && (
        // 左上のホームボタン。PC は +/- と同じ Card 枠、スマホは現在地ボタンと同じ形。
        // スマホは地図コンテナが検索バーの裏から始まるため、現在地ボタンと同じ
        // --mobile-map-top-offset で検索バーの下へ逃がす
        <div className="pointer-events-none absolute left-2 top-[calc(var(--mobile-map-top-offset,0px)+0.75rem)] z-[750] md:top-2">
          <Card className="pointer-events-auto hidden gap-0 overflow-hidden p-0 md:block">
            <CardContent className="p-0">
              <Button
                onClick={resetView}
                aria-label="地図をリセット"
                className={cn(CONTROL_BUTTON_CLASS, "text-base")}
              >
                <Home size={18} />
              </Button>
            </CardContent>
          </Card>
          <button
            type="button"
            aria-label="地図をリセット"
            className={cn(MOBILE_SIDE_BUTTON_CLASS, "md:hidden")}
            onClick={resetView}
          >
            <Home size={20} />
          </button>
        </div>
      )}
      {/* 左下のズーム・縮尺・出典のクラスタ。未選択（ホーム）の地図では
        ホームボタンと地図種別を左上・右下へ移すため、ここでは +/- と
        縮尺・出典だけを出す。ボトムシートの高さで動かすと押したい瞬間に
        位置が変わるので、オフセットは固定にする。 */}
      <div
        className={cn(
          "pointer-events-none absolute z-[750] flex flex-col gap-2 items-start",
          compact
            ? "bottom-2 left-2"
            : "left-4 bottom-[calc(env(safe-area-inset-bottom,0px)+0.5rem)] md:bottom-2",
        )}
      >
        <div
          className={cn(
            // コンパスを +/- の最上部に縦並びで置く（回転可能時のみコンパス表示）
            // 左揃えで、幅が可変な縮尺・出典も +/- の左端に揃える
            "pointer-events-auto flex flex-col items-start",
            compact ? "gap-1.5" : "gap-2",
          )}
        >
          {canRotate && <div className="hidden md:block">{compassDial}</div>}
          {/* 拡大縮小はデスクトップのみ。スマホはピンチ操作で行う */}
          <Card className="hidden md:flex gap-0 overflow-hidden p-0">
            <CardContent className="p-0">
              <Button
                onClick={() => {
                  map?.zoomIn();
                  window.setTimeout(() => onUserMapZoomInteraction?.(), 0);
                }}
                aria-label="地図を拡大"
                className={cn(
                  CONTROL_BUTTON_CLASS,
                  compact && COMPACT_ZOOM_BUTTON_CLASS,
                )}
              >
                +
              </Button>
              <Button
                onClick={() => {
                  map?.zoomOut();
                  window.setTimeout(() => onUserMapZoomInteraction?.(), 0);
                }}
                aria-label="地図を縮小"
                className={cn(
                  CONTROL_BUTTON_CLASS,
                  compact && COMPACT_ZOOM_BUTTON_CLASS,
                  "border-t border-gray-100",
                )}
              >
                -
              </Button>
            </CardContent>
          </Card>
          {/* 縮尺・出典は +/- の下部に縦に重ねる（スマホは +/- が出ないため出さない） */}
          {scaleAttribution && (
            <div className="hidden flex-col items-start gap-0.5 md:flex">
              {scaleAttribution}
            </div>
          )}
        </div>
        {/* ホーム（未選択）の地図では左上・右下へ移すため、ここでは出さない */}
        {!isHomeMode && (
          <div className="flex flex-row items-end gap-2 md:flex md:flex-col md:items-start">
            {showHomeButton && (
              <Card className="pointer-events-auto gap-0 overflow-hidden p-0">
                <CardContent className="p-0">
                  <Button
                    onClick={resetView}
                    aria-label="地図をリセット"
                    className={cn(CONTROL_BUTTON_CLASS, "text-base")}
                  >
                    <Home size={18} />
                  </Button>
                </CardContent>
              </Card>
            )}
            {showTileVariantControl && (
              <Card className="pointer-events-auto gap-0 overflow-hidden p-1">
                <CardContent className="flex gap-1 p-0">
                  {Object.entries(GSI_TILE_LAYERS).map(([variant, layer]) => {
                    const tileVariant = variant as MapTileVariant;
                    const isActive = mapTileVariant === tileVariant;

                    return (
                      <Button
                        key={variant}
                        onClick={() => onMapTileVariantChange(tileVariant)}
                        aria-label={`${layer.label}に切り替え`}
                        aria-pressed={isActive}
                        variant={isActive ? "default" : "ghost"}
                        className={cn(
                          "h-8 min-w-16 rounded-md px-3 text-xs font-semibold",
                          !isActive &&
                            "text-gray-700 hover:bg-gray-100 hover:text-gray-900",
                        )}
                      >
                        {layer.label}
                      </Button>
                    );
                  })}
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>
      {isHomeMode && showTileVariantControl && (
        // 右下の地図種別と設定ボタン。スマホは下端の「リスト/地図」切替
        // （56px）の上を 8px 空けて 4rem に、PC は左下クラスタと揃えて 8px
        <div className="pointer-events-none absolute right-2 bottom-[calc(env(safe-area-inset-bottom,0px)+4rem)] z-[750] flex items-end gap-1 md:bottom-2">
          {/* PC: 標準|航空写真 の切替 */}
          <Card className="pointer-events-auto hidden gap-0 overflow-hidden p-1 md:block">
            <CardContent className="flex gap-1 p-0">
              {Object.entries(GSI_TILE_LAYERS).map(([variant, layer]) => {
                const tileVariant = variant as MapTileVariant;
                const isActive = mapTileVariant === tileVariant;

                return (
                  <Button
                    key={variant}
                    onClick={() => onMapTileVariantChange(tileVariant)}
                    aria-label={`${layer.label}に切り替え`}
                    aria-pressed={isActive}
                    variant={isActive ? "default" : "ghost"}
                    className={cn(
                      "h-8 min-w-16 rounded-md px-3 text-xs font-semibold",
                      !isActive &&
                        "text-gray-700 hover:bg-gray-100 hover:text-gray-900",
                    )}
                  >
                    {layer.label}
                  </Button>
                );
              })}
            </CardContent>
          </Card>
          {/* スマホ: 1 つのボタンで標準⇄航空写真 */}
          <button
            type="button"
            aria-label={`${isPhoto ? "標準" : "航空写真"}に切り替え`}
            aria-pressed={isPhoto}
            className={cn(
              MOBILE_SIDE_BUTTON_CLASS,
              "md:hidden",
              isPhoto && "border-blue-600 bg-blue-600 text-white",
            )}
            onClick={() => onMapTileVariantChange(isPhoto ? "pale" : "photo")}
          >
            <Layers size={20} />
          </button>
          {settingsControl && (
            <div className="pointer-events-auto">{settingsControl}</div>
          )}
        </div>
      )}
    </>
  );
};
