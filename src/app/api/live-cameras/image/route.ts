import { boundResponseBody } from "@/server/boundedResponse";
import { httpProblem } from "@/server/httpProblem";
import { findLiveCameras } from "@/server/live-cameras/client";
import { fetchPublicAsset } from "@/server/publicAssetUpstream";
import { skiResortIdSchema } from "@/server/ski-resorts/adminContract";
import { readPublicResortAccess } from "@/server/ski-resorts/publicAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FETCH_TIMEOUT_MS = 10_000;
const MAX_BYTES = 8 * 1024 * 1024;
/** 同じカメラを配信元へ取りに行く間隔。見る人が増えても配信元への負荷を増やさない */
const CACHE_TTL_MS = 30_000;
const MAX_CACHED_CAMERAS = 300;
/** 取れなかったカメラは、この間は配信元へ取りに行かずにすぐ失敗を返す（画面はリンクに切り替わる） */
const FAILURE_TTL_MS = 60_000;
const IMAGE_TYPE = /^image\/(jpeg|png|gif|webp|avif)$/u;

type CachedImage = { fetchedAt: number; mediaType: string; bytes: Uint8Array };
const cache = new Map<string, CachedImage>();
const pending = new Map<string, Promise<CachedImage>>();
const failedAt = new Map<string, number>();

const failure = (status: number) =>
  httpProblem(status, "LIVE_CAMERA_UNAVAILABLE", "Unable to load the image", {
    "Cache-Control": "no-store",
  });

async function fetchImage(target: string): Promise<CachedImage> {
  const upstream = await fetchPublicAsset(
    new URL(target),
    AbortSignal.timeout(FETCH_TIMEOUT_MS),
  );
  const mediaType = upstream.contentType.split(";", 1)[0].trim().toLowerCase();
  if (
    upstream.status < 200 ||
    upstream.status >= 300 ||
    !IMAGE_TYPE.test(mediaType) ||
    upstream.length > MAX_BYTES
  ) {
    await upstream.body.cancel();
    throw new Error(`Unusable upstream response: ${upstream.status}`);
  }
  const bytes = new Uint8Array(
    await new Response(
      boundResponseBody(upstream.body, MAX_BYTES),
    ).arrayBuffer(),
  );
  return { fetchedAt: Date.now(), mediaType, bytes };
}

/**
 * http でしか配信していない静止画のライブカメラを、同一オリジン（https）で返す中継。
 * https のカメラは画面が配信元から直接読むので、ここは通さない。
 * 取りに行くのは、登録済み・公開中・埋め込み可（禁止の明記なし）の http の画像カメラのURLだけ。
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const resortId = skiResortIdSchema.safeParse(params.get("resortId"));
  const id = params.get("id");
  if (!resortId.success || !id || id.length > 100) return failure(400);

  try {
    const { linkSourceIds } = await readPublicResortAccess();
    if (!linkSourceIds.has(resortId.data)) return failure(404);
    const camera = (await findLiveCameras([resortId.data])).find(
      item => item.id === id,
    );
    if (
      !camera?.isPublished ||
      camera.kind !== "image" ||
      camera.embedPolicy !== "allowed" ||
      !camera.url.startsWith("http://")
    )
      return failure(404);

    // URLを直したら、古い画像を出さない
    const key = `${camera.id}\n${camera.url}`;
    let image = cache.get(key);
    if (!image || Date.now() - image.fetchedAt > CACHE_TTL_MS) {
      const lastFailure = failedAt.get(key);
      if (
        lastFailure !== undefined &&
        Date.now() - lastFailure < FAILURE_TTL_MS
      )
        return failure(502);
      let task = pending.get(key);
      if (!task) {
        task = fetchImage(camera.url)
          .then(
            fetched => {
              failedAt.delete(key);
              return fetched;
            },
            error => {
              if (failedAt.size >= MAX_CACHED_CAMERAS)
                failedAt.delete(failedAt.keys().next().value ?? "");
              failedAt.set(key, Date.now());
              throw error;
            },
          )
          .finally(() => pending.delete(key));
        pending.set(key, task);
      }
      image = await task;
      cache.delete(key);
      if (cache.size >= MAX_CACHED_CAMERAS)
        cache.delete(cache.keys().next().value ?? "");
      cache.set(key, image);
    }
    return new Response(Buffer.from(image.bytes), {
      headers: {
        "Content-Type": image.mediaType,
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "script-src 'none'; object-src 'none'; base-uri 'none'",
        "Cache-Control": `public, max-age=${CACHE_TTL_MS / 1000}`,
      },
    });
  } catch (error) {
    console.warn("[live-camera] upstream error", {
      resortId: resortId.data,
      id,
      error: error instanceof Error ? error.message : String(error),
    });
    return failure(502);
  }
}
