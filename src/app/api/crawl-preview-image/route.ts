/** 診断 DOM の署名済み画像を，同一オリジンのプレビューに中継する． */
import { boundResponseBody } from "@/server/boundedResponse";
import { readCrawlPreviewImageSource } from "@/server/crawl-latest/previewImage";
import { fetchPublicAsset } from "@/server/publicAssetUpstream";

const FETCH_TIMEOUT_MS = 10_000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** 有効な署名がある場合だけ外部画像を取得する． */
export async function GET(request: Request): Promise<Response> {
  const source = readCrawlPreviewImageSource(new URL(request.url).searchParams);
  if (!source) return new Response(null, { status: 404 });

  try {
    const { status, contentType, length, body } = await fetchPublicAsset(
      source,
      AbortSignal.any([request.signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]),
    );
    const mediaType = contentType.split(";", 1)[0].trim().toLowerCase();
    if (
      status < 200 ||
      status >= 300 ||
      !/^image\/[a-z0-9.+-]+$/u.test(mediaType) ||
      length > MAX_IMAGE_BYTES
    ) {
      await body.cancel();
      return new Response(null, { status: 502 });
    }
    return new Response(boundResponseBody(body, MAX_IMAGE_BYTES), {
      headers: {
        "Content-Type": mediaType,
        "Content-Disposition": "attachment",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
