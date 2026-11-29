"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { LoadingSpinner } from "@/shared/components/LoadingSpinner";
import { PanelHeader } from "@/shared/components/PanelHeader";
import { UnderlineTabs } from "@/shared/components/UnderlineTabs";
import { getAccountDayReports } from "@/shared/queries/community";
import { CommunitySettingsView } from "./CommunitySettingsView";
import type { OwnPost } from "./contract";
import { DayReportsView } from "./DayReportsView";
import { MyPostsView } from "./MyPostsView";

type DayResult = Awaited<ReturnType<typeof getAccountDayReports>>;

export function AccountCommunityDialog({
  initialView,
  initialPosts,
  initialSettings,
  onClose,
  suspended = false,
  onEdit,
  editedPost,
}: {
  initialView: "posts" | "settings";
  initialPosts?: Parameters<typeof MyPostsView>[0]["initial"];
  initialSettings?: Parameters<typeof CommunitySettingsView>[0]["initial"];
  onClose: () => void;
  /** 編集中は隠す。中身は残し、戻ったとき一覧とスクロール位置をそのまま出す */
  suspended?: boolean;
  onEdit?: (post: OwnPost) => void;
  editedPost?: { id: string; token: number } | null;
}) {
  const [view, setView] = useState(initialView);
  const [postsOpened, setPostsOpened] = useState(initialView === "posts");
  const [day, setDay] = useState<{
    authorId: string;
    observedOn: string;
  } | null>(null);
  const [result, setResult] = useState<DayResult | null>(null);
  const request = useRef(0);
  // 隠すと一覧のスクロール位置が失われるので、編集へ移る前に覚えて戻す
  const postsRef = useRef<HTMLDivElement>(null);
  const savedScroll = useRef<number | null>(null);
  const scroller = useCallback(
    () =>
      postsRef.current?.querySelector<HTMLElement>(".overflow-y-auto") ?? null,
    [],
  );
  useLayoutEffect(() => {
    if (suspended || savedScroll.current === null) return;
    const top = savedScroll.current;
    savedScroll.current = null;
    // 表示が戻るのを待ってから戻す
    requestAnimationFrame(() => {
      const element = scroller();
      if (element) element.scrollTop = top;
    });
  }, [suspended, scroller]);
  const closeDay = () => {
    ++request.current;
    setDay(null);
    setResult(null);
  };
  const loadDay = async (authorId: string, observedOn: string) => {
    const current = ++request.current;
    setDay({ authorId, observedOn });
    setResult(null);
    const loaded = await getAccountDayReports(authorId, observedOn).catch(
      (): DayResult => ({
        ok: false,
        error: "地図を読み込めませんでした。もう一度お試しください。",
      }),
    );
    if (request.current === current) setResult(loaded);
  };
  return (
    <Dialog
      open={!suspended}
      onOpenChange={open => {
        if (open) return;
        if (day) closeDay();
        else onClose();
      }}
    >
      <DialogContent
        keepMounted
        showCloseButton={false}
        overlayClassName="z-[999]"
        className={cn(
          "z-[1000] flex h-[min(48rem,calc(100dvh-2rem))] max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden rounded-lg border border-gray-200 bg-white p-0 text-sm font-sans sm:max-w-2xl",
          day && "h-[calc(100dvh-2rem)]",
        )}
      >
        <DialogTitle className="sr-only">
          {day ? "現地レポート" : "アカウント"}
        </DialogTitle>
        {/* 現地レポート（地図）は別画面なので、タブは出さず個別見出しで戻す */}
        {day ? (
          <div className="flex h-full min-h-0 flex-col">
            {result?.ok ? (
              <DayReportsView
                data={result.data}
                maps={result.maps}
                onClose={closeDay}
              />
            ) : (
              <>
                <PanelHeader title="現地レポート" onClose={closeDay} />
                {result ? (
                  <div className="space-y-3 p-4">
                    <p role="alert" className="text-sm text-red-700">
                      {result.error}
                    </p>
                    <Button
                      variant="outline"
                      onClick={() => void loadDay(day.authorId, day.observedOn)}
                    >
                      再試行
                    </Button>
                  </div>
                ) : (
                  <LoadingSpinner className="flex-1" text="地図を読み込み中…" />
                )}
              </>
            )}
          </div>
        ) : (
          <div className="flex h-full min-h-0 flex-col">
            <PanelHeader title="アカウント" onClose={onClose} />
            <UnderlineTabs
              tabs={["自分の投稿", "設定"]}
              activeTab={view === "posts" ? "自分の投稿" : "設定"}
              onTabChange={tab => {
                const next = tab === "設定" ? "settings" : "posts";
                setView(next);
                if (next === "posts") setPostsOpened(true);
              }}
              compact
              fit
            />
            {/* 地図・設定から戻るときも一覧とスクロール位置を保つ */}
            {view === "posts" ? (
              <div
                ref={postsRef}
                className={cn("min-h-0 flex-1", !postsOpened && "hidden")}
              >
                <MyPostsView
                  initial={initialPosts}
                  onEdit={
                    onEdit &&
                    (post => {
                      savedScroll.current = scroller()?.scrollTop ?? null;
                      onEdit(post);
                    })
                  }
                  editedPost={editedPost}
                  onViewDay={(authorId, observedOn) =>
                    void loadDay(authorId, observedOn)
                  }
                />
              </div>
            ) : (
              <div className="min-h-0 flex-1">
                <CommunitySettingsView initial={initialSettings} />
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
