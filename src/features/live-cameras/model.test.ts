import assert from "node:assert/strict";
import test from "node:test";
import type { LiveCameraRecord } from "@/server/live-cameras/contract";
import { isYoutubePlayerFailure } from "./failedCameras";
import {
  liveCameraLink,
  liveCameraPageHref,
  liveCameraYoutubeEmbedUrl,
  toLiveCameraView,
} from "./model";

const camera: LiveCameraRecord = {
  id: "cam1",
  resortId: "rusutsu-resort",
  name: "山頂",
  kind: "youtube",
  url: "https://www.youtube.com/watch?v=abcdefghijk",
  pageUrl: "https://example.com/live/",
  embedPolicy: "allowed",
  policyUrl: null,
  policyQuote: null,
  lat: 42.7,
  lng: 140.9,
  heading: null,
  positionSource: "manual",
  note: null,
  sortOrder: 0,
  isPublished: true,
  editorKind: "skill",
  editorId: "collect-ski-live-cameras",
  checkedAt: null,
  healthStatus: null,
  healthReason: null,
  healthCheckedAt: null,
  lastSeenAt: null,
  hiddenAt: null,
  createdAt: "2026-12-07T00:00:00.000Z",
  updatedAt: "2026-12-07T00:00:00.000Z",
};

test("YouTube の動画URLとチャンネルのライブを、埋め込みプレーヤーのURLへ直す", () => {
  const video =
    "https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1&mute=1&playsinline=1";
  for (const url of [
    "https://www.youtube.com/watch?v=abcdefghijk",
    "https://youtu.be/abcdefghijk",
    "https://www.youtube.com/live/abcdefghijk?si=xxxx",
    "https://www.youtube.com/embed/abcdefghijk",
  ])
    assert.equal(liveCameraYoutubeEmbedUrl(url), video);
  const channel =
    "https://www.youtube-nocookie.com/embed/live_stream?channel=UCzmZjFzhw8ujolQA7n6GfJQ&autoplay=1&mute=1&playsinline=1";
  assert.equal(
    liveCameraYoutubeEmbedUrl(
      "https://www.youtube.com/channel/UCzmZjFzhw8ujolQA7n6GfJQ/live",
    ),
    channel,
  );
  assert.equal(
    liveCameraYoutubeEmbedUrl(
      "https://www.youtube.com/embed/live_stream?channel=UCzmZjFzhw8ujolQA7n6GfJQ",
    ),
    channel,
  );
  // ハンドルや配信一覧は、どの配信か決まらないので埋め込まない
  assert.equal(
    liveCameraYoutubeEmbedUrl("https://www.youtube.com/@example/live"),
    null,
  );
  assert.equal(
    liveCameraYoutubeEmbedUrl("https://www.youtube.com/@example/streams"),
    null,
  );
  assert.equal(liveCameraYoutubeEmbedUrl("https://example.com/a.jpg"), null);
});

test("埋め込むのは、禁止の明記がない YouTube・静止画・配信プレーヤーだけ", () => {
  assert.equal(toLiveCameraView(camera)?.embed?.type, "youtube");
  assert.deepEqual(
    toLiveCameraView({
      ...camera,
      kind: "image",
      url: "https://example.com/cam.jpg",
    })?.embed,
    // 見る人のブラウザが配信元から直接読む
    { type: "image", src: "https://example.com/cam.jpg" },
  );
  // http だけの画像は https のページで直接読めないので、このアプリの中継を通す
  const relayed = toLiveCameraView({
    ...camera,
    kind: "image",
    url: "http://example.com/cam.jpg",
  })?.embed;
  assert.equal(relayed?.type, "image");
  assert.match(
    relayed?.src ?? "",
    /\/api\/live-cameras\/image\?resortId=.+&id=.+$/u,
  );
  for (const embedPolicy of ["prohibited", "unavailable"] as const) {
    const view = toLiveCameraView({ ...camera, embedPolicy });
    assert.equal(view?.embed, null);
    // リンクは、カメラの載っている公式ページへ
    assert.equal(view?.linkUrl, "https://example.com/live/");
  }
  // 配信プレーヤーはURLのまま枠に入れる。http の枠は https のページに入れられない
  assert.deepEqual(
    toLiveCameraView({
      ...camera,
      kind: "iframe",
      url: "https://skiday.app/a/1/embed",
    })?.embed,
    { type: "iframe", src: "https://skiday.app/a/1/embed" },
  );
  assert.equal(
    toLiveCameraView({
      ...camera,
      kind: "iframe",
      url: "http://example.com/player",
    })?.embed,
    null,
  );
  for (const kind of ["video", "page"] as const)
    assert.equal(
      toLiveCameraView({ ...camera, kind, url: "https://example.com/p" })
        ?.embed,
      null,
    );
  // 埋め込めないURLの形の YouTube は、リンクで開く
  assert.equal(
    toLiveCameraView({
      ...camera,
      url: "https://www.youtube.com/@example/live",
    })?.embed,
    null,
  );
});

