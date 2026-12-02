"use client";

// タブ付きアカウント設定の本体。見出し（PanelHeader）とタブ・中身を持つ。
// 右メニュー（デスクトップ）／全画面（モバイル）と単独ページの Dialog
// （AccountCommunityDialog）の両方で同じ中身を使う。
// 現地レポートはグローバルの DayReportsModal で開き、投稿編集は詳細の
// 投稿画面へ移す（戻ってきたら COMPOSER_RETURN_EVENT でこのビューを再開する）。
import { UserRound } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SkiTracksHistory } from "@/features/ski-tracks/SkiTracksHistory";
import { PanelHeader } from "@/shared/components/PanelHeader";
import { UnderlineTabs } from "@/shared/components/UnderlineTabs";
import { CommunitySettingsView } from "./CommunitySettingsView";
import { openResortComposer } from "./composerEvents";
import { useDayReportsModal } from "./dayReportsModalContext";
import { MyPostsView } from "./MyPostsView";

/** 「posts」は投稿一覧，「skiTracks」は滑走履歴，残りは設定項目（タブ） */
export type AccountCommunityView =
  | "posts"
  | "profile"
  | "notifications"
  | "skiTracks";

/**
 * タブ表示順。アカウントタブは公開名とアカウント削除を含む。
 * SkiTracks はホームのアカウントメニュー版のみ出す。
 */
const ACCOUNT_TABS: Array<{ label: string; view: AccountCommunityView }> = [
  { label: "アカウント", view: "profile" },
  { label: "自分の投稿", view: "posts" },
  { label: "通知", view: "notifications" },
  { label: "SkiTracks", view: "skiTracks" },
];

export function AccountCommunityBody({
  initialView,
  initialPosts,
  initialSettings,
  onClose,
  showSkiTracks = false,
  user,
  onLogout,
}: {
  initialView: AccountCommunityView;
  initialPosts?: Parameters<typeof MyPostsView>[0]["initial"];
  initialSettings?: Parameters<typeof CommunitySettingsView>[0]["initial"];
  onClose: () => void;
  /** 右メニュー版：SkiTracks タブを出す */
  showSkiTracks?: boolean;
  /** 右メニュー版：ユーザー情報ブロック（名前・メールアドレス・アバター） */
  user?: {
    name: string | null;
    email: string | null;
    image: string | null;
  } | null;
  /** 右メニュー版：ログアウトボタン */
  onLogout?: () => void;
}) {
  const openDayReports = useDayReportsModal();
  const tabs = showSkiTracks
    ? ACCOUNT_TABS
    : ACCOUNT_TABS.filter(tab => tab.view !== "skiTracks");
  const [view, setView] = useState<AccountCommunityView>(
    // SkiTracks タブを出さない単独ページ版では投稿一覧へ落とす
    initialView === "skiTracks" && !showSkiTracks ? "posts" : initialView,
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader title="アカウント設定" onClose={onClose} />
      {user && (
        <div className="flex shrink-0 items-center gap-2.5 px-4 pt-2.5 pb-1">
          {user.image ? (
            // biome-ignore lint/performance/noImgElement: authenticated external avatar
            <img
              src={user.image}
              alt=""
              referrerPolicy="no-referrer"
              className="size-8 shrink-0 rounded-full"
            />
          ) : (
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500">
              <UserRound size={18} />
            </span>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold break-words">{user.name}</p>
            {user.email && (
              <p className="text-xs break-words text-gray-500">{user.email}</p>
            )}
          </div>
        </div>
      )}
      <UnderlineTabs
        tabs={tabs.map(tab => tab.label)}
        activeTab={tabs.find(tab => tab.view === view)?.label ?? "自分の投稿"}
        onTabChange={label => {
          const next = tabs.find(tab => tab.label === label)?.view;
          if (next) setView(next);
        }}
        compact
        fit
      />
      <div className="min-h-0 flex-1">
        {view === "posts" ? (
          <MyPostsView
            initial={initialPosts}
            onEdit={post => {
              // このビューを閉じて詳細の投稿画面へ。戻ったらイベントで再開する
              onClose();
              openResortComposer({
                resortId: post.resortId,
                postId: post.id,
                returnTo: "account-posts",
              });
            }}
            onViewDay={(authorId, observedOn) =>
              openDayReports({ authorId, observedOn })
            }
          />
        ) : view === "skiTracks" ? (
          // SkiTracksHistory 自体はスクロールを持たないため外側で巻く
          <div className="h-full overflow-y-auto p-3 md:p-4">
            <SkiTracksHistory />
          </div>
        ) : (
          <CommunitySettingsView initial={initialSettings} section={view} />
        )}
      </div>
      {onLogout && (
        <div className="shrink-0 border-t border-gray-200 p-3">
          <Button
            variant="outline"
            className="h-10 w-full text-sm font-semibold text-red-700"
            onClick={onLogout}
          >
            ログアウト
          </Button>
        </div>
      )}
    </div>
  );
}
