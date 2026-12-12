import type { ResortLinkItem } from "@/features/resort-links/model";
import {
  RESORT_FEATURES,
  type ResortFeatureId,
  type ResortFeatureLinks,
} from "@/shared/resortFeatures";

export type FacilityLinkTarget = {
  /** 1つの施設が2つのボタンになることがある（スキースクールとスノーボードスクール） */
  key: string;
  id: ResortFeatureId;
  label: string;
  /** 公式のページ。無ければ詳細のタブ（ライブカメラはカメラ、ほかはリンク）を開く */
  url: string | null;
  tab: "カメラ" | "リンク";
};

const linkTarget = (
  id: ResortFeatureId,
  key: string,
  label: string,
  url: string | undefined,
): FacilityLinkTarget => ({ key, id, label, url: url ?? null, tab: "リンク" });

/** スキーとスノーボードで別のページならボタンを分け、同じページなら「スクール」1つにする */
const schoolTargets = (links: ResortFeatureLinks): FacilityLinkTarget[] => {
  const { skiSchool, snowboardSchool } = links;
  if (skiSchool && snowboardSchool && skiSchool !== snowboardSchool)
    return [
      linkTarget("school", "skiSchool", "スキースクール", skiSchool),
      linkTarget(
        "school",
        "snowboardSchool",
        "スノーボードスクール",
        snowboardSchool,
      ),
    ];
  if (skiSchool && !snowboardSchool)
    return [linkTarget("school", "skiSchool", "スキースクール", skiSchool)];
  if (snowboardSchool && !skiSchool)
    return [
      linkTarget(
        "school",
        "snowboardSchool",
        "スノーボードスクール",
        snowboardSchool,
      ),
    ];
  return [linkTarget("school", "school", "スクール", skiSchool)];
};

/**
 * 絞り込みで選んだ施設のうち、開く先があるもの。
 * キッズパーク・スノーパーク・スクールは公式のページ、ライブカメラは詳細のカメラのタブ。
 * ゴンドラ・高速リフトは開くページが無いので出さない。
 */
export function facilityLinkTargets(
  resort: {
    featureIds?: readonly ResortFeatureId[] | null;
    featureLinks?: ResortFeatureLinks | null;
  },
  selected: readonly ResortFeatureId[],
): FacilityLinkTarget[] {
  const links = resort.featureLinks ?? {};
  return RESORT_FEATURES.flatMap((feature): FacilityLinkTarget[] => {
    if (!selected.includes(feature.id)) return [];
    if (!(resort.featureIds ?? []).includes(feature.id)) return [];
    switch (feature.id) {
      case "liveCamera":
        return [
          {
            key: feature.id,
            id: feature.id,
            label: feature.label,
            url: null,
            tab: "カメラ",
          },
        ];
      case "kidsPark":
      case "snowPark":
        return [
          linkTarget(feature.id, feature.id, feature.label, links[feature.id]),
        ];
      case "school":
        return schoolTargets(links);
      default:
        return [];
    }
  });
}

/** 公式を先に、同じ出どころなら並び順で。一覧の集計（features.ts）と同じ選び方 */
const firstLink = (items: readonly ResortLinkItem[], types: string[]) =>
  items
    .filter(item => types.includes(item.type))
    .sort(
      (a, b) =>
        Number(b.source === "official") - Number(a.source === "official") ||
        types.indexOf(a.type) - types.indexOf(b.type) ||
        a.sortOrder - b.sortOrder,
    )[0]?.url;

/**
 * スキー場のリンク（リンクのタブと同じもの）から、キッズパーク・スノーパークのページを選ぶ。
 * 一覧のデータにページが無いとき（ページを返す前のデータAPI）に使う。
 */
export function featureLinksFromItems(
  items: readonly ResortLinkItem[],
): ResortFeatureLinks {
  const kidsPark = firstLink(items, ["kidsPark"]);
  const snowPark = firstLink(items, ["parkInfo", "parkStatus"]);
  return {
    ...(kidsPark ? { kidsPark } : {}),
    ...(snowPark ? { snowPark } : {}),
  };
}
