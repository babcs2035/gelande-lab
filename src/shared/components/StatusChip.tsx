import { Circle, Minus, Triangle, X } from "lucide-react";
import { cn } from "@/lib/utils";

/** 一覧の ○△× と同じ記号・同じ色。営業状況だけ塗りで目立たせる */
export type StatusChipSymbol = "○" | "△" | "×";

const STATUS_STYLE = {
  "○": {
    Icon: Circle,
    className: "border-emerald-300 bg-emerald-50 text-emerald-800",
  },
  "△": {
    Icon: Triangle,
    className: "border-amber-300 bg-amber-50 text-amber-900",
  },
  "×": { Icon: X, className: "border-slate-300 bg-slate-100 text-slate-700" },
};
const UNKNOWN_STATUS_STYLE = {
  Icon: Minus,
  className: "border-slate-200 bg-white text-slate-500",
};

/** コース・リフトの状況の札。コース詳細の見出しと投稿で同じ見た目にする。 */
export function StatusChip({
  symbol,
  text,
  className,
}: {
  symbol: StatusChipSymbol | null;
  text: string;
  className?: string;
}) {
  const style = symbol ? STATUS_STYLE[symbol] : UNKNOWN_STATUS_STYLE;
  return (
    <span
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-sm font-bold whitespace-nowrap",
        style.className,
        className,
      )}
    >
      <style.Icon aria-hidden="true" className="size-4" strokeWidth={3} />
      {text}
    </span>
  );
}
