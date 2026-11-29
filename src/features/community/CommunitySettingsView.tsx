"use client";

// 単独ページ（/account/community）の設定ビュー。
// 中身は CommunitySettingsSections を使い、見出しだけここで足す。
import { Button } from "@/components/ui/button";
import { PanelHeader } from "@/shared/components/PanelHeader";
import {
  type CommunitySettingsInitial,
  CommunitySettingsSections,
} from "./CommunitySettingsSections";

export function CommunitySettingsView({
  onClose,
  onPosts,
  initial,
}: {
  onClose: () => void;
  onPosts: () => void;
  initial?: CommunitySettingsInitial;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col text-sm font-sans">
      <PanelHeader
        title="設定"
        onClose={onClose}
        actions={
          <Button
            type="button"
            variant="outline"
            className="h-8 font-semibold text-sm"
            onClick={onPosts}
          >
            自分の投稿
          </Button>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-4">
        <CommunitySettingsSections initial={initial} />
      </div>
    </div>
  );
}
