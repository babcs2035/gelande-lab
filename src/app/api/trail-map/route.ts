import escapeHtml from "escape-html";
import { readResortLinksMap } from "@/features/lift/server/liftFiles";
import { boundResponseBody } from "@/server/boundedResponse";
import { fetchPublicAsset } from "@/server/publicAssetUpstream";
import { readPublicResortAccess } from "@/server/ski-resorts/publicAccess";

const FETCH_TIMEOUT_MS = 20_000;
const MAX_BYTES = 40 * 1024 * 1024;

const isAllowedType = (contentType: string): boolean =>
  /^(application\/pdf|image\/[a-z0-9.+-]+)$/iu.test(contentType);

// 中継先が失敗したとき、iframe / img で表示されるため生のテキストではなく
// 簡易 HTML エラーページを返す。元の URL へのリンクを添えて再試行を促す。
// originalUrl はクエリパラメータ由来なので href に埋め込む前に escape-html で
// エスケープし、属性からの抜け（reflected-xss）を防ぐ。
const errorPage = (
  status: number,
  message: string,
  originalUrl?: string,
): Response =>
  new Response(
    `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${message}</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#f1f5f9;color:#475569}
.box{text-align:center;padding:24px;max-width:22rem}
.box p{margin:0 0 12px;line-height:1.6}
a{color:#2563eb;text-decoration:underline}
</style>
</head>
<body>
<div class="box">
<p>${message}</p>
${originalUrl ? `<a href="${escapeHtml(originalUrl)}" rel="noopener noreferrer">元のページを開く</a>` : ""}
</div>
</body>
</html>`,
    {
      status,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    },
  );

/**
 * 公式のゲレンデマップ（主にPDF）を同一オリジンで返す。
 * 公式サイトが X-Frame-Options で埋め込みを拒否していたり、拡張子のないURLだったりしても
 * 画面内の iframe / img で見せられるようにするための中継。
 * SSRF を避けるため、SkiResortLinks に登録済みの mapUrls だけを許可する。
 */
export async function GET(request: Request) {
  const target = new URL(request.url).searchParams.get("url");
  if (!target) return errorPage(400, "地図を取得できませんでした。");
  const url = URL.parse(target);
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    return errorPage(403, "地図を取得できませんでした。");

  const [links, { linkSourceIds }] = await Promise.all([
    readResortLinksMap(),
    readPublicResortAccess(),
  ]);
  const registered = Object.entries(links).some(
    ([id, entry]) =>
      linkSourceIds.has(id) && entry.mapUrls?.some(link => link.url === target),
  );
  if (!registered) return errorPage(403, "地図を取得できませんでした。");

  let upstream: Awaited<ReturnType<typeof fetchPublicAsset>>;
  try {
    upstream = await fetchPublicAsset(
      url,
      AbortSignal.any([request.signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]),
    );
  } catch (error) {
    console.warn("[trail-map] upstream error", {
      url: target,
      error: error instanceof Error ? error.message : String(error),
    });
    return errorPage(502, "地図を取得できませんでした。", target);
  }

  const { contentType, length, status, body } = upstream;
  const mediaType = contentType.split(";", 1)[0].trim().toLowerCase();
  if (status < 200 || status >= 300 || !isAllowedType(mediaType)) {
    // 公式サイト前段のボット対策が画像の代わりに小さな HTML を返すことがある．
    console.warn("[trail-map] unusable upstream response", {
      url: target,
      status,
      contentType,
      length,
    });
    await body.cancel();
    return errorPage(502, "地図を取得できませんでした。", target);
  }
  if (length > MAX_BYTES) {
    await body.cancel();
    return errorPage(413, "地図を取得できませんでした。", target);
  }

  return new Response(boundResponseBody(body, MAX_BYTES), {
    headers: {
      "Content-Type": mediaType,
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        mediaType === "image/svg+xml"
          ? "sandbox; default-src 'none'"
          : "script-src 'none'; object-src 'none'; base-uri 'none'",
      "Cache-Control": "private, no-store",
    },
  });
}