test("止めたカメラは画面に出さない。掲載ページが無ければ映像のURLへリンクする", () => {
  assert.equal(toLiveCameraView({ ...camera, isPublished: false }), null);
  // 点検が見られないと確かめて外したカメラも出さない
  assert.equal(
    toLiveCameraView({ ...camera, hiddenAt: "2026-12-10T00:00:00.000Z" }),
    null,
  );
  assert.equal(
    toLiveCameraView({ ...camera, pageUrl: null })?.linkUrl,
    camera.url,
  );
});

test("見出しのリンクは公式ページ。YouTube だけのものは映らないときだけ出す", () => {
  const onSite = toLiveCameraView(camera);
  assert.ok(onSite);
  assert.deepEqual(liveCameraLink(onSite, false), {
    href: "https://example.com/live/#:~:text=%E5%B1%B1%E9%A0%82",
    label: "公式",
  });
  const onYoutube = toLiveCameraView({
    ...camera,
    pageUrl: "https://www.youtube.com/@example/streams",
  });
  assert.ok(onYoutube);
  assert.equal(liveCameraLink(onYoutube, false), null);
  assert.equal(liveCameraLink(onYoutube, true)?.label, "YouTube");
  const linkOnly = toLiveCameraView({
    ...camera,
    pageUrl: null,
    embedPolicy: "prohibited",
  });
  assert.ok(linkOnly);
  assert.equal(liveCameraLink(linkOnly, false)?.label, "YouTube");
});

test("公式ページへは、カメラの名前の所まで進むリンクにする", () => {
  assert.equal(
    liveCameraPageHref("https://example.com/live/", "A-1, B&C"),
    "https://example.com/live/#:~:text=A%2D1%2C%20B%26C",
  );
  // 調査で付けた #id はそのまま使う
  assert.equal(
    liveCameraPageHref("https://example.com/live/#cam2", "山頂"),
    "https://example.com/live/#cam2",
  );
});

test("YouTube のプレーヤーが知らせる、映らないという出来事だけを拾う", () => {
  const live = { video_id: "abcdefghijk", isLive: true };
  const recorded = { video_id: "abcdefghijk", isLive: false };
  // 動画が無い・埋め込めない
  assert.equal(
    isYoutubePlayerFailure(JSON.stringify({ event: "onError", info: 150 })),
    true,
  );
  // 配信が終わり、録画が流れている
  assert.equal(
    isYoutubePlayerFailure(
      JSON.stringify({ event: "infoDelivery", info: { videoData: recorded } }),
    ),
    true,
  );
  for (const message of [
    JSON.stringify({ event: "infoDelivery", info: { videoData: live } }),
    // 動画の情報がまだ届いていない
    JSON.stringify({ event: "infoDelivery", info: { videoData: null } }),
    JSON.stringify({ event: "infoDelivery", info: { muted: true } }),
    JSON.stringify({ event: "onReady", info: null }),
    "not json",
    null,
  ])
    assert.equal(isYoutubePlayerFailure(message), false);
});
