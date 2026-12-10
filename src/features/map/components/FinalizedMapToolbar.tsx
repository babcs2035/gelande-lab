"use client";

import type React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { COURSE_DIFFICULTY_META } from "@/lib/finalizedResortGeojsonShared";
import { cn } from "@/lib/utils";
import { SegmentedControl } from "@/shared/components/SegmentedControl";
import { GSI_TILE_LAYERS } from "../constants";
import type {
  CourseColorMode,
  FinalizedFeatureStatus,
  MapTileVariant,
} from "../types";
import {
  DEFAULT_MAP_DISPLAY_SETTINGS,
  type MapDisplaySettings,
} from "../utils/mapDisplaySettings";
import {
  MapCourseStatusControl,
  MapCourseStatusOptions,
} from "./MapCourseStatusControl";
import {
  LIFT_STATUS_LEGEND,
  LiftFlowSample,
  MapLineLegendDialog,
} from "./MapLineLegendDialog";
import { MapSettingsDialog } from "./MapSettingsDialog";
import { SlopeColorScale } from "./SlopeColorScale";

const LegendItem = ({
  children,
  sample,
}: {
  children: React.ReactNode;
  sample: React.ReactNode;
}) => (
  <div className="flex min-w-0 flex-col items-center gap-1">
    {sample}
    <span className="whitespace-nowrap">{children}</span>
  </div>
);

const DIFFICULTY_KEYS = [
  "beginner",
  "beginnerIntermediate",
  "intermediate",
  "intermediateAdvanced",
  "advanced",
] as const;

/**
 * 狭い帯（スマホ）の難易度の凡例。5色すべてに名前を付けると 320px 幅で重なるので、
 * 両端と真ん中だけに名前を出す。間の色（初中級・中上級）は並びで分かる
 */
const COMPACT_DIFFICULTY_LABEL: Record<
  (typeof DIFFICULTY_KEYS)[number],
  string
> = {
  beginner: "初級",
  beginnerIntermediate: "",
  intermediate: "中級",
  intermediateAdvanced: "",
  advanced: "上級",
};

const MODE_OPTIONS = [
  { value: "difficulty", label: "難易度" },
  { value: "slope", label: "斜度" },
] as const satisfies readonly { value: CourseColorMode; label: string }[];

/** 1 行版（タブ行の右）のボタン。タブの文字と同じくらいの高さ・大きさにする */
const ROW_ITEM_CLASS = "h-7 px-2.5 text-sm font-semibold";

const SEGMENT_ITEM_CLASS =
  "h-6 flex-1 px-1.5 text-sm md:h-8 md:px-0 md:text-sm @[25rem]:px-2 @[25rem]:text-sm md:@[25rem]:px-2 md:@[25rem]:text-sm";

/**
 * コースマップ用のツールバー。
 *
 * 上段に凡例・フィルター、下段に表示切り替えを置く。地図の右下に浮かせる形（floating）と、
 * 地図の上の白い帯に並べる形（bar）で中身を変えないことで、
 * どこから見ても同じ操作・同じ凡例になるようにする。
 * 上段の操作は狭い画面でも必ず一列に並べる。
 */
