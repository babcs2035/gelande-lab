"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isDayInPeriod, type OperatingPeriodRange } from "./model";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"] as const;

const pad = (value: number) => String(value).padStart(2, "0");
const dayOf = (year: number, month: number, date: number) =>
  `${year}-${pad(month)}-${pad(date)}`;

/** その月の日付を、日曜始まりの週ごとに並べる。月の外は null */
const weeksOf = (year: number, month: number): Array<Array<string | null>> => {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: Array<string | null> = [
    ...Array.from({ length: first }, () => null),
    ...Array.from({ length: days }, (_, index) =>
      dayOf(year, month, index + 1),
    ),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) =>
    cells.slice(week * 7, week * 7 + 7),
  );
};

/**
 * 営業する期間を日付で選ぶカレンダー。
 * 始まりの日を押し、続けて終わりの日を押すと1つの期間になる（同じ日を2回押すと1日だけ）。
 * 始まりの日を押したあと、下のボタンで「この日から（終わりは未定）」「この日まで」にもできる。
 */
export function OperatingPeriodCalendar({
  periods,
  today,
  onAdd,
}: {
  periods: readonly OperatingPeriodRange[];
  today: string;
  onAdd: (period: OperatingPeriodRange) => void;
}) {
  const [month, setMonth] = useState(() => ({
    year: Number(today.slice(0, 4)),
    month: Number(today.slice(5, 7)),
  }));
  /** 1回目に押した日。2回目に押した日とで期間を作る */
  const [anchor, setAnchor] = useState<string | null>(null);

  const moveMonth = (delta: number) =>
    setMonth(current => {
      const next = new Date(
        Date.UTC(current.year, current.month - 1 + delta, 1),
      );
      return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1 };
    });
  const add = (period: OperatingPeriodRange) => {
    onAdd(period);
    setAnchor(null);
  };
  const pressDay = (day: string) => {
    if (anchor === null) {
      setAnchor(day);
      return;
    }
    add(
      anchor <= day
        ? { startDate: anchor, endDate: day }
        : { startDate: day, endDate: anchor },
    );
  };

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-2">
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="前の月"
          onClick={() => moveMonth(-1)}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <p className="flex-1 text-center text-sm font-bold tabular-nums text-gray-900">
          {month.year}年{month.month}月
        </p>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="次の月"
          onClick={() => moveMonth(1)}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
      <div className="mt-1 grid grid-cols-7 text-center text-xs font-semibold text-gray-500">
        {WEEKDAYS.map(weekday => (
          <span key={weekday} className="py-1">
            {weekday}
          </span>
        ))}
      </div>
      {weeksOf(month.year, month.month).map(week => (
        <div
          key={week.find(Boolean) ?? "empty"}
          className="grid grid-cols-7 gap-y-0.5"
        >
          {week.map((day, index) => {
            if (day === null)
              // biome-ignore lint/suspicious/noArrayIndexKey: 月の外の空きマスは位置でしか区別できない
              return <span key={`blank-${index}`} />;
            const isOpen = periods.some(period => isDayInPeriod(period, day));
            const isAnchor = day === anchor;
            return (
              <button
                key={day}
                type="button"
                aria-pressed={isAnchor}
                aria-label={`${Number(day.slice(5, 7))}月${Number(day.slice(8))}日${isOpen ? "（営業）" : ""}`}
                onClick={() => pressDay(day)}
                className={cn(
                  "h-9 cursor-pointer text-sm tabular-nums transition-colors",
                  isOpen
                    ? "bg-blue-600 font-bold text-white hover:bg-blue-700"
                    : "rounded-md text-gray-800 hover:bg-gray-100",
                  isAnchor && "rounded-md ring-2 ring-amber-500 ring-inset",
                  day === today && !isOpen && "font-bold text-blue-700",
                )}
              >
                {Number(day.slice(8))}
              </button>
            );
          })}
        </div>
      ))}
      {anchor !== null && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => add({ startDate: anchor, endDate: null })}
          >
            {Number(anchor.slice(5, 7))}/{Number(anchor.slice(8))} から営業
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => add({ startDate: null, endDate: anchor })}
          >
            {Number(anchor.slice(5, 7))}/{Number(anchor.slice(8))} まで営業
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-auto text-muted-foreground"
            onClick={() => setAnchor(null)}
          >
            選び直す
          </Button>
        </div>
      )}
    </div>
  );
}
