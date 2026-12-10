"use client";

import { ChevronDown, Info, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import { SegmentedControl } from "@/shared/components/SegmentedControl";
import { PASS_PROGRAMS, YUKIMAJI_URL } from "@/shared/passPrograms";
import { RESORT_FEATURES } from "@/shared/resortFeatures";
import type { MapSkiResort } from "@/types/skiResorts";
import { useFilterPanelState } from "../hooks/useFilterPanelState";
import type { Filters, NumericFilterName, ScaleBasis } from "../types";
import { hasNumericFilterValue } from "../utils/filterLabels";
import {
  CompactMetricFilter,
  ElevationFilterRow,
  FilterToggle,
  PrefectureFilter,
} from "./FilterControls";

// 縦線で字下げしたぶん、4桁（標高 3000）が収まる最小幅まで詰める
const MOBILE_NUMBER_INPUT_WIDTH = "3rem";

// 規模の数字の数え方。スキー場を営業中だけにする「営業中」とは別なので、「営業中」の語は使わない
const SCALE_BASIS_OPTIONS = [
  { value: "total", label: "全コース" },
  { value: "open", label: "いま滑れる分" },
] as const satisfies readonly { value: ScaleBasis; label: string }[];

const SCALE_FILTER_NAMES = [
  "minCourseDistance",
  "minVertical",
  "minCourses",
  "minLifts",
  "minBaseElevation",
  "maxBaseElevation",
  "minTopElevation",
  "maxTopElevation",
] as const satisfies readonly NumericFilterName[];

const GROUP_HEADING_CLASS = "text-gray-900 font-bold text-sm";

/** 見出しと、その下に3列（幅320pxのスマホだけ2列）で並べるオン・オフのボタン */
// 6文字の名前が切れずに3列で並ぶのは枠が19rem以上のとき（幅375pxのスマホは3列になる）
const ToggleGroup = ({
  title,
  action,
  footer,
  children,
}: {
  title: string;
  /** 見出しの右に置くボタン */
  action?: ReactNode;
  /** ボタンの下に続ける欄（選んだボタンに付く日付など） */
  footer?: ReactNode;
  children: ReactNode;
}) => (
  <section className="@container">
    <div className="mb-1 flex h-5 items-center gap-1">
      <h3 className={cn(GROUP_HEADING_CLASS, "leading-5")}>{title}</h3>
      {action}
    </div>
    <div className="grid grid-cols-2 gap-1.5 @[19rem]:grid-cols-3 md:gap-2">
      {children}
    </div>
    {footer}
  </section>
);

/** 絞り込みに使う外部サービスのサイト。見出しの横の情報ボタンから開く */
const SERVICE_SITES = [
  { name: "雪マジ", url: YUKIMAJI_URL },
  ...PASS_PROGRAMS.map(program => ({ name: program.name, url: program.url })),
];

/** 「サービス」の見出しの横の情報ボタン。押すと各サービスのサイトへのリンクを出す */
const ServiceSitesButton = () => (
  <Popover>
    <PopoverTrigger
      aria-label="サービスのサイトを見る"
      className="flex size-5 shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-600 md:size-6"
    >
      <Info className="size-3.5 md:size-4" aria-hidden="true" />
    </PopoverTrigger>
    <PopoverContent
      align="start"
      className="w-max max-w-[calc(100vw-1rem)] gap-0 p-1.5"
    >
      {SERVICE_SITES.map(site => (
        <ExternalLinkComponent
          key={site.url}
          href={site.url}
          className="min-h-8 justify-between gap-3 rounded-md px-2 text-sm font-semibold whitespace-nowrap hover:bg-gray-100"
        >
          {site.name}
        </ExternalLinkComponent>
      ))}
    </PopoverContent>
  </Popover>
);

/**
 * ナイター・早朝営業を見る日。空のままなら今季に1日でもあるスキー場、
 * 日付を入れるとその日に実施するスキー場だけにする。
 */
const SessionDateField = ({
  id,
  value,
  onChange,
  onBlur,
  onFocus,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onFocus?: () => void;
}) => (
  <div className="mt-1.5 flex items-center gap-1.5">
    <Label
      htmlFor={id}
      className="text-sm font-semibold whitespace-nowrap text-gray-800"
    >
      日付
    </Label>
    <div className="relative">
      <Input
        id={id}
        type="date"
        value={value}
        onBlur={onBlur}
        onChange={event => onChange(event.target.value)}
        onFocus={onFocus}
        // iOS の日付入力がネイティブの最小サイズではみ出さないようにする。
        // 空のあいだはブラウザの「年/月/日」を隠して「任意」だけを出す
        className={cn(
          "peer block h-9 w-36 max-w-full appearance-none bg-white px-2 text-sm",
          value === "" && "text-transparent focus:text-foreground",
        )}
      />
      {value === "" && (
        <span className="pointer-events-none absolute inset-y-0 left-2 flex items-center text-sm text-muted-foreground peer-focus:hidden">
          任意
        </span>
      )}
    </div>
    {value !== "" && (
      <Button
        type="button"
        variant="ghost"
        aria-label="日付の指定を外す"
        className="size-9 p-0 text-gray-500"
        onClick={() => onChange("")}
      >
        <X className="size-4" aria-hidden="true" />
      </Button>
    )}
  </div>
);

/** 規模の入力欄。数字を入れると、その値以上のスキー場に絞る */
const SCALE_FIELDS = [
  { name: "minCourseDistance", label: "滑走距離", unit: "km" },
  { name: "minVertical", label: "標高差", unit: "m" },
  { name: "minCourses", label: "コース数", unit: "本" },
  { name: "minLifts", label: "リフト数", unit: "本" },
] as const satisfies readonly {
  name: NumericFilterName;
  label: string;
  unit: string;
}[];

type FieldsProps = {
  filters: Filters;
  resorts: MapSkiResort[];
  onFilterChange: (newFilters: Filters) => void;
  onKeyboardInputBlur?: () => void;
  onKeyboardInputFocus?: () => void;
};

/** 都道府県の選択。エリアのモーダルと、比較リストへの追加で使う */
export const FilterAreaFields = ({
  filters,
  resorts,
  onFilterChange,
  showHeading = true,
}: Pick<FieldsProps, "filters" | "resorts" | "onFilterChange"> & {
  showHeading?: boolean;
}) => {
  const {
    handlePrefectureChange,
    handleRegionPrefecturesChange,
    regionOptions,
  } = useFilterPanelState({ filters, resorts, onFilterChange });
  return (
    <PrefectureFilter
      regionOptions={regionOptions}
      selectedPrefectures={filters.prefectures}
      onPrefectureChange={handlePrefectureChange}
      onRegionPrefecturesChange={handleRegionPrefecturesChange}
      showHeading={showHeading}
    />
  );
};

/**
 * 絞り込みの4グループ。営業 → サービス（雪マジ・シーズン券）→ 施設 → 規模の順に並べる。
 * 規模は初めから開いて出し、中身は左の縦線で字下げして規模の中身だと分かるようにする。
 */
export const FilterDetailFields = ({
  filters,
  resorts,
  onFilterChange,
  onKeyboardInputBlur,
  onKeyboardInputFocus,
}: FieldsProps) => {
  const {
    handleCheckboxChange,
    handleFeatureChange,
    handleNumericInputChange,
    handlePassProgramChange,
    ids,
  } = useFilterPanelState({ filters, resorts, onFilterChange });
  const {
    earlyMorningId,
    evChargerId,
    featureIdPrefix,
    maxBaseElevationId,
    maxTopElevationId,
    minBaseElevationId,
    minCourseDistanceId,
    minCoursesId,
    minLiftsId,
    minTopElevationId,
    minVerticalId,
    nightSkiingId,
    operatingOnlyId,
    passProgramIdPrefix,
    sessionDateId,
    yukiMagiId,
  } = ids;
  const hasSession = filters.nightSkiing || filters.earlyMorning;
  /** ナイター・早朝営業のオン・オフ。両方外したら、日付の指定も外す */
  const handleSessionChange = (
    name: "nightSkiing" | "earlyMorning",
    checked: boolean,
  ) => {
    const next = { ...filters, [name]: checked };
    onFilterChange(
      next.nightSkiing || next.earlyMorning
        ? next
        : { ...next, sessionDate: "" },
    );
  };
  const hasScaleValue = SCALE_FILTER_NAMES.some(name =>
    hasNumericFilterValue(filters[name]),
  );
  // 数字が入っているあいだは畳めない（入れた条件が見えなくなるため）
  const [isScaleOpenByUser, setScaleOpenByUser] = useState(true);
  const isScaleOpen = hasScaleValue || isScaleOpenByUser;
  const scaleBasis = filters.scaleBasis ?? "total";
  const numberIds: Record<(typeof SCALE_FIELDS)[number]["name"], string> = {
    minCourseDistance: minCourseDistanceId,
    minVertical: minVerticalId,
    minCourses: minCoursesId,
    minLifts: minLiftsId,
  };

  return (
    <>
      <ToggleGroup
        title="営業"
        footer={
          hasSession && (
            <SessionDateField
              id={sessionDateId}
              value={filters.sessionDate ?? ""}
              onChange={sessionDate =>
                onFilterChange({ ...filters, sessionDate })
              }
              onBlur={onKeyboardInputBlur}
              onFocus={onKeyboardInputFocus}
            />
          )
        }
      >
        <FilterToggle
          id={operatingOnlyId}
          label="営業中"
          checked={filters.operatingOnly}
          onChange={checked => handleCheckboxChange("operatingOnly", checked)}
        />
        <FilterToggle
          id={nightSkiingId}
          label="ナイター"
          checked={filters.nightSkiing ?? false}
          onChange={checked => handleSessionChange("nightSkiing", checked)}
        />
        <FilterToggle
          id={earlyMorningId}
          label="早朝営業"
          checked={filters.earlyMorning ?? false}
          onChange={checked => handleSessionChange("earlyMorning", checked)}
        />
      </ToggleGroup>

      <ToggleGroup title="サービス" action={<ServiceSitesButton />}>
        <FilterToggle
          id={yukiMagiId}
          label="雪マジ"
          checked={filters.yukiMagi}
          onChange={checked => handleCheckboxChange("yukiMagi", checked)}
        />
        {PASS_PROGRAMS.map(program => (
          <FilterToggle
            key={program.id}
            id={`${passProgramIdPrefix}-${program.id}`}
            label={program.label}
            checked={filters.passPrograms.includes(program.id)}
            onChange={checked => handlePassProgramChange(program.id, checked)}
          />
        ))}
      </ToggleGroup>

      <ToggleGroup title="施設">
        {RESORT_FEATURES.map(feature => (
          <FilterToggle
            key={feature.id}
            id={`${featureIdPrefix}-${feature.id}`}
            label={feature.label}
            checked={filters.features.includes(feature.id)}
            onChange={checked => handleFeatureChange(feature.id, checked)}
          />
        ))}
        <FilterToggle
          id={evChargerId}
          label="EV充電"
          checked={filters.evCharger}
          onChange={checked => handleCheckboxChange("evCharger", checked)}
        />
      </ToggleGroup>

      <div>
        <div className="flex h-7 items-center gap-2">
          <button
            type="button"
            aria-expanded={isScaleOpen}
            disabled={hasScaleValue}
            className={cn(
              GROUP_HEADING_CLASS,
              "flex h-7 cursor-pointer items-center gap-0.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-blue-600/30 disabled:cursor-default",
              // 畳んでいるあいだは、行のどこを押しても開く
              !isScaleOpen && "flex-1",
            )}
            onClick={() => setScaleOpenByUser(open => !open)}
          >
            規模
            {!hasScaleValue && (
              <ChevronDown
                className={cn(
                  "size-4 text-gray-500 transition-transform",
                  isScaleOpen && "rotate-180",
                )}
                aria-hidden="true"
              />
            )}
          </button>
          {isScaleOpen && (
            <SegmentedControl
              options={SCALE_BASIS_OPTIONS}
              value={scaleBasis}
              onChange={next =>
                onFilterChange({ ...filters, scaleBasis: next })
              }
              ariaLabel={option =>
                option.value === "open"
                  ? "いま滑れるコース・動いているリフトだけで規模を数える"
                  : "全部のコース・リフトで規模を数える"
              }
              itemClassName="h-7 px-2.5 text-xs"
            />
          )}
        </div>
        {isScaleOpen && (
          // 左の縦線で字下げして、規模の中身だと分かるようにする
          <div className="@container mt-1.5 flex flex-col gap-1.5 border-l-2 border-gray-200 pl-1.5">
            {/* 字下げしたぶん、幅320pxのスマホでは1列にする */}
            <div className="grid grid-cols-1 items-center gap-x-1.5 gap-y-1.5 @[19rem]:grid-cols-2 md:gap-x-2">
              {SCALE_FIELDS.map(field => (
                <CompactMetricFilter
                  key={field.name}
                  label={field.label}
                  id={numberIds[field.name]}
                  name={field.name}
                  value={filters[field.name]}
                  inputWidth={MOBILE_NUMBER_INPUT_WIDTH}
                  unit={field.unit}
                  onBlur={onKeyboardInputBlur}
                  onChange={handleNumericInputChange}
                  onFocus={onKeyboardInputFocus}
                />
              ))}
            </div>
            <ElevationFilterRow
              label="山麓標高"
              minId={minBaseElevationId}
              minName="minBaseElevation"
              minValue={filters.minBaseElevation}
              maxId={maxBaseElevationId}
              maxName="maxBaseElevation"
              maxValue={filters.maxBaseElevation}
              unit="m"
              onBlur={onKeyboardInputBlur}
              onChange={handleNumericInputChange}
              onFocus={onKeyboardInputFocus}
            />
            <ElevationFilterRow
              label="山頂標高"
              minId={minTopElevationId}
              minName="minTopElevation"
              minValue={filters.minTopElevation}
              maxId={maxTopElevationId}
              maxName="maxTopElevation"
              maxValue={filters.maxTopElevation}
              unit="m"
              onBlur={onKeyboardInputBlur}
              onChange={handleNumericInputChange}
              onFocus={onKeyboardInputFocus}
            />
          </div>
        )}
      </div>
    </>
  );
};

/**
 * 通常の検索と同じ絞り込み条件（営業・サービス・施設・規模・都道府県）。
 * 料金計算は含めないので、比較リストへの追加など料金の要らない画面で使う。
 */
export const FilterConditionFields = (props: FieldsProps) => (
  <>
    <FilterDetailFields {...props} />
    <FilterAreaFields
      filters={props.filters}
      resorts={props.resorts}
      onFilterChange={props.onFilterChange}
    />
  </>
);
