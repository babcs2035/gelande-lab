import type { LiftTicketSearchInput } from "@/features/lift-ticket/types";
import { DEFAULT_LIFT_TICKET_SEARCH_INPUT } from "@/features/lift-ticket/utils/calculateLiftTicket";
import { formatRentalRequest } from "@/features/lift-ticket/utils/rental";
import { PASS_PROGRAMS } from "@/shared/passPrograms";
import { RESORT_FEATURES } from "@/shared/resortFeatures";
import type { Filters, NumericFilterValue, RegionOption } from "../types";

export const hasNumericFilterValue = (
  value: NumericFilterValue | undefined,
): value is number => value != null;

// リフト券フィルタがデフォルト入力から変更されているかを判定する。
// isFilterActive（filterResorts.ts）と同一の判定を共有し，
// デフォルト値（今日・1日券・大人1人）を「フィルタ適用中」として数えないようにする。
export const isLiftTicketFilterActive = (liftTicket: LiftTicketSearchInput) =>
  liftTicket.visitDate !== DEFAULT_LIFT_TICKET_SEARCH_INPUT.visitDate ||
  liftTicket.usePreference !== "full_day" ||
  liftTicket.party.length !== 1 ||
  liftTicket.party[0]?.category !== "adult" ||
  liftTicket.party[0]?.age !== null ||
  liftTicket.party[0]?.count !==
    DEFAULT_LIFT_TICKET_SEARCH_INPUT.party[0]?.count ||
  (liftTicket.days?.length ?? 0) > 1 ||
  liftTicket.party.some(group => formatRentalRequest(group.rental) !== "なし");

const formatMetersRangeLabel = (
  minValue: NumericFilterValue | undefined,
  maxValue: NumericFilterValue | undefined,
) => {
  if (hasNumericFilterValue(minValue) && hasNumericFilterValue(maxValue)) {
    return `${minValue}〜${maxValue}m`;
  }
  if (hasNumericFilterValue(minValue)) return `${minValue}m〜`;
  if (hasNumericFilterValue(maxValue)) return `〜${maxValue}m`;
  return null;
};

/** ナイター・早朝営業を見る日を「 12/24」の形にする。空なら何も足さない */
const formatSessionDate = (day: string) => {
  const match = /^\d{4}-(\d{2})-(\d{2})$/u.exec(day);
  return match ? ` ${Number(match[1])}/${Number(match[2])}` : "";
};

const getLabelRegionName = (region: string) =>
  region === "北海道" ? region : `${region}地方`;

const getPrefectureLabelRegionOptions = (regionOptions: RegionOption[]) =>
  regionOptions.flatMap(({ region, prefectures }) => {
    if (region === "北海道・東北") {
      const hokkaidoPrefectures = prefectures.filter(
        prefecture => prefecture === "北海道",
      );
      const tohokuPrefectures = prefectures.filter(
        prefecture => prefecture !== "北海道",
      );

      return [
        { region: "北海道", prefectures: hokkaidoPrefectures },
        { region: "東北", prefectures: tohokuPrefectures },
      ].filter(option => option.prefectures.length > 0);
    }

    if (region === "四国・九州") {
      const shikokuPrefectures = new Set([
        "徳島県",
        "香川県",
        "愛媛県",
        "高知県",
      ]);
      const shikoku = prefectures.filter(prefecture =>
        shikokuPrefectures.has(prefecture),
      );
      const kyushu = prefectures.filter(
        prefecture => !shikokuPrefectures.has(prefecture),
      );

      return [
        { region: "四国", prefectures: shikoku },
        { region: "九州", prefectures: kyushu },
      ].filter(option => option.prefectures.length > 0);
    }

    return [{ region, prefectures }];
  });

