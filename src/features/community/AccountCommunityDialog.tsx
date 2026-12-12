"use client";

// アカウント設定の Dialog。単独ページ（/rusutsu/account/...）と
// ホームのアカウントボタン（FavoritesProvider）の両方で使う。
// 中身は AccountCommunityBody。現地レポートはグローバルの
// DayReportsModal で開くため、Dialog 側はラッパーのみ。
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  AccountCommunityBody,
  type AccountCommunityView,
} from "./AccountCommunityBody";
import type { CommunitySettingsView } from "./CommunitySettingsView";
import type { CommunityAccount } from "./contract";
import type { MyPostsView } from "./MyPostsView";

export function AccountCommunityDialog({
  open = true,
  initialView,
  initialPosts,
  initialSettings,
  onClose,
  showSkiTracks = false,
  email,
  onAccountChange,
  onLogout,
}: {
  /** 制御用。単独ページ版は常に開く（既定 true）。閉じアニメーションを
   *  走らせるため、ホーム版はアンマウントせず open で開閉する */
  open?: boolean;
  initialView: AccountCommunityView;
  initialPosts?: Parameters<typeof MyPostsView>[0]["initial"];
  initialSettings?: Parameters<typeof CommunitySettingsView>[0]["initial"];
  onClose: () => void;
  /** ホームのアカウントメニュー版：SkiTracks タブを出す */
  showSkiTracks?: boolean;
  /** ホームのアカウントタブに表示する本人のメールアドレス． */
  email?: string | null;
  onAccountChange?: (account: CommunityAccount) => void;
  /** ホームのアカウントメニュー版：ログアウトボタン */
  onLogout?: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        overlayClassName="z-[999]"
        className="z-[1000] flex h-[min(48rem,calc(100dvh-2rem))] max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden rounded-lg border border-gray-200 bg-white p-0 text-sm font-sans sm:max-w-2xl"
      >
        <DialogTitle className="sr-only">アカウント設定</DialogTitle>
        <AccountCommunityBody
          initialView={initialView}
          initialPosts={initialPosts}
          initialSettings={initialSettings}
          onClose={onClose}
          showSkiTracks={showSkiTracks}
          email={email}
          onAccountChange={onAccountChange}
          onLogout={onLogout}
        />
      </DialogContent>
    </Dialog>
  );
}
