import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import type { LiftTicketSourceQuote } from "../types";
import type { PriceReference } from "../utils/priceTable";
import { withSourceQuote } from "../utils/sourceQuote";

/**
 * 料金の出典リンク。営業状況など他の画面と同じく、青い枠の「出典」で
 * 公式ページへ飛ばす。
 */
export const SourceLinks = ({
  numbers,
  references,
  quotes,
  single = false,
  className,
  compact = false,
}: {
  numbers: number[];
  references: PriceReference[];
  /** 出典番号 → 料金の記載場所。あればリンク先でその文言をハイライトする */
  quotes?: Record<number, LiftTicketSourceQuote>;
  /** 料金1つにつき出典は1つだけ出す。記載場所が分かる出典を優先する */
  single?: boolean;
  className?: string;
  /** 小さい文字の行に添えるとき。周りの文字より大きく見せない */
  compact?: boolean;
}) => {
  const shown = numbers
    .map(number => references.find(reference => reference.number === number))
    .filter((reference): reference is PriceReference => Boolean(reference));
  if (shown.length === 0) return null;
  const links = single
    ? [shown.find(reference => quotes?.[reference.number]) ?? shown[0]]
    : shown;

  return (
    <span className={cn("inline-flex flex-wrap gap-1", className)}>
      {links.map(reference => (
        <LinkChip
          key={reference.number}
          href={withSourceQuote(reference.url, quotes?.[reference.number])}
          tooltip={reference.url}
          aria-label={reference.title ? `出典: ${reference.title}` : "出典"}
          compact={compact}
        >
          出典
        </LinkChip>
      ))}
    </span>
  );
};

/**
 * リンク集のチップと同じ見た目の外部リンクチップ。
 * 「出典」はニュートラル（テーマ変数）、「購入」は買う操作だと分かる濃い青。
 * 文字は折り返さない。tooltip は ExternalLinkComponent が shadcn Tooltip で出す。
 */
export const LinkChip = ({
  href,
  children,
  tone = "source",
  compact = false,
  className,
  ...props
}: {
  href: string;
  children: ReactNode;
  tone?: "source" | "purchase";
  /** 小さい文字の行に添えるとき。周りの文字より大きく見せない */
  compact?: boolean;
  className?: string;
  /** 表示先などの補足。shadcn Tooltip で出す（ネイティブ title は使わない） */
  tooltip?: ReactNode;
  "aria-label"?: string;
}) => (
  <ExternalLinkComponent
    href={href}
    className={cn(
      "inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-semibold leading-4 transition-colors duration-150",
      tone === "purchase"
        ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700"
        : "border-border bg-background text-primary hover:bg-muted hover:no-underline",
      compact && "px-1.5 py-1",
      className,
    )}
    {...props}
  >
    <span className="min-w-0 truncate">{children}</span>
  </ExternalLinkComponent>
);
