import assert from "node:assert/strict";
import test from "node:test";
import { uniqueXHandles, xHandleFromUrl, xTimelineUrl } from "./xTimelineUrl";

test("プロフィール URL からユーザー名だけを取り出す", () => {
  assert.equal(xHandleFromUrl("https://x.com/hakuba_happo"), "hakuba_happo");
  assert.equal(
    xHandleFromUrl("https://x.com/minami_furano?s=11"),
    "minami_furano",
  );
  assert.equal(xHandleFromUrl("https://twitter.com/Naebanow/"), "Naebanow");
  assert.equal(xHandleFromUrl("https://www.x.com/@GALA_yuzawa"), "GALA_yuzawa");
});

test("アカウントではない URL は除く", () => {
  assert.equal(xHandleFromUrl("https://x.com/search?q=ski"), null);
  assert.equal(xHandleFromUrl("https://x.com/i/lists/123"), null);
  assert.equal(xHandleFromUrl("https://www.instagram.com/rusutsu"), null);
  assert.equal(xHandleFromUrl("not a url"), null);
});

test("同じアカウントは大文字小文字が違っても 1 つにまとめる", () => {
  assert.deepEqual(
    uniqueXHandles([
      "https://x.com/shigaofficial",
      "https://x.com/okushigakogen",
      "https://x.com/ShigaOfficial?s=11",
    ]),
    ["shigaofficial", "okushigakogen"],
  );
});

test("複数アカウントを OR でつなぎ、返信を除いて最新順で開く", () => {
  const url = new URL(xTimelineUrl(["hakuba_happo", "goryu_official"]) ?? "");
  assert.equal(url.origin + url.pathname, "https://x.com/search");
  assert.equal(
    url.searchParams.get("q"),
    "(from:hakuba_happo OR from:goryu_official) -filter:replies",
  );
  assert.equal(url.searchParams.get("f"), "live");
  assert.equal(xTimelineUrl([]), null);
});
