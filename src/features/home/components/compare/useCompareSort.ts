"use client";

import { useMemo, useState } from "react";
import type { LiftTicketSearchInput } from "@/features/lift-ticket/types";
import { summarizeResortPrice } from "@/features/lift-ticket/utils/resortPriceCalculation";
import { useMapSession } from "@/features/map/session/MapSessionProvider";
import type { MapSkiResort } from "@/types/skiResorts";
import type { PrefectureInnerOrder } from "../../utils/sortResorts";
import { type CompareSortOrder, sortCompareResorts } from "./compareSort";
import type { Resort } from "./types";

/**
 * 比較の並び替え。並べ替えは表示だけで、保存済みリストの順は変えない。
 * 近い順は一覧と同じ現在地を使い、料金が安い順は比較の料金の条件で計算した合計で並べる。
 */
export function useCompareSort(
  resorts: Resort[],
  mapResorts: MapSkiResort[],
  liftTicketInput: LiftTicketSearchInput,
) {
  const [order, setOrder] = useState<CompareSortOrder>("custom");
  const [prefectureOrder, setPrefectureOrder] =
    useState<PrefectureInnerOrder>("distance");
  const location = useMapSession();
  const position = location?.position ?? null;
  const sortable = useMemo(
    () => new Map(mapResorts.map(resort => [resort.id, resort])),
    [mapResorts],
  );
  const prices = useMemo(() => {
    if (order !== "liftPrice") return null;
    const totals = new Map<string, number>();
    for (const resort of resorts) {
      if (!resort.liftTickets?.length) continue;
      const summary = summarizeResortPrice(resort.liftTickets, liftTicketInput);
      if (summary?.kind === "price") totals.set(resort.id, summary.total);
    }
    return totals;
  }, [order, resorts, liftTicketInput]);
  const sortedResorts = useMemo(
    () =>
      sortCompareResorts(
        resorts,
        sortable,
        order,
        position,
        prefectureOrder,
        prices,
      ),
    [resorts, sortable, order, position, prefectureOrder, prices],
  );
  return {
    sortedResorts,
    /** 編集で並べ直したときに、並べた順へ戻す */
    resetOrder: () => setOrder("custom"),
    buttonProps: {
      order,
      onOrderChange: (next: CompareSortOrder) => {
        setOrder(next);
        if (next === "distance" && !position && !location?.loading) {
          location?.request();
        }
      },
      prefectureOrder,
      onPrefectureOrderChange: setPrefectureOrder,
      locating: order === "distance" && Boolean(location?.loading),
    },
  };
}
