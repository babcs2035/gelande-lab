/** 診断プレビュー用の画像署名を検証する． */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  crawlPreviewImagePath,
  readCrawlPreviewImageSource,
} from "./previewImage";

test("診断画像の署名は取得先と有効期限に結び付く", context => {
  const previousSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = randomUUID();
  context.after(() => {
    if (previousSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = previousSecret;
  });

  const now = Date.now();
  const clock = context.mock.method(Date, "now", () => now);
  const source = new URL("https://example.com/preview.jpg");
  const path = crawlPreviewImagePath(source);
  assert.ok(path);
  const { searchParams } = new URL(path, "https://example.org");
  assert.equal(readCrawlPreviewImageSource(searchParams)?.href, source.href);

  const changed = new URLSearchParams(searchParams);
  changed.set("src", "https://example.com/another.jpg");
  assert.equal(readCrawlPreviewImageSource(changed), null);
  clock.mock.mockImplementation(() => Number(searchParams.get("expires")));
  assert.equal(readCrawlPreviewImageSource(searchParams), null);
});
