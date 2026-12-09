import assert from "node:assert/strict";
import test from "node:test";
import { buildSourceAccountIndex, sourceAccountKey } from "./sourceAccount";

test("XとInstagramはアカウント名，それ以外はホスト名を鍵にする", () => {
  assert.equal(
    sourceAccountKey("https://x.com/Happo_One/status/123?s=20"),
    "x:happo_one",
  );
  assert.equal(
    sourceAccountKey("https://twitter.com/happo_one"),
    "x:happo_one",
  );
  assert.equal(
    sourceAccountKey("https://www.instagram.com/rusutsu_resort/"),
    "instagram:rusutsu_resort",
  );
  assert.equal(
    sourceAccountKey("https://www.happo-one.jp/news/40097/"),
    "site:happo-one.jp",
  );
});

test("アカウント名の無いSNSのURLと，URLでない文字は鍵にしない", () => {
  assert.equal(sourceAccountKey("https://www.instagram.com/p/ABC123/"), null);
  assert.equal(sourceAccountKey("https://x.com/i/status/123"), null);
  assert.equal(sourceAccountKey("八方尾根 休止"), null);
  assert.equal(sourceAccountKey("javascript:alert(1)"), null);
});

test("複数のスキー場が持つ鍵では決めない", () => {
  const index = buildSourceAccountIndex([
    { id: "kagura", sourceKeys: ["site:princehotels.co.jp", "x:kagura"] },
    { id: "naeba", sourceKeys: ["site:princehotels.co.jp", "x:naeba"] },
  ]);
  assert.equal(index.get("x:kagura"), "kagura");
  assert.equal(index.get("site:princehotels.co.jp"), undefined);
});
