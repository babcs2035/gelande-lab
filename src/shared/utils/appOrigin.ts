/**
 * 公開オリジン（例: https://ktak.dev）。パスは含まない。
 *
 * メタデータ（OGP・canonical・favicon）や共有URLに使う。ビルド時の環境変数
 * NEXT_PUBLIC_APP_ORIGIN から読む（静的メタデータはビルド時に固定されるため）。
 * 未設定・空は共有URL・OGP が壊れるためビルドを失敗させる。末尾の / を除去する。
 */
const rawOrigin = process.env.NEXT_PUBLIC_APP_ORIGIN;
if (!rawOrigin)
  throw new Error("NEXT_PUBLIC_APP_ORIGIN must be set (e.g. https://ktak.dev)");
export const APP_ORIGIN = rawOrigin.replace(/\/+$/, "");
