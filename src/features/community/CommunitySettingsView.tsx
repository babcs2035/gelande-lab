"use client";

import {
  type CommunitySettingsInitial,
  type CommunitySettingsSection,
  CommunitySettingsSections,
} from "./CommunitySettingsSections";
import type { CommunityAccount } from "./contract";

/** アカウントモーダルのタブ内で，設定セクションをスクロール表示する． */
export function CommunitySettingsView({
  initial,
  section,
  email,
  onAccountChange,
}: {
  initial?: CommunitySettingsInitial;
  section: CommunitySettingsSection;
  email?: string | null;
  onAccountChange?: (account: CommunityAccount) => void;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col text-sm font-sans">
      <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-4">
        <CommunitySettingsSections
          initial={initial}
          section={section}
          email={email}
          onAccountChange={onAccountChange}
        />
      </div>
    </div>
  );
}
