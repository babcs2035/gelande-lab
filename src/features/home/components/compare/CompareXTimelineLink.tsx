"use client";

import { ExternalLink } from "lucide-react";
import { useMemo } from "react";
import { TypeIcon } from "@/features/resort-links/ResortLinksTab";
import { useResortLinkGroups } from "@/features/resort-links/useResortLinkGroups";
import { cn } from "@/lib/utils";
import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import type { Resort } from "./types";
import { uniqueXHandles, xTimelineUrl } from "./xTimelineUrl";

const LABEL = "Xの最新投稿一覧";

/**
 * X の黒いボタン。リンク集の青いチップ（1 スキー場のリンク一覧）とは役割が違い、
 * 比較中の全スキー場に対して 1 つだけ置くので、X の色で目立たせる。
 * 幅は PC・スマホとも文字の長さ（横に伸ばさない）
 */
const BUTTON_CLASS =
  "flex h-8 items-center justify-center gap-1.5 rounded-md bg-gray-950 px-3 text-sm font-bold whitespace-nowrap text-white shadow-sm transition-colors hover:bg-gray-800 hover:no-underline";

/**
 * 比較中のスキー場の X アカウントを 1 本の検索にまとめ、新しい順で開く。
 * アカウントはリンク集と同じデータ（読んだ結果も共有）から取る。
 * 全スキー場を読み終えるまでは同じ形のまま押せない状態で出し、表示を跳ねさせない。
 */
export const CompareXTimelineLink = ({
  resorts,
  className,
}: {
  resorts: Resort[];
  className?: string;
}) => {
  const entries = useResortLinkGroups(resorts);
  const isLoading = entries.some(entry => entry.isLoading);
  const handles = useMemo(
    () =>
      uniqueXHandles(
        entries.flatMap(entry =>
          entry.groups.flatMap(group =>
            group.types.flatMap(type =>
              type.links
                .filter(link => link.type === "x")
                .map(link => link.url),
            ),
          ),
        ),
      ),
    [entries],
  );
  const href = xTimelineUrl(handles);

  if (isLoading)
    return (
      <span
        aria-disabled="true"
        className={cn(
          BUTTON_CLASS,
          "pointer-events-none opacity-50",
          className,
        )}
      >
        <TypeIcon type="x" onDark />
        <span className="truncate">{LABEL}</span>
        <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
      </span>
    );
  if (!href) return null;
  return (
    <ExternalLinkComponent
      href={href}
      tooltip={handles.map(handle => `@${handle}`).join("・")}
      aria-label={`比較中のスキー場の X（${handles.length}アカウント）の最新投稿を開く`}
      className={cn(BUTTON_CLASS, "text-white", className)}
    >
      <TypeIcon type="x" onDark />
      <span className="truncate">{LABEL}</span>
    </ExternalLinkComponent>
  );
};
