/** ゲレンデマップの表示と保存で同じ中継 URL を使う． */
import { withBasePath } from "@/shared/utils/basePath";

/** 拡張子が明示された PDF は画像より先に文書として扱う． */
export function isTrailMapPdf(url: string): boolean {
  return /\.pdf$/iu.test(URL.parse(url)?.pathname ?? "");
}

/** 公開スキー場に登録済みのマップを同一オリジンから取得する． */
export function trailMapProxyUrl(url: string): string {
  return withBasePath(`/api/trail-map?url=${encodeURIComponent(url)}`);
}
