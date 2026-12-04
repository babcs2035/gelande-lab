/** サンドボックス内の診断 DOM に限り，期限つきの画像 URL を発行する． */
import { createHmac, timingSafeEqual } from "node:crypto";
import { withBasePath } from "@/shared/utils/basePath";
import { getExternalImageUrl } from "@/shared/utils/externalImage";

const PATH = "/api/crawl-preview-image";
const LIFETIME_MS = 15 * 60 * 1000;
const MAX_SOURCE_LENGTH = 2500;

/** 他の認証用署名と用途を分離する． */
function signPreviewImage(src: string, expires: number): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret)
    throw new Error("AUTH_SECRET is required for crawl preview images");
  return createHmac("sha256", secret)
    .update(JSON.stringify([PATH, src, expires]))
    .digest();
}

/** サンドボックスからは管理者 Cookie が送られないため，画像ごとに署名する． */
export function crawlPreviewImagePath(source: URL): string | null {
  const src = getExternalImageUrl(source.href);
  if (!src || src.length > MAX_SOURCE_LENGTH) return null;
  const expires = Date.now() + LIFETIME_MS;
  const params = new URLSearchParams({
    src,
    expires: String(expires),
    signature: signPreviewImage(src, expires).toString("hex"),
  });
  return withBasePath(`${PATH}?${params}`);
}

/** 未署名・期限切れ・書き換えられた画像 URL を取得対象から外す． */
export function readCrawlPreviewImageSource(
  params: URLSearchParams,
): URL | null {
  const src = params.get("src");
  const expires = Number(params.get("expires"));
  const signature = params.get("signature");
  if (
    !src ||
    src.length > MAX_SOURCE_LENGTH ||
    !Number.isSafeInteger(expires) ||
    expires <= Date.now() ||
    !signature ||
    !/^[a-f0-9]{64}$/u.test(signature) ||
    getExternalImageUrl(src) !== src
  ) {
    return null;
  }
  if (
    !timingSafeEqual(
      Buffer.from(signature, "hex"),
      signPreviewImage(src, expires),
    )
  )
    return null;
  return new URL(src);
}
