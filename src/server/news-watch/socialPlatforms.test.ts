import assert from "node:assert/strict";
import { test } from "node:test";
import { socialPostItem } from "./material";
import {
  facebookPageOf,
  readFacebookPosts,
  readThreadsPosts,
  socialAccountsOf,
  threadsUsernameOf,
} from "./socialPlatforms";

test("FacebookページのURLから、APIで指す名前かIDを取り出す", () => {
  assert.equal(
    facebookPageOf("https://www.facebook.com/Rusutsu.Resort/"),
    "rusutsu.resort",
  );
  assert.equal(
    facebookPageOf("https://facebook.com/hakubagoryuofficial?locale=ja_JP"),
    "hakubagoryuofficial",
  );
  assert.equal(
    facebookPageOf("https://www.facebook.com/1091466097710703"),
    "1091466097710703",
  );
  assert.equal(
    facebookPageOf("https://www.facebook.com/profile.php?id=100064812345678"),
    "100064812345678",
  );
  assert.equal(
    facebookPageOf(
      "https://www.facebook.com/people/%E3%82%B9%E3%82%AD%E3%83%BC%E5%A0%B4/100064812345678/",
    ),
    "100064812345678",
  );
  assert.equal(
    facebookPageOf("https://www.facebook.com/pages/Some-Resort/123456789012"),
    "123456789012",
  );
  assert.equal(
    facebookPageOf("https://www.facebook.com/p/Some-Resort-100064812345678/"),
    "100064812345678",
  );
  assert.equal(
    facebookPageOf("https://www.facebook.com/Some-Resort-123456789012/"),
    "123456789012",
  );
});

test("Facebookのページでないリンクは取り出さない", () => {
  assert.equal(facebookPageOf("https://www.facebook.com/groups/12345"), null);
  assert.equal(
    facebookPageOf("https://www.facebook.com/sharer/sharer.php?u=x"),
    null,
  );
  assert.equal(facebookPageOf("https://www.facebook.com/"), null);
  assert.equal(facebookPageOf("https://www.facebook.com/スキー場"), null);
  assert.equal(facebookPageOf("https://example.com/rusutsu"), null);
  assert.equal(facebookPageOf("not a url"), null);
});

test("ThreadsのプロフィールのURLからユーザー名を取り出す", () => {
  assert.equal(
    threadsUsernameOf("https://www.threads.com/@KamuiSkiLinks"),
    "kamuiskilinks",
  );
  assert.equal(
    threadsUsernameOf("https://www.threads.net/@ak_resort_jeunesse?hl=ja"),
    "ak_resort_jeunesse",
  );
  assert.equal(
    threadsUsernameOf("https://www.threads.com/@kamuiskilinks/post/abc"),
    null,
  );
  assert.equal(threadsUsernameOf("https://www.threads.com/search"), null);
  assert.equal(threadsUsernameOf("https://example.com/@name"), null);
});

test("リンク文書から、SNSごとに公開中のスキー場の公式アカウントを作る", () => {
  const content = {
    alpha: {
      instagramUrls: [{ url: "https://www.instagram.com/alpha_ski/" }],
      facebookUrls: [
        { url: "https://www.facebook.com/alpha.ski" },
        {
          url: "https://www.facebook.com/alpha.school",
          description: "スキースクール",
        },
      ],
      threadsUrls: [{ url: "https://www.threads.com/@alpha_ski" }],
    },
    beta: {
      facebookUrls: [{ url: "https://www.facebook.com/alpha.ski" }],
      threadsUrls: [],
    },
    closed: { facebookUrls: [{ url: "https://www.facebook.com/closed.ski" }] },
  };
  const active = new Set(["alpha", "beta"]);
  assert.deepEqual(socialAccountsOf("facebook", content, active), [
    { username: "alpha.ski", resortIds: ["alpha", "beta"] },
  ]);
  assert.deepEqual(socialAccountsOf("threads", content, active), [
    { username: "alpha_ski", resortIds: ["alpha"] },
  ]);
  assert.deepEqual(socialAccountsOf("instagram", content, active), [
    { username: "alpha_ski", resortIds: ["alpha"] },
  ]);
});

test("Facebookページの投稿の応答を読む。本文の無い投稿は本文なしで入る", () => {
  const posts = readFacebookPosts({
    data: [
      {
        id: "111_222",
        message: "12/19(土)オープンします！",
        permalink_url: "https://www.facebook.com/alpha.ski/posts/222",
        created_time: "2026-12-12T01:00:00+0000",
        status_type: "added_photos",
        full_picture: "https://example.com/a.jpg",
      },
      {
        id: "111_333",
        permalink_url: "https://www.facebook.com/alpha.ski/posts/333",
        created_time: "2026-12-11T01:00:00+0000",
      },
      { id: "111_444", created_time: "2026-12-10T01:00:00+0000" },
      { id: "111_555", permalink_url: "https://x", created_time: "なし" },
    ],
    paging: {},
  });
  assert.equal(posts.length, 2);
  assert.equal(posts[0].id, "111_222");
  assert.equal(posts[0].caption, "12/19(土)オープンします！");
  assert.equal(posts[0].postedAt.toISOString(), "2026-12-12T01:00:00.000Z");
  assert.equal(posts[0].mediaUrl, "https://example.com/a.jpg");
  assert.equal(posts[1].caption, null);
  assert.deepEqual(readFacebookPosts({ error: { code: 10 } }), []);
  assert.deepEqual(readFacebookPosts(null), []);
});

test("Threadsのプロフィールの投稿の応答を読む", () => {
  const posts = readThreadsPosts({
    data: [
      {
        id: "17890000000000001",
        text: "本日は強風のためリフト運休です。",
        permalink: "https://www.threads.com/@alpha_ski/post/Abc",
        timestamp: "2026-12-12T00:30:00+0000",
        media_type: "TEXT_POST",
      },
      { id: "17890000000000002", timestamp: "2026-12-12T00:30:00+0000" },
    ],
  });
  assert.equal(posts.length, 1);
  assert.equal(posts[0].caption, "本日は強風のためリフト運休です。");
  assert.equal(posts[0].mediaType, "TEXT_POST");
  assert.equal(posts[0].mediaUrl, null);
});

test("投稿の項目に、どのSNSの投稿かを残す", () => {
  const post = {
    permalink: "https://www.facebook.com/alpha.ski/posts/222",
    caption: "",
    postedAt: new Date("2026-12-12T01:00:00Z"),
  };
  assert.equal(
    socialPostItem({ ...post, platform: "facebook" }).source,
    "facebook",
  );
  assert.equal(
    socialPostItem({ ...post, platform: "facebook" }).title,
    "Facebookの投稿",
  );
  assert.equal(
    socialPostItem({ ...post, platform: "threads" }).source,
    "threads",
  );
  assert.equal(socialPostItem(post).source, "instagram");
  assert.equal(socialPostItem({ ...post, platform: "x" }).source, "instagram");
});
