"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { resortLinkChipClassName } from "@/features/resort-links/ResortLinksTab";
import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import {
  dismissTopNotice,
  SwipeUpToDismiss,
  showTopNotice,
} from "@/shared/components/TopNotice";
import type { FacilityLinkTarget } from "../facilityLinks";

/** 雪マジ・EV充電のチップと同じ丸い形。押せる色（青）にする */
const CHIP_CLASS =
  "inline-flex h-5 shrink-0 items-center gap-0.5 rounded-full border border-blue-200 bg-blue-50 pl-1.5 pr-1 text-xs font-semibold whitespace-nowrap text-blue-700 transition-colors hover:bg-blue-100 hover:no-underline active:bg-blue-200";

/**
 * 絞り込みで選んだ施設のページへ飛ぶチップ。詳細の見出しで、雪マジ・EV充電のチップに続けて出す。
 * 公式のページは別タブで開き、ページが無いもの（ライブカメラ・ページ未取得）は詳細のタブを開く。
 */
export function FacilityLinkChips({
  targets,
  onOpenTab,
}: {
  targets: readonly FacilityLinkTarget[];
  onOpenTab: (tab: FacilityLinkTarget["tab"]) => void;
}) {
  if (targets.length === 0) return null;
  return (
    // 1つずつ見出しの行の折り返しに乗せ、幅が足りなければチップ単位で次の行へ送る
    <span className="contents">
      {targets.map(target =>
        target.url ? (
          <ExternalLinkComponent
            key={target.key}
            href={target.url}
            className={CHIP_CLASS}
            iconClassName="size-3 shrink-0"
          >
            {target.label}
          </ExternalLinkComponent>
        ) : (
          <button
            key={target.key}
            type="button"
            className={CHIP_CLASS}
            onClick={() => onOpenTab(target.tab)}
          >
            {target.label}
            <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
          </button>
        ),
      )}
    </span>
  );
}

const FACILITY_NOTICE_ID = "facility-links";

/**
 * 施設で絞り込んだままスキー場を開いたとき、その施設の公式ページを上から知らせる（トースト）。
 * スキー場を開くたびに1回。公式のページが分かるものだけを出す（ライブカメラはカメラのタブがある）。
 */
export function useFacilityLinkNotice(
  resortId: string | null,
  /** ページを読み込み中は null（届くまで出さない） */
  targets: readonly FacilityLinkTarget[] | null,
) {
  const noticedResortRef = useRef<string | null>(null);
  const ready = targets !== null;
  const links = (targets ?? []).filter(target => target.url);
  const linksKey = links
    .map(target => `${target.id}\n${target.url}`)
    .join("\n");
  const latestLinks = useRef(links);
  latestLinks.current = links;
  useEffect(() => {
    if (!resortId) {
      noticedResortRef.current = null;
      dismissTopNotice(FACILITY_NOTICE_ID);
      return;
    }
    if (noticedResortRef.current === resortId) return;
    // 別のスキー場へ移ったら、前のスキー場のお知らせは取り下げる
    dismissTopNotice(FACILITY_NOTICE_ID);
    if (!ready || !linksKey) return;
    const timer = window.setTimeout(() => {
      noticedResortRef.current = resortId;
      showTopNotice({
        id: FACILITY_NOTICE_ID,
        content: <FacilityNotice links={latestLinks.current} />,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [resortId, ready, linksKey]);
}

/** 「公式ページ」と、リンクのタブと同じ形のボタンを並べる */
function FacilityNotice({ links }: { links: readonly FacilityLinkTarget[] }) {
  return (
    <SwipeUpToDismiss
      id={FACILITY_NOTICE_ID}
      className="flex min-w-0 items-center gap-2"
    >
      {wasSwiped => (
        <>
          <span className="shrink-0 text-sm font-semibold text-foreground">
            公式ページ
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            {links.map(link => (
              <ExternalLinkComponent
                key={link.key}
                href={link.url ?? undefined}
                onClick={event => {
                  // 払って消したときに、指を離した先のリンクが開かないようにする
                  if (wasSwiped()) event.preventDefault();
                }}
                className={resortLinkChipClassName}
              >
                {link.label}
              </ExternalLinkComponent>
            ))}
          </span>
        </>
      )}
    </SwipeUpToDismiss>
  );
}
