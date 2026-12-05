"use client";

import { Home } from "lucide-react";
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
 * 設定ボタン（settingsControl）を右下に置く。標準/航空写真の切替は設定
 * ダイアログに集約するため、ホーム地図には地図種別のボタンを出さない。
 * 選択中（詳細）やコンパクトな地図では従来通り左下にまとめる。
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
  followsSheet = false,
  getSheetInset,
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
  /** スマホの下シートを重ねる地図か。右下の設定ボタンをシートのすぐ上に置く */
  followsSheet?: boolean;
  /** 下シートが地図を隠している高さ。リセットで日本全体を見える範囲の中央に置く */
  getSheetInset?: () => number;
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
        ? getPanelOffset(
            0,
            getSheetInset?.() ?? 0,
            getMapTopControlsOverlapHeight(map),
          )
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

  // 未選択のホーム地図。ホームボタンは左上、設定ボタンは右下へ置く
  const isHomeMode = showHomeButton && !compact;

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
          "map-sheet-lift pointer-events-none absolute z-[750] flex flex-col gap-2 items-start",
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
      {isHomeMode && settingsControl && (
        // 右下の設定ボタン。標準/航空写真・白黒/カラーの切替は設定ダイアログに
        // 集約するため、ここではボタンだけを出す。スマホの下シートを重ねる地図では
        // シートの上端の 8px 上、PC は左下クラスタと揃えて 8px
        <div
          className={cn(
            "map-sheet-lift pointer-events-none absolute right-2 z-[750] md:bottom-2",
            followsSheet
              ? "bottom-[calc(env(safe-area-inset-bottom,0px)+0.5rem)]"
              : "bottom-[calc(env(safe-area-inset-bottom,0px)+4rem)]",
          )}
        >
          <div className="pointer-events-auto">{settingsControl}</div>
        </div>
      )}
    </>
  );
};
