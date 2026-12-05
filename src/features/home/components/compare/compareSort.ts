import type { MapSkiResort } from "@/types/skiResorts";
import { groupResortsByRegion } from "../../utils/groupResortsByRegion";
import {
  type PrefectureInnerOrder,
  RESORT_SORT_OPTIONS,
  type ResortSortOrder,
  type SortPosition,
  sortResorts,
} from "../../utils/sortResorts";
import type { SortOption } from "../ResortSortButton";

/** 比較の並び。"custom" は選んだ順・リストで並べた順のまま */
export type CompareSortOrder = "custom" | ResortSortOrder;

/**
 * 比較の並び替えの選択肢。一覧と同じ並びに、先頭の「選んだ順／並べた順」を足す。
 * 都道府県は見出しでまとめず、地方・都道府県の順（北から）に 1 列で並べる。
 */
export const compareSortOptions = (
  customLabel: string,
): SortOption<CompareSortOrder>[] => [
  { value: "custom", label: customLabel, shortLabel: customLabel },
  ...RESORT_SORT_OPTIONS.map(option =>
    option.value === "prefecture"
      ? { ...option, label: "都道府県順", shortLabel: "都道府県順" }
      : option,
  ),
];

/**
 * 比較中のスキー場を並べ替える。並べ替えに使う値（滑走距離・運行数・位置）は
 * 一覧と同じ地図用のデータから取る。地図用のデータが無いスキー場は末尾に元の順で置く。
 */
export function sortCompareResorts<T extends { id: string }>(
  resorts: readonly T[],
  sortable: ReadonlyMap<string, MapSkiResort>,
  order: CompareSortOrder,
  position: SortPosition | null,
  prefectureOrder: PrefectureInnerOrder,
  prices: ReadonlyMap<string, number> | null,
): T[] {
  if (order === "custom") return [...resorts];
  const known = resorts.flatMap(resort => {
    const item = sortable.get(resort.id);
    return item ? [item] : [];
  });
  const sorted = sortResorts(known, order, position, prefectureOrder, prices);
  const ids =
    order === "prefecture"
      ? groupResortsByRegion(sorted).flatMap(region =>
          region.prefectures.flatMap(prefecture =>
            prefecture.resorts.map(resort => resort.id),
          ),
        )
      : sorted.map(resort => resort.id);
  const byId = new Map(resorts.map(resort => [resort.id, resort]));
  const head = ids.flatMap(id => {
    const resort = byId.get(id);
    return resort ? [resort] : [];
  });
  const placed = new Set(ids);
  return [...head, ...resorts.filter(resort => !placed.has(resort.id))];
}

/** 同じスキー場の組み合わせで、順番だけが変わったか（編集で並べ直したとき） */
export const isReorderOnly = (
  before: readonly string[],
  after: readonly string[],
) =>
  before.length === after.length &&
  before.some((id, index) => id !== after[index]) &&
  [...before].sort().join("\n") === [...after].sort().join("\n");
