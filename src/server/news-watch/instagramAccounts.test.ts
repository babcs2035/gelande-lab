import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classifyInstagramError,
  instagramAccountsFromLinks,
  instagramUsagePercent,
  instagramUsernameOf,
  pickInstagramAccounts,
  readInstagramMedia,
} from "./instagramAccounts";

test("プロフィールのURLからユーザー名を取り出す", () => {
  assert.equal(
    instagramUsernameOf("https://www.instagram.com/Rusutsu.Resort/?hl=ja"),
    "rusutsu.resort",
  );
  assert.equal(
    instagramUsernameOf("https://instagram.com/happo_one"),
    "happo_one",
  );
  assert.equal(
    instagramUsernameOf("https://www.instagram.com/p/abc123/"),
    null,
  );
  assert.equal(instagramUsernameOf("https://example.com/rusutsu"), null);
  assert.equal(instagramUsernameOf("not a url"), null);
});

test("リンク文書から、公開中のスキー場の公式アカウントだけを作る", () => {
  const accounts = instagramAccountsFromLinks(
    {
      a: {
        instagramUrls: [
          { url: "https://www.instagram.com/shared/" },
          {
            url: "https://www.instagram.com/a_school/",
            description: "スクール",
          },
          { url: "https://www.instagram.com/a_official/", description: "公式" },
        ],
      },
      b: { instagramUrls: [{ url: "https://www.instagram.com/shared" }] },
      c: {
        instagramUrls: [
          { url: "https://www.instagram.com/town/", description: "幕別町公式" },
        ],
      },
      closed: { instagramUrls: [{ url: "https://www.instagram.com/closed/" }] },
      d: {},
    },
    new Set(["a", "b", "c", "d"]),
  );
  assert.deepEqual(accounts, [
    { username: "a_official", resortIds: ["a"] },
    { username: "shared", resortIds: ["a", "b"] },
  ]);
});

const now = new Date("2026-12-11T03:00:00Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

test("まだ取っていないアカウントが先、あとは待たせている順。間隔に達していないものは選ばない", () => {
  const accounts = ["new", "active", "quiet", "fresh", "skipped"].map(
    username => ({ username, resortIds: ["r"] }),
  );
  const picked = pickInstagramAccounts(
    accounts,
    [
      // 3日以内に投稿あり → 1時間おき。2時間待ち
      {
        username: "active",
        fetchedAt: hoursAgo(2),
        lastPostedAt: hoursAgo(5),
        skipUntil: null,
      },
      // 30日より前の投稿 → 12時間おき。13時間待ち
      {
        username: "quiet",
        fetchedAt: hoursAgo(13),
        lastPostedAt: hoursAgo(24 * 60),
        skipUntil: null,
      },
      // 30分前に取ったばかり
      {
        username: "fresh",
        fetchedAt: hoursAgo(0.5),
        lastPostedAt: hoursAgo(1),
        skipUntil: null,
      },
      {
        username: "skipped",
        fetchedAt: hoursAgo(48),
        lastPostedAt: null,
        skipUntil: hoursAgo(-24),
      },
    ],
    10,
    now,
  );
  assert.deepEqual(
    picked.map(account => account.username),
    ["new", "active", "quiet"],
  );
  assert.equal(pickInstagramAccounts(accounts, [], 2, now).length, 2);
});

test("Business Discovery の応答から投稿を読む", () => {
  const media = readInstagramMedia({
    business_discovery: {
      media: {
        data: [
          {
            id: "1",
            permalink: "https://www.instagram.com/p/a/",
            caption: "本日オープン",
            media_type: "IMAGE",
            media_url: "https://cdn.example/a.jpg",
            timestamp: "2026-12-10T08:15:30+0000",
          },
          {
            id: "2",
            permalink: "https://www.instagram.com/reel/b/",
            media_type: "VIDEO",
            thumbnail_url: "https://cdn.example/b.jpg",
            timestamp: "2026-12-09T08:00:00+0000",
          },
          { id: "3" },
        ],
      },
    },
  });
  assert.equal(media.length, 2);
  assert.equal(media[0].postedAt.toISOString(), "2026-12-10T08:15:30.000Z");
  assert.equal(media[1].caption, null);
  assert.equal(media[1].mediaUrl, "https://cdn.example/b.jpg");
  assert.deepEqual(readInstagramMedia({ error: {} }), []);
});

test("エラーを、やめる・外す・やり直すに分ける", () => {
  assert.equal(
    classifyInstagramError(400, { error: { code: 4, message: "limit" } })
      .action,
    "stop",
  );
  assert.equal(
    classifyInstagramError(400, { error: { code: 190, message: "expired" } })
      .action,
    "stop",
  );
  assert.equal(
    classifyInstagramError(400, {
      error: { code: 110, error_subcode: 2207013, message: "not found" },
    }).action,
    "skip",
  );
  assert.equal(classifyInstagramError(500, null).action, "retry");
});

test("使用量のヘッダーから、いちばん高い割合を読む", () => {
  const headers = new Headers({
    "x-app-usage": JSON.stringify({
      call_count: 28,
      total_time: 5,
      total_cputime: 4,
    }),
    "x-business-use-case-usage": JSON.stringify({
      "123": [
        {
          type: "instagram",
          call_count: 81,
          total_cputime: 2,
          total_time: 3,
          estimated_time_to_regain_access: 0,
        },
      ],
    }),
  });
  assert.equal(instagramUsagePercent(headers), 81);
  assert.equal(instagramUsagePercent(new Headers()), 0);
});
