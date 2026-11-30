"use client";

import { useMemo } from "react";
import { TicketPlanCard } from "@/features/lift-ticket/components/TicketPlanCard";
import { useTicketPlans } from "@/features/lift-ticket/components/useTicketPlans";
import type { LiftTicketSearchInput } from "@/features/lift-ticket/types";
import { getResortLabelName } from "@/lib/resortAliases";
import { LoadingSpinner } from "@/shared/components/LoadingSpinner";
import { CompareResortDetailButton } from "./CompareResortNameCell";
import { COMPARE_CARD_GRID_CLASS } from "./constants";
import type { Resort } from "./types";

export const CompareLiftTicketTab = ({
  resorts,
  input,
  onSelectResort,
}: {
  resorts: Resort[];
  input: LiftTicketSearchInput;
  /** 「詳細」で開くスキー場。渡さなければボタンを出さない */
  onSelectResort?: (id: string) => void;
}) => {
  const entries = useMemo(
    () =>
      resorts.map(resort => ({
        resortId: resort.id,
        seasons: resort.liftTickets,
      })),
    [resorts],
  );
  const plans = useTicketPlans(entries, input);
  return (
    <div className="@container w-full">
      <div className={COMPARE_CARD_GRID_CLASS}>
        {resorts.map((resort, index) => {
          return (
            // 他の比較タブと同じカード枠（ring ではなく border + shadow-sm）
            <div
              key={resort.id}
              className="min-w-0 rounded-xl border border-gray-200 bg-white p-2.5 shadow-sm"
            >
              <div className="flex min-w-0 items-center gap-2">
                <p className="min-w-0 text-sm leading-tight font-bold break-words text-gray-900 font-heading">
                  {getResortLabelName(
                    resort.id,
                    resort.nameJa,
                    resort.shortName,
                  )}
                </p>
                {onSelectResort && (
                  <CompareResortDetailButton
                    resortId={resort.id}
                    onSelectResort={onSelectResort}
                    className="ml-auto"
                  />
                )}
              </div>
              <div className="mt-2">
                {plans === null ? (
                  <LoadingSpinner text="料金を計算中…" className="h-20" />
                ) : (
                  <TicketPlanCard tiers={plans[index]?.tiers ?? []} />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
