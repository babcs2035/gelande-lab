"use client";

// 単独ページ（/rusutsu/account/...）用のアカウント設定 Dialog。
// 中身は AccountCommunityBody。現地レポートはグローバルの
// DayReportsModal で開くため、Dialog 側はラッパーのみ。
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  AccountCommunityBody,
  type AccountCommunityView,
} from "./AccountCommunityBody";
import type { CommunitySettingsView } from "./CommunitySettingsView";
import type { MyPostsView } from "./MyPostsView";

export function AccountCommunityDialog({
  initialView,
  initialPosts,
  initialSettings,
  onClose,
}: {
  initialView: AccountCommunityView;
  initialPosts?: Parameters<typeof MyPostsView>[0]["initial"];
  initialSettings?: Parameters<typeof CommunitySettingsView>[0]["initial"];
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        overlayClassName="z-[999]"
        className="z-[1000] flex h-[min(48rem,calc(100dvh-2rem))] max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden rounded-lg border border-gray-200 bg-white p-0 text-sm font-sans sm:max-w-2xl"
      >
        <DialogTitle className="sr-only">アカウント</DialogTitle>
        <AccountCommunityBody
          initialView={initialView}
          initialPosts={initialPosts}
          initialSettings={initialSettings}
          onClose={onClose}
        />
      </DialogContent>
    </Dialog>
  );
}
