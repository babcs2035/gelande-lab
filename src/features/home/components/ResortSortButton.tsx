"use client";

import { ArrowDownWideNarrow, ChevronDown, LoaderCircle } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  PREFECTURE_INNER_ORDERS,
  type PrefectureInnerOrder,
  RESORT_SORT_OPTIONS,
} from "../utils/sortResorts";

const ITEM_CLASS = "min-h-9 whitespace-nowrap pl-2 text-xs font-medium";

export type SortOption<TOrder extends string> = {
  value: TOrder;
  label: string;
  shortLabel: string;
};

type Props<TOrder extends string> = {
  order: TOrder;
  onOrderChange: (order: TOrder) => void;
  prefectureOrder: PrefectureInnerOrder;
  onPrefectureOrderChange: (order: PrefectureInnerOrder) => void;
  locating: boolean;
  /** 選択肢。既定は一覧の並び替え。"prefecture" の行には県内の並びのボタンを添える */
  options?: readonly SortOption<TOrder>[];
  /** メニューを重ねる層。比較画面（z-[100]）の中では上げる */
  menuLayerClassName?: string;
};

/** 並び替えのボタンとメニュー。一覧と比較画面で同じものを使う */
export function ResortSortButton<TOrder extends string>({
  order,
  onOrderChange,
  prefectureOrder,
  onPrefectureOrderChange,
  locating,
  options = RESORT_SORT_OPTIONS as unknown as readonly SortOption<TOrder>[],
  menuLayerClassName,
}: Props<TOrder>) {
  const selected = options.find(option => option.value === order);
  const inner = PREFECTURE_INNER_ORDERS.find(
    option => option.value === prefectureOrder,
  );
  const Icon = locating ? LoaderCircle : ArrowDownWideNarrow;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        // スマホの下シートを畳んだまま押したら、メニューを出しつつ一覧を広げる
        data-sheet-raise="true"
        aria-label={`並び替え：${order === "prefecture" ? `${selected?.label}（${inner?.description}）` : selected?.label}`}
        className="flex h-8 min-w-0 shrink items-center justify-center gap-1 whitespace-nowrap rounded-full border border-gray-200 bg-white px-2 text-xs font-medium text-gray-700 shadow-sm hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/30"
      >
        <Icon
          className={`size-3.5 shrink-0 ${locating ? "animate-spin" : ""}`}
        />
        <span className="min-w-0 truncate">
          {/* 都道府県別は県内の並びを添える（例: 都道府県・滑走距離順） */}
          {order === "prefecture"
            ? `${selected?.shortLabel.replace(/(別|順)$/u, "")}・${inner?.label}`
            : selected?.shortLabel}
        </span>
        <ChevronDown className="size-3 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        // 並び替えのボタンは行の左端にあるので、メニューも左端を揃えて開く
        align="start"
        positionerClassName={menuLayerClassName}
        className="w-64 max-w-[calc(100vw-2rem)] text-xs font-medium text-gray-700"
      >
        <DropdownMenuRadioGroup
          value={order}
          onValueChange={value => {
            const option = options.find(item => item.value === value);
            if (option) onOrderChange(option.value);
          }}
        >
          {options.map(option =>
            option.value === "prefecture" ? (
              // 都道府県別の行の右に、県内の並び（距離順／名前順）を選ぶボタンを置く
              <div key={option.value} className="flex items-center gap-1">
                <DropdownMenuRadioItem
                  value={option.value}
                  closeOnClick
                  className={cn(ITEM_CLASS, "min-w-0 flex-1")}
                >
                  {option.label}
                </DropdownMenuRadioItem>
                <div
                  role="group"
                  aria-label="都道府県内の並び"
                  className="flex h-7 shrink-0 items-center rounded-full border border-gray-200 bg-white p-0.5"
                >
                  {PREFECTURE_INNER_ORDERS.map(innerOption => {
                    const active =
                      order === "prefecture" &&
                      innerOption.value === prefectureOrder;
                    return (
                      <DropdownMenuItem
                        key={innerOption.value}
                        closeOnClick
                        aria-pressed={active}
                        aria-label={`都道府県別（${innerOption.description}）`}
                        onClick={() => {
                          onPrefectureOrderChange(innerOption.value);
                          onOrderChange(option.value);
                        }}
                        className={cn(
                          "h-full rounded-full px-2 py-0 text-xs font-medium whitespace-nowrap",
                          active
                            ? "bg-gray-900 text-white focus:bg-gray-800 focus:text-white focus:**:text-white"
                            : "text-gray-700",
                        )}
                      >
                        {innerOption.label}
                      </DropdownMenuItem>
                    );
                  })}
                </div>
              </div>
            ) : (
              <DropdownMenuRadioItem
                key={option.value}
                value={option.value}
                closeOnClick
                className={ITEM_CLASS}
              >
                {option.label}
              </DropdownMenuRadioItem>
            ),
          )}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