export const getPrefectureFilterLabel = (
  prefectures: string[],
  regionOptions: RegionOption[],
) => {
  const selectedPrefectures = new Set(prefectures);
  const groupedPrefectures = new Set<string>();
  const displayItems: string[] = [];
  const labelRegionOptions = getPrefectureLabelRegionOptions(regionOptions);

  labelRegionOptions.forEach(({ region, prefectures: regionPrefectures }) => {
    const isRegionSelected = regionPrefectures.every(prefecture =>
      selectedPrefectures.has(prefecture),
    );

    if (!isRegionSelected) return;

    displayItems.push(getLabelRegionName(region));
    regionPrefectures.forEach(prefecture => {
      groupedPrefectures.add(prefecture);
    });
  });

  prefectures.forEach(prefecture => {
    if (groupedPrefectures.has(prefecture)) return;

    displayItems.push(prefecture.replace(/[府県]$/, ""));
  });

  return displayItems.join(", ");
};

export const getActiveFilterLabels = (
  filters: Filters,
  regionOptions: RegionOption[],
  options: { includeKeyword?: boolean } = {},
) => {
  const { includeKeyword = true } = options;
  const liftTicket = filters.liftTicket ?? DEFAULT_LIFT_TICKET_SEARCH_INPUT;
  const labels: string[] = [];
  if (includeKeyword && filters.keyword.trim())
    labels.push(`キーワード: ${filters.keyword.trim()}`);
  if (filters.prefectures.length > 0) {
    labels.push(getPrefectureFilterLabel(filters.prefectures, regionOptions));
  }
  if (filters.operatingOnly) labels.push("営業中");
  const sessionDay = formatSessionDate(filters.sessionDate ?? "");
  if (filters.nightSkiing) labels.push(`ナイター${sessionDay}`);
  if (filters.earlyMorning) labels.push(`早朝営業${sessionDay}`);
  if (filters.yukiMagi) labels.push("雪マジ");
  for (const program of PASS_PROGRAMS)
    if (filters.passPrograms.includes(program.id)) labels.push(program.label);
  if (filters.evCharger) labels.push("EV充電");
  for (const feature of RESORT_FEATURES)
    if (filters.features.includes(feature.id)) labels.push(feature.label);
  if (isLiftTicketFilterActive(liftTicket)) {
    const partyCount = liftTicket.party.reduce(
      (total, group) => total + group.count,
      0,
    );
    labels.push(
      `料金 ${liftTicket.days?.length ?? 1}日・${partyCount}人${
        liftTicket.party.some(
          group => formatRentalRequest(group.rental) !== "なし",
        )
          ? "・レンタル"
          : ""
      }`,
    );
  }
  if (hasNumericFilterValue(filters.maxPrice))
    labels.push(`予算 ${filters.maxPrice.toLocaleString("ja-JP")}円まで`);
  const isOpenBasis = filters.scaleBasis === "open";
  if (hasNumericFilterValue(filters.minVertical))
    labels.push(
      `${isOpenBasis ? "いま滑れる標高差" : "標高差"} ${filters.minVertical}m〜`,
    );
  if (hasNumericFilterValue(filters.minCourseDistance))
    labels.push(
      `${isOpenBasis ? "いま滑れる距離" : "滑走距離"} ${filters.minCourseDistance}km〜`,
    );
  if (
    hasNumericFilterValue(filters.minBaseElevation) ||
    hasNumericFilterValue(filters.maxBaseElevation)
  ) {
    labels.push(
      `${isOpenBasis ? "いま滑れる山麓" : "山麓標高"} ${formatMetersRangeLabel(
        filters.minBaseElevation,
        filters.maxBaseElevation,
      )}`,
    );
  }
  if (
    hasNumericFilterValue(filters.minTopElevation) ||
    hasNumericFilterValue(filters.maxTopElevation)
  ) {
    labels.push(
      `${isOpenBasis ? "いま滑れる山頂" : "山頂標高"} ${formatMetersRangeLabel(
        filters.minTopElevation,
        filters.maxTopElevation,
      )}`,
    );
  }
  if (hasNumericFilterValue(filters.minCourses))
    labels.push(
      `${isOpenBasis ? "滑走できるコース" : "コース"} ${filters.minCourses}本以上`,
    );
  if (hasNumericFilterValue(filters.minLifts))
    labels.push(
      `${isOpenBasis ? "動いているリフト" : "リフト"} ${filters.minLifts}本以上`,
    );
  return labels;
};
