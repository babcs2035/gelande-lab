// 設定セクションの表示範囲を検証する。
// section を指定すると該当項目だけ（アカウント dialog のタブ用）、
// 省略すると全項目（アカウントメニュー用）を描画することを確かめる。
// Server Actions は server-only を引き込むため，テストでは no-op に置き換える。
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("@/features/community/actions", {
  exports: {
    deleteCommunityAccount: async () => ({ ok: true }),
    deleteCommunityAvatar: async () => ({ ok: true }),
    markNotificationsRead: async () => ({ ok: true }),
    saveCommunityProfile: async () => ({ ok: true }),
    saveCommunityAvatar: async () => ({ ok: true }),
    startCommunityLogin: async () => {},
  },
});

const { CommunitySettingsSections } = await import(
  "./CommunitySettingsSections"
);
type CommunitySettingsInitial = Parameters<
  typeof CommunitySettingsSections
>[0]["initial"];

// 読み込み中・エラー状態にならずに本描画へ進むための最小データ
const initial = [
  {
    ok: true,
    data: { nameMode: null, publicName: "匿名", googleName: null },
  },
  { ok: true, data: { notifications: [], unreadCount: 0 } },
] as unknown as CommunitySettingsInitial;

const render = (section?: "profile" | "notifications"): string =>
  renderToStaticMarkup(
    createElement(CommunitySettingsSections, {
      initial,
      section,
      email: "fixture@example.invalid",
    }),
  );

test("section を指定するとその項目だけを描画する（アカウント dialog のタブ用）", () => {
  // アカウントタブ（profile）は公開名とアカウント削除を含む
  const profile = render("profile");
  assert.match(
    profile,
    /<section[^>]*><h2[^>]*>Google アカウント情報<\/h2><p[^>]*>fixture@example\.invalid<\/p><\/section>/,
  );
  assert.match(profile, /写真を選ぶ/);
  assert.match(profile, /表示名/);
  assert.match(profile, /placeholder="匿名"/);
  assert.match(profile, /value="匿名"/);
  assert.match(profile, /maxLength="32"/i);
  assert.doesNotMatch(profile, /Googleアカウント名|type="radio"/);
  assert.match(profile, /コミュニティのデータを削除します/);
  assert.doesNotMatch(profile, /すべて既読/);

  const notifications = render("notifications");
  assert.doesNotMatch(notifications, /fixture@example\.invalid/);
  assert.doesNotMatch(notifications, /Google アカウント情報/);
  assert.match(notifications, /すべて既読/);
  assert.doesNotMatch(notifications, /表示名/);
  assert.doesNotMatch(notifications, /コミュニティのデータを削除します/);
});

test("section を省略すると全項目を描画する（アカウントメニュー用）", () => {
  const all = render();
  assert.match(all, /表示名/);
  assert.match(all, /すべて既読/);
  assert.match(all, /コミュニティのデータを削除します/);
});
