"use client";

import { useId, useMemo, useState } from "react";
import type { PassProgramId } from "@/shared/passPrograms";
import type { ResortFeatureId } from "@/shared/resortFeatures";
import type { MapSkiResort } from "@/types/skiResorts";
import { DEFAULT_FILTERS, REGION_PREFECTURES } from "../constants";
import type { Filters, NumericFilterName } from "../types";
import { getActiveFilterLabels } from "../utils/filterLabels";

type Params = {
  filters: Filters;
  resorts: MapSkiResort[];
  onFilterChange: (newFilters: Filters) => void;
};

export const useFilterPanelState = ({
  filters,
  resorts,
  onFilterChange,
}: Params) => {
  const [isElevationDetailOpen, setIsElevationDetailOpen] = useState(false);
  const keywordId = useId();
  const yukiMagiId = useId();
  const evChargerId = useId();
  const operatingOnlyId = useId();
  const nightSkiingId = useId();
  const earlyMorningId = useId();
  const sessionDateId = useId();
  const featureIdPrefix = useId();
  const passProgramIdPrefix = useId();
  const minVerticalId = useId();
  const minBaseElevationId = useId();
  const maxBaseElevationId = useId();
  const minTopElevationId = useId();
  const maxTopElevationId = useId();
  const minCoursesId = useId();
  const minLiftsId = useId();
  const minCourseDistanceId = useId();

  const availablePrefectureSet = useMemo(
    () => new Set(resorts.map(resort => resort.prefecture).filter(Boolean)),
    [resorts],
  );

  const regionOptions = useMemo(
    () =>
      Object.entries(REGION_PREFECTURES)
        .map(([region, prefectures]) => ({
          region,
          prefectures: prefectures.filter(prefecture =>
            availablePrefectureSet.has(prefecture),
          ),
        }))
        .filter(option => option.prefectures.length > 0),
    [availablePrefectureSet],
  );

  const activeFilterLabels = getActiveFilterLabels(filters, regionOptions);
  const collapsedDetailLabels = activeFilterLabels.filter(
    label => !label.startsWith("キーワード:"),
  );

  const handleTextInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;

    onFilterChange({ ...filters, [name]: value });
  };

  const handleKeywordClear = () => {
    onFilterChange({ ...filters, keyword: "" });
  };

  const handleNumericInputChange = (name: NumericFilterName, value: string) => {
    const digitsOnly = value.replace(/\D/g, "");
    onFilterChange({
      ...filters,
      [name]: digitsOnly === "" ? null : parseInt(digitsOnly, 10),
    });
  };

  const handlePrefectureChange = (prefecture: string, checked: boolean) => {
    const nextPrefectures = checked
      ? [...filters.prefectures, prefecture]
      : filters.prefectures.filter(selected => selected !== prefecture);
    onFilterChange({ ...filters, prefectures: nextPrefectures });
  };

  const handleRegionPrefecturesChange = (
    prefectures: string[],
    checked: boolean,
  ) => {
    const nextPrefectures = checked
      ? Array.from(new Set([...filters.prefectures, ...prefectures]))
      : filters.prefectures.filter(selected => !prefectures.includes(selected));
    onFilterChange({ ...filters, prefectures: nextPrefectures });
  };

  const handleCheckboxChange = (
    name:
      | "yukiMagi"
      | "evCharger"
      | "operatingOnly"
      | "nightSkiing"
      | "earlyMorning",
    checked: boolean,
  ) => {
    onFilterChange({ ...filters, [name]: checked });
  };

  const handlePassProgramChange = (id: PassProgramId, checked: boolean) => {
    const others = filters.passPrograms.filter(selected => selected !== id);
    onFilterChange({
      ...filters,
      passPrograms: checked ? [...others, id] : others,
    });
  };

  const handleFeatureChange = (id: ResortFeatureId, checked: boolean) => {
    const others = filters.features.filter(selected => selected !== id);
    onFilterChange({
      ...filters,
      features: checked ? [...others, id] : others,
    });
  };

  const handleReset = () => {
    onFilterChange({ ...DEFAULT_FILTERS, keyword: filters.keyword });
  };

  const [resetDialogOpen, setResetDialogOpen] = useState(false);

  const handleResetClick = () => {
    setResetDialogOpen(true);
  };

  const handleResetConfirm = () => {
    handleReset();
    setResetDialogOpen(false);
  };

  return {
    collapsedDetailLabels,
    handleCheckboxChange,
    handleFeatureChange,
    handleKeywordClear,
    handlePassProgramChange,
    handleNumericInputChange,
    handlePrefectureChange,
    handleRegionPrefecturesChange,
    handleResetClick,
    handleResetConfirm,
    resetDialogOpen,
    setResetDialogOpen,
    handleTextInputChange,
    ids: {
      earlyMorningId,
      evChargerId,
      featureIdPrefix,
      keywordId,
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
    },
    isElevationDetailOpen,
    regionOptions,
    setIsElevationDetailOpen,
  };
};
