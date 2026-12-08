/**
 * ゲレンデマップの読み先．https の画像は公式サイトから直接読み，
 * 直接では出せないもの（PDF・http・直接読めなかった画像）だけ中継 /api/trail-map を通す．
 * 表示とオフライン保存は同じ URL を使う．
 */
import { withBasePath } from "@/shared/utils/basePath";

/** 拡張子が明示された PDF は画像より先に文書として扱う． */
export function isTrailMapPdf(url: string): boolean {
  return /\.pdf$/iu.test(URL.parse(url)?.pathname ?? "");
}

/** 画面が最初に読む URL．https の画像はそのまま，PDF と http は中継． */
export function trailMapDisplayUrl(url: string): string {
  return isTrailMapPdf(url) || URL.parse(url)?.protocol !== "https:"
    ? trailMapProxyUrl(url)
    : url;
}

/** 公開スキー場に登録済みのマップを同一オリジンから取得する（中継）． */
export function trailMapProxyUrl(url: string): string {
  return withBasePath(`/api/trail-map?url=${encodeURIComponent(url)}`);
}

export type TrailMapBody = { kind: "pdf" | "image"; blob: Blob };

/**
 * 中継の応答を本文ごと受け取り，表示できる画像か PDF のときだけ返す．
 * 中継の失敗は手前の CDN が自前のエラーページに差し替えるため，
 * そのページを画面に出さないよう，応答を確かめてから表示する．
 */
export async function fetchTrailMapBody(
  src: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<TrailMapBody | null> {
  try {
    const response = await fetchImpl(src, { signal });
    const mediaType = (response.headers.get("content-type") ?? "")
      .split(";", 1)[0]
      .trim()
      .toLowerCase();
    const kind =
      mediaType === "application/pdf"
        ? "pdf"
        : mediaType.startsWith("image/")
          ? "image"
          : null;
    if (!response.ok || !kind) {
      await response.body?.cancel();
      return null;
    }
    return { kind, blob: await response.blob() };
  } catch {
    return null;
  }
}
