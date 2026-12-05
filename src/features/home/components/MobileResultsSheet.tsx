"use client";

import type { ReactNode, RefObject } from "react";
import type { LiftTicketSearchInput } from "@/features/lift-ticket/types";
import { setMapSheetInset } from "@/features/map/utils/mapSheetInset";
import { BottomSheet, type SheetSnap } from "@/shared/components/BottomSheet";
import type { MapSkiResort } from "@/types/skiResorts";
import type { ListLiftTicketResults } from "../hooks/useListLiftTicketResults";
import type { ResortSortControls } from "../hooks/useResortSort";
import { type ResortFeatureLines, SkiResortList } from "./SkiResortList";

type Props = {
  snap: SheetSnap;
  onSnapChange: (snap: SheetSnap) => void;
  /** 全開のときの上端。検索欄と条件チップの下に収める */
  top: string;
  /** 詳細・比較を出している間。一覧の開閉とスクロール位置を残したまま隠す */
  hidden: boolean;
  /** シートの上端のすぐ上に浮かせる操作（「N件を比較」） */
  above?: ReactNode;
  contentRef: RefObject<HTMLDivElement | null>;
  filteredResorts: MapSkiResort[];
  sortControls: ResortSortControls;
  selectedCompareIdSet: Set<string>;
  liftTicketInput: LiftTicketSearchInput;
  featureLines: ResortFeatureLines;
  liftTicketResults: ListLiftTicketResults;
  onLiftTicketInputChange: (input: LiftTicketSearchInput) => void;
  onHoverResortChange: (id: string | null) => void;
  onSelectResort: (id: string) => void;
  onToggleCompare: (id: string, selected: boolean) => void;
};

/**
 * スマホのホームの一覧。地図は画面いっぱいに出したまま、その下に重ねる。
 * 畳むと並び替えと件数の行だけが残り、上へ払うと中段・全開へ広がる。
 */
export const MobileResultsSheet = ({
  snap,
  onSnapChange,
  top,
  hidden,
  above,
  contentRef,
  filteredResorts,
  sortControls,
  selectedCompareIdSet,
  liftTicketInput,
  featureLines,
  liftTicketResults,
  onLiftTicketInputChange,
  onHoverResortChange,
  onSelectResort,
  onToggleCompare,
}: Props) => (
  <BottomSheet
    label="スキー場の一覧"
    snap={snap}
    onSnapChange={onSnapChange}
    top={top}
    hidden={hidden}
    above={above}
    // 畳んでも、一覧の最初の行が少し見える
    peekExtra={44}
    onInsetChange={setMapSheetInset}
  >
    <div
      ref={contentRef}
      data-mobile-results-panel="true"
      data-ski-resort-list-scroll-container="true"
      className="min-h-0 flex-1"
    >
      <SkiResortList
        resorts={filteredResorts}
        sortControls={sortControls}
        liftTicketInput={liftTicketInput}
        onSelectResort={onSelectResort}
        selectedCompareIdSet={selectedCompareIdSet}
        onToggleCompare={onToggleCompare}
        onHoverResortChange={onHoverResortChange}
        showHeader={false}
        onLiftTicketInputChange={onLiftTicketInputChange}
        featureLines={featureLines}
        liftTicketResults={liftTicketResults}
      />
    </div>
  </BottomSheet>
);
