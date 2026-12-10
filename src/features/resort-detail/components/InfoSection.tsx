"use client";

import { FavoriteButton } from "@/features/favorites/FavoriteButton";
import { cn } from "@/lib/utils";
import { CompareResortButton } from "@/shared/components/CompareResortButton";
import { CopyResortNameButton } from "@/shared/components/CopyResortNameButton";
import { FormerResortNames } from "@/shared/components/FormerResortNames";
import { PanelCloseButton } from "@/shared/components/PanelCloseButton";
import { RubyText } from "@/shared/components/RubyText";
import type { ResortFeatureId } from "@/shared/resortFeatures";
import { getDisplayFormerNames } from "@/shared/utils/displayFormerNames";
import { useDetailHeaderActions } from "../detailHeaderActions";
import type { Resort } from "../types";
import { ResortFacilityChips } from "./ResortFacilityChips";
import {
  ResortFeatureChips,
  type ResortFeatureData,
} from "./ResortFeatureChips";

type ResortInfo = Pick<
  Resort,
  "id" | "nameJa" | "nameRuby" | "formerNames" | "prefecture" | "town"
> & {
  yukiMagi: boolean;
  hasEvCharger?: boolean;
  /** 読み込み前は null。雪マジ・EV充電のチップは押せない */
  features?: ResortFeatureData | null;
  /** そのスキー場にある施設（絞り込みの「施設」と同じ項目） */
  featureIds?: readonly ResortFeatureId[] | null;
};

export const InfoSection = ({
  resort,
  isCompareSelected,
  onToggleCompare,
  onClose,
}: {
  resort: ResortInfo;
  isCompareSelected: boolean;
  onToggleCompare: (id: string, selected: boolean) => void;
  onClose: () => void;
}) => {
  const actions = useDetailHeaderActions();
  const displayFormerNames = getDisplayFormerNames(resort, resort.formerNames);
  const compareBtnClassName = cn(
    "flex shrink-0 items-center justify-center rounded-lg gap-1 transition-colors",
    "h-7",
  );

  return (
    <div className="w-full border-b border-border px-4 py-3">
      <div className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 flex-1 font-heading text-lg font-bold leading-snug text-foreground">
          <RubyText segments={resort.nameRuby} fallback={resort.nameJa} />
          {/* 名前のすぐ後ろに置く。行ボックスを広げないよう行送りより小さくする */}
          <CopyResortNameButton
            name={resort.nameJa}
            className="ml-1 size-4 align-middle"
          />
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          {actions.favorite && (
            <FavoriteButton resortId={resort.id} name={resort.nameJa} />
          )}
          <PanelCloseButton label="詳細を閉じる" onClose={onClose} />
        </div>
      </div>
      {displayFormerNames.length > 0 && (
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          旧称: <FormerResortNames names={displayFormerNames} />
        </p>
      )}
      <div className="mt-1.5 flex items-center gap-2">
        <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-muted-foreground">
          <span className="min-w-0 truncate">
            {resort.prefecture}・{resort.town}
          </span>
          <ResortFeatureChips
            hasYukiMagi={resort.yukiMagi}
            hasEvCharger={resort.hasEvCharger ?? false}
            data={resort.features ?? null}
          />
          <ResortFacilityChips ids={resort.featureIds} />
        </p>
        {actions.compare && !actions.floatingCompare && (
          <CompareResortButton
            isSelected={isCompareSelected}
            resortName={resort.nameJa}
            className={cn(
              compareBtnClassName,
              "w-auto min-w-[5.75rem] px-2 text-xs",
            )}
            onClick={() => onToggleCompare(resort.id, !isCompareSelected)}
          />
        )}
      </div>
    </div>
  );
};