export const FinalizedMapToolbar = ({
  mode,
  onModeChange,
  hasCourses,
  hasLifts,
  mapDisplaySettings = DEFAULT_MAP_DISPLAY_SETTINGS,
  onMapDisplaySettingsChange,
  onShowOpenOnlyChange,
  mapTileVariant,
  onMapTileVariantChange,
  presentation = "floating",
  showOpenOnly = false,
  communityFilters,
  openOnlyControl,
  className,
}: {
  mode: CourseColorMode;
  onModeChange: (mode: CourseColorMode) => void;
  hasCourses: boolean;
  hasLifts: boolean;
  mapDisplaySettings?: MapDisplaySettings;
  onMapDisplaySettingsChange?: (settings: MapDisplaySettings) => void;
  onShowOpenOnlyChange: (showOpenOnly: boolean) => void;
  mapTileVariant: MapTileVariant;
  onMapTileVariantChange: (variant: MapTileVariant) => void;
  /**
   * "floating" は地図に浮かせるカード、"bar" は白い帯に並べる中身だけ、
   * "row" はタブ行の右側など高さ 1 行分に横一列で収める形
   */
  /**
   * compact は、スマホで下シートを重ねる地図用の帯。地図が狭いので、
   * 色の凡例・色分けの切り替え・設定を1段に、リフトの線の見方と説明（ⓘ）を
   * 細い1行にまとめ、背景の切り替えは設定に任せる
   */
  presentation?: "floating" | "bar" | "row" | "compact";
  showOpenOnly?: boolean;
  communityFilters?: (settings: React.ReactNode) => React.ReactNode;
  /**
   * 「営業中のみ」を帯の中に出す（比較のように複数の地図へ 1 つの設定を効かせるとき）。
   * enabled は営業状況のデータがあるか
   */
  openOnlyControl?: { courseStatusKnown: boolean };
  className?: string;
}) => {
  if (!hasCourses && !hasLifts && !communityFilters) return null;

  const changeSettings = (settings: MapDisplaySettings) => {
    onMapDisplaySettingsChange?.(settings);
    if (settings.showCourses !== mapDisplaySettings.showCourses) {
      onShowOpenOnlyChange(false);
    }
  };
  const changeBackground = (variant: MapTileVariant, monochrome: boolean) => {
    onMapTileVariantChange(variant);
    changeSettings({ ...mapDisplaySettings, monochrome });
  };
  const changeStatus = (status: FinalizedFeatureStatus, checked: boolean) => {
    const courseStatuses = {
      ...mapDisplaySettings.courseStatuses,
      [status]: checked,
    };
    changeSettings({ ...mapDisplaySettings, courseStatuses });
    // 個別選択はプリセットと区別し、営業中のみを自動でオンにしない。
    onShowOpenOnlyChange(false);
  };
  const courseControls = {
    onChange: changeSettings,
    onStatusChange: changeStatus,
    courseColorMode: mode,
    onCourseColorModeChange: onModeChange,
  };
  // 浮かせるときは地図の右下に寄せる。帯に並べるときは左のボタンの続きにする
  const rowAlignClass =
    presentation === "bar" ? "justify-start" : "justify-end";

  const openOnlyButton = openOnlyControl &&
    hasCourses &&
    onMapDisplaySettingsChange && (
      <MapCourseStatusControl
        inline
        bare
        courseStatusKnown={openOnlyControl.courseStatusKnown}
        checked={showOpenOnly}
        settings={mapDisplaySettings}
        onCheckedChange={onShowOpenOnlyChange}
        onSettingsChange={onMapDisplaySettingsChange}
      />
    );
  const settingsControl = (
    <MapSettingsDialog
      scope="resort"
      settings={mapDisplaySettings}
      variant={mapTileVariant}
      onBackgroundChange={changeBackground}
      courseControls={courseControls}
    />
  );
  const wrapContent = (content: React.ReactNode) =>
    presentation === "bar" ? (
      content
    ) : (
      <Card className="w-[min(27rem,100%)] gap-0 overflow-hidden p-0">
        <CardContent className="p-0">{content}</CardContent>
      </Card>
    );
  if (communityFilters)
    return wrapContent(
      <div
        className={cn(
          "@container flex w-full flex-col gap-1",
          presentation === "floating" && "p-1.5",
          className,
        )}
      >
        {communityFilters(settingsControl)}
      </div>,
    );

  const difficultyLegend = (
    <div className="grid w-full grid-cols-5 gap-0.5 text-sm leading-none text-gray-600">
      {DIFFICULTY_KEYS.map(key => (
        <LegendItem
          key={key}
          sample={
            <span
              className="h-2 w-full rounded-sm"
              style={{
                background: COURSE_DIFFICULTY_META[key].color,
              }}
            />
          }
        >
          <span title={COURSE_DIFFICULTY_META[key].label}>
            {presentation === "compact"
              ? // 狭い帯では「級」を省いて5つを1行に収める
                COMPACT_DIFFICULTY_LABEL[key]
              : key === "beginnerIntermediate"
                ? "初中級"
                : key === "intermediateAdvanced"
                  ? "中上級"
                  : COURSE_DIFFICULTY_META[key].label}
          </span>
        </LegendItem>
      ))}
    </div>
  );
  const courseLegend =
    showOpenOnly && onMapDisplaySettingsChange ? (
      <MapCourseStatusOptions
        settings={mapDisplaySettings}
        onChange={onMapDisplaySettingsChange}
      />
    ) : mode === "slope" ? (
      <SlopeColorScale compact={presentation === "compact"} />
    ) : (
      difficultyLegend
    );
  if (presentation === "compact")
    return (
      <Card className="w-full gap-0 overflow-hidden p-0">
        <CardContent className="p-0">
          <div
            className={cn(
              "flex w-full items-center gap-1.5 px-2 py-1",
              className,
            )}
            data-map-legends="true"
          >
            {/* 中身（斜度の目盛り・難易度の色・営業状況のチェック）で高さが違うので、
                枠の高さを固定する。「営業中のみ」や色分けを切り替えても帯が上下しない */}
            <div className="flex h-8 min-w-0 flex-1 items-center">
              {hasCourses && courseLegend}
            </div>
            {hasCourses && (
              <SegmentedControl
                options={MODE_OPTIONS}
                value={mode}
                onChange={onModeChange}
                itemClassName={ROW_ITEM_CLASS}
                ariaLabel={option =>
                  `コースの色分けを${option.label}に切り替え`
                }
              />
            )}
            <MapSettingsDialog
              scope="resort"
              settings={mapDisplaySettings}
              variant={mapTileVariant}
              onBackgroundChange={changeBackground}
              courseControls={courseControls}
              triggerClassName="h-7"
            />
            {/* 説明（ⓘ）は、リフトの線の見方の行があればそちらの右端に置く */}
            {!hasLifts && <MapLineLegendDialog />}
          </div>
          {hasLifts && (
            // リフトの線の見方は気づかれにくいので、説明（ⓘ）の中だけにせず、
            // 細い1行で常に出しておく。
            // 320px 幅でも右端の説明（ⓘ）まで収まるよう、狭い画面では間隔と線の見本を詰める
            <div className="flex items-center gap-x-1.5 border-t border-gray-100 py-0.5 pr-1 pl-2 text-xs leading-none font-medium text-gray-700 min-[360px]:gap-x-2.5">
              <span className="shrink-0 text-gray-500">リフト</span>
              {LIFT_STATUS_LEGEND.map(item => (
                <span key={item.label} className="flex items-center gap-1">
                  <span className="flex w-4 min-[360px]:w-5">
                    <LiftFlowSample
                      {...item}
                      flowing={
                        item.flowing || mapDisplaySettings.flowStoppedLifts
                      }
                    />
                  </span>
                  <span className="whitespace-nowrap">{item.label}</span>
                </span>
              ))}
              <MapLineLegendDialog triggerClassName="ml-auto size-6" />
            </div>
          )}
        </CardContent>
      </Card>
    );

  // 1 行に収める形。凡例は幅を固定して細くし、リフトの凡例は説明ダイアログに任せる。
  // @container を付けると inline-size の封じ込めで幅 0 になるので付けない
  // 1 行に収める形。ボタンはタブの文字に合わせて低く小さくし、
  // リフトの凡例は説明ダイアログに任せる。
  // @container を付けると inline-size の封じ込めで幅 0 になるので付けない
  if (presentation === "row")
    return (
      <div
        className={cn("flex shrink-0 items-center gap-2", className)}
        data-map-legends="true"
      >
        {/* 「営業中のみ」はほかの画面と同じく左端に置く */}
        {openOnlyButton}
        {hasCourses && (
          <div className="flex w-52 min-w-0 shrink items-center">
            {courseLegend}
          </div>
        )}
        <MapLineLegendDialog />
        {hasCourses && (
          <SegmentedControl
            options={MODE_OPTIONS}
            value={mode}
            onChange={onModeChange}
            itemClassName={ROW_ITEM_CLASS}
            ariaLabel={option => `コースの色分けを${option.label}に切り替え`}
          />
        )}
        <SegmentedControl
          options={Object.entries(GSI_TILE_LAYERS).map(([value, layer]) => ({
            value: value as MapTileVariant,
            label: layer.label,
          }))}
          value={mapTileVariant}
          onChange={onMapTileVariantChange}
          itemClassName={ROW_ITEM_CLASS}
          ariaLabel={option => `${option.label}に切り替え`}
        />
        <MapSettingsDialog
          scope="resort"
          settings={mapDisplaySettings}
          variant={mapTileVariant}
          onBackgroundChange={changeBackground}
          courseControls={courseControls}
          triggerClassName="h-7 px-2 text-sm md:h-7 md:text-sm [&_svg]:size-4"
        />
      </div>
    );

  const content = (
    <div
      className={cn(
        "@container flex w-full flex-col gap-1",
        presentation === "floating" && "p-1.5",
        className,
      )}
    >
      <div className="flex min-w-0 items-stretch gap-2" data-map-legends="true">
        {hasCourses && (
          <div className="flex min-w-0 flex-1 items-center">{courseLegend}</div>
        )}
        {hasLifts && (
          <div
            className={cn(
              "flex shrink-0 items-center gap-1",
              hasCourses && "border-l border-gray-200 pl-2",
            )}
          >
            <div className="grid grid-cols-2 items-center gap-x-3 gap-y-1.5 text-sm leading-none font-medium text-gray-700">
              {LIFT_STATUS_LEGEND.map(item => (
                <div key={item.label} className="flex items-center gap-1">
                  <span className="flex w-7 @[25rem]:w-8">
                    <LiftFlowSample
                      {...item}
                      flowing={
                        item.flowing || mapDisplaySettings.flowStoppedLifts
                      }
                    />
                  </span>
                  <span className="whitespace-nowrap">{item.label}</span>
                </div>
              ))}
            </div>
            <MapLineLegendDialog />
          </div>
        )}
        {!hasLifts && <MapLineLegendDialog />}
      </div>
      <div className={cn("flex flex-nowrap items-center gap-1", rowAlignClass)}>
        {openOnlyButton}
        {hasCourses && (
          <SegmentedControl
            className="min-w-0 flex-1"
            options={MODE_OPTIONS}
            value={mode}
            onChange={onModeChange}
            itemClassName={SEGMENT_ITEM_CLASS}
            ariaLabel={option => `コースの色分けを${option.label}に切り替え`}
          />
        )}
        <SegmentedControl
          className="min-w-0 flex-1"
          options={Object.entries(GSI_TILE_LAYERS).map(([value, layer]) => ({
            value: value as MapTileVariant,
            label: layer.label,
          }))}
          value={mapTileVariant}
          onChange={onMapTileVariantChange}
          itemClassName={SEGMENT_ITEM_CLASS}
          ariaLabel={option => `${option.label}に切り替え`}
        />
        {settingsControl}
      </div>
    </div>
  );

  return wrapContent(content);
};
