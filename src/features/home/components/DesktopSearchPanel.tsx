"use client";

import { Search, X } from "lucide-react";
import { useSession } from "next-auth/react";
import { type ReactNode, useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AccountCommunityBody } from "@/features/community/AccountCommunityBody";
import { AccountButton } from "@/features/favorites/AccountButton";
import { useFavorites } from "@/features/favorites/FavoritesProvider";
import type { Filters } from "@/features/filters/types";
import { DEFAULT_LIFT_TICKET_SEARCH_INPUT } from "@/features/lift-ticket/utils/calculateLiftTicket";
import { cn } from "@/lib/utils";
import { PanelResizeHandle } from "@/shared/components/PanelResizeHandle";
import type { MapSkiResort } from "@/types/skiResorts";
import type { ListLiftTicketResults } from "../hooks/useListLiftTicketResults";
import type { ResortSortControls } from "../hooks/useResortSort";
import { SavedCompareButton } from "./SavedCompareButton";
import { SearchConditionBar } from "./SearchConditionBar";
import { SkiResortList } from "./SkiResortList";

// 検索パネル（右メニュー）の幅を localStorage に保存するキー。
// 詳細パネル（rusutsu.detailPanelWidth.v1）と別に管理する。
const SEARCH_PANEL_WIDTH_KEY = "rusutsu.searchPanelWidth.v1";

type Props = {
  /** デスクトップのサイドパネルレイアウト（md 以上）。スマホでは全画面ビュー側が担当するため */
  isDesktopLayout: boolean;
  showAccount?: boolean;
  filters: Filters;
  resorts: MapSkiResort[];
  filteredResorts: MapSkiResort[];
  sortControls: ResortSortControls;
  selectedCompareIdSet: Set<string>;
  liftTicketResults: ListLiftTicketResults;
  priceLabel: string;
  /** パネルの下端に浮かせる操作（「N件を比較」） */
  floatingActions?: ReactNode;
  onFilterChange: (filters: Filters) => void;
  onKeyboardInputBlur: () => void;
  onKeyboardInputFocus: () => void;
  onCompareFavorites: () => void;
  onSearch: () => void;
  onSelectResort: (id: string) => void;
  onToggleCompare: (id: string, selected: boolean) => void;
  onHoverResortChange: (id: string | null) => void;
};

