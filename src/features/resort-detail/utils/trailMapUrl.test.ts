import assert from "node:assert/strict";
import test from "node:test";
import { fetchTrailMapBody, trailMapDisplayUrl } from "./trailMapUrl";

const respond = (body: string, status: number, type: string) => async () =>
  new Response(body, { status, headers: { "Content-Type": type } });

test("中継が画像・PDFを返したときだけ本文を使う", async () => {
  const image = await fetchTrailMapBody(
    "/m",
    undefined,
    respond("x", 200, "image/jpeg"),
  );
  assert.equal(image?.kind, "image");
  const pdf = await fetchTrailMapBody(
    "/m",
    undefined,
    respond("x", 200, "application/pdf"),
  );
  assert.equal(pdf?.kind, "pdf");
});

test("CDN のエラーページや失敗は表示しない", async () => {
  assert.equal(
    await fetchTrailMapBody(
      "/m",
      undefined,
      respond("<html>Bad gateway</html>", 502, "text/html"),
    ),
    null,
  );
  assert.equal(
    await fetchTrailMapBody(
      "/m",
      undefined,
      respond("<html></html>", 200, "text/html; charset=utf-8"),
    ),
    null,
  );
  assert.equal(
    await fetchTrailMapBody("/m", undefined, async () => {
      throw new TypeError("offline");
    }),
    null,
  );
});

test("https の画像は直接、PDF と http は中継で読む", () => {
  assert.equal(
    trailMapDisplayUrl("https://example.com/map.jpg"),
    "https://example.com/map.jpg",
  );
  assert.match(
    trailMapDisplayUrl("https://example.com/map.pdf"),
    /\/api\/trail-map\?url=/u,
  );
  assert.match(
    trailMapDisplayUrl("http://example.com/map.jpg"),
    /\/api\/trail-map\?url=/u,
  );
});
