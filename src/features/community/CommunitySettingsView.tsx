"use client";

// アカウント dialog のタブ内で使う設定ビュー。
// 中身は CommunitySettingsSections を使う。見出し（タブ）は親が持つ。
import {
  type CommunitySettingsInitial,
  type CommunitySettingsSection,
  CommunitySettingsSections,
} from "./CommunitySettingsSections";

export function CommunitySettingsView({
  initial,
  section,
}: {
  initial?: CommunitySettingsInitial;
  section: CommunitySettingsSection;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col text-sm font-sans">
      <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-4">
        <CommunitySettingsSections initial={initial} section={section} />
      </div>
    </div>
  );
}