export const DesktopSearchPanel = ({
  isDesktopLayout,
  showAccount = true,
  filters,
  resorts,
  filteredResorts,
  sortControls,
  selectedCompareIdSet,
  liftTicketResults,
  priceLabel,
  floatingActions,
  onFilterChange,
  onKeyboardInputBlur,
  onKeyboardInputFocus,
  onCompareFavorites,
  onSearch,
  onSelectResort,
  onToggleCompare,
  onHoverResortChange,
}: Props) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const favorites = useFavorites();
  const { data: session } = useSession();
  // アカウントメニュー（タブ付きビュー）が開いていて、ログイン中のときだけ出す。
  // スマホでは全画面ビュー側が担当するため、デスクトップレイアウトのときだけマウントする。
  // ログアウトでセッションが消えても、provider 側で accountOpen が閉じる。
  const showAccountView = Boolean(
    isDesktopLayout && favorites?.accountOpen && session?.user,
  );

  // 右メニュー（検索パネル）の幅をドラッグで変えたとき、CSS 変数を更新し
  // localStorage に保存する。詳細パネルと同じ機構（リサイズはデスクトップのみ）。
  const handlePanelResize = useCallback((width: number) => {
    // 浮動小数点を整数に丸め、復元時の /^\d+$/ 検証に必ず通るようにする
    const rounded = Math.round(width);
    document.documentElement.style.setProperty(
      "--desktop-search-panel-width",
      `${rounded}px`,
    );
    try {
      window.localStorage.setItem(SEARCH_PANEL_WIDTH_KEY, String(rounded));
    } catch {
      // 保存できない環境（private mode 等）ではデフォルト幅のまま使う
    }
  }, []);
  // 初回マウント時に保存済み幅を復元する。未保存なら CSS 変数のデフォルト値を使う。
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(SEARCH_PANEL_WIDTH_KEY);
    } catch {
      stored = null;
    }
    if (stored !== null && /^\d+$/u.test(stored)) {
      document.documentElement.style.setProperty(
        "--desktop-search-panel-width",
        `${stored}px`,
      );
    }
  }, []);

  return (
    <div
      className={cn(
        "hidden md:block h-full w-[var(--desktop-search-panel-width)] flex-shrink-0 relative z-10",
        "border-l border-gray-200 bg-white",
        "shadow-[4px_0_20px_rgba(0,0,0,0.06)]",
      )}
    >
      {/* パネル左端（地図との境界）にリサイズハンドルを出す */}
      <PanelResizeHandle
        onResize={handlePanelResize}
        className="pointer-events-auto left-0 -translate-x-1/2"
      />
      <div className="flex h-full flex-col overflow-hidden">
        {showAccountView && favorites ? (
          // 検索・一覧の代わりにアカウントメニューを出す（状態は親が保持するため
          // 閉じても検索条件・リストはそのまま）
          <AccountCommunityBody
            initialView={favorites.accountView}
            onClose={favorites.closeAccount}
            showSkiTracks
            user={
              session?.user
                ? {
                    name: session.user.name ?? null,
                    email: session.user.email ?? null,
                  }
                : null
            }
            onLogout={favorites.logout}
          />
        ) : (
          <>
            {/* 名前の入力はその場で一覧と地図に反映する。Enter で地図を結果に寄せる */}
            <form
              className="flex shrink-0 items-center gap-2 px-4 pt-2.5 pb-2"
              onSubmit={event => {
                event.preventDefault();
                inputRef.current?.blur();
                onSearch();
              }}
            >
              <div className="relative h-10 min-w-0 flex-1 overflow-hidden rounded-full border border-gray-200 bg-white shadow-sm focus-within:border-blue-600">
                <Search
                  size={17}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
                />
                <Input
                  ref={inputRef}
                  aria-label="スキー場を検索"
                  type="text"
                  name="keyword"
                  autoComplete="off"
                  placeholder="スキー場を検索"
                  value={filters.keyword}
                  className={cn(
                    "h-10 w-full rounded-full border-0 bg-transparent pl-9 text-sm font-medium text-gray-800 shadow-none focus-visible:ring-0 md:text-sm",
                    filters.keyword ? "pr-9" : "pr-3",
                  )}
                  onChange={event =>
                    onFilterChange({ ...filters, keyword: event.target.value })
                  }
                  onFocus={onKeyboardInputFocus}
                  onBlur={onKeyboardInputBlur}
                />
                {filters.keyword && (
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label="検索キーワードをクリア"
                    className="absolute inset-y-0 right-1.5 my-auto h-7 w-7 min-w-7 rounded-full p-0 text-gray-600 shadow-none hover:bg-gray-50"
                    onClick={() => {
                      onFilterChange({ ...filters, keyword: "" });
                      inputRef.current?.focus();
                    }}
                  >
                    <X size={15} strokeWidth={2.5} />
                  </Button>
                )}
              </div>
              <SavedCompareButton onCompareFavorites={onCompareFavorites} />
              {showAccount && <AccountButton />}
            </form>
            <SearchConditionBar
              // 一覧の固定見出し（地方・都道府県）より前に出す
              className="z-40 shrink-0 px-4 pb-2"
              filters={filters}
              resorts={resorts}
              resultCount={filteredResorts.length}
              onFilterChange={onFilterChange}
              onCommit={onSearch}
            />
            <div
              data-ski-resort-list-scroll-container="true"
              className="flex-grow min-h-0"
            >
              <SkiResortList
                resorts={filteredResorts}
                sortControls={sortControls}
                liftTicketInput={
                  filters.liftTicket ?? DEFAULT_LIFT_TICKET_SEARCH_INPUT
                }
                onSelectResort={onSelectResort}
                selectedCompareIdSet={selectedCompareIdSet}
                onToggleCompare={onToggleCompare}
                onHoverResortChange={onHoverResortChange}
                showHeader={false}
                onLiftTicketInputChange={liftTicket =>
                  onFilterChange({ ...filters, liftTicket })
                }
                liftTicketResults={liftTicketResults}
                priceLabel={priceLabel}
                featureLines={{
                  yukiMagi: filters.yukiMagi,
                  evCharger: filters.evCharger,
                }}
              />
            </div>
            {floatingActions}
          </>
        )}
      </div>
    </div>
  );
};
