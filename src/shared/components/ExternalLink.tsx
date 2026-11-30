"use client";

import { ExternalLink } from "lucide-react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/**
 * 外部サイトへのリンク。`target="_blank" rel="noopener noreferrer"` を自動付与。
 *
 * 外部リンクアイコンを共通表示し，CSS からリンク色を統一できる属性を付ける。
 * 補足説明（表示先など）は `tooltip` で渡す。ネイティブ title の代わりに
 * アプリ共通の shadcn Tooltip（暗色・角丸・即表示）で出し、見た目を統一する。
 * `tooltip` が未定義のときはリンク先 URL を表示する（全外部リンクで
 * tooltip の挙動を揃えるため）。
 */
export const ExternalLinkComponent = ({
  children,
  className = "",
  iconClassName = "size-3.5 shrink-0",
  tooltip,
  title,
  href,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  iconClassName?: string;
  /** 補足説明（表示先など）。shadcn Tooltip で表示される。未定義ならリンク先 URL */
  tooltip?: ReactNode;
}) => {
  // 全外部リンクを shadcn Tooltip に統一する。補足説明がなければリンク先 URL。
  // ネイティブ title は shadcn Tooltip と二重表示になるため付与しない。
  const tooltipContent = tooltip ?? title ?? href;
  const anchor = (
    <a
      target="_blank"
      rel="noopener noreferrer"
      data-external-link="true"
      className={cn("inline-flex items-center gap-1", className)}
      href={href}
      {...props}
    >
      {children}
      <ExternalLink className={iconClassName} aria-hidden="true" />
    </a>
  );
  if (!tooltipContent) return anchor;
  return (
    <TooltipProvider delay={0}>
      <Tooltip>
        <TooltipTrigger render={anchor} />
        <TooltipContent className="break-words">
          {tooltipContent}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};
