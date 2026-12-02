/**
 * 公開オリジン（例: https://ktak.dev）。パスは含まない。
 *
 * メタデータ（OGP・canonical・favicon）や共有URLに使う。ビルド時の環境変数
 * NEXT_PUBLIC_APP_ORIGIN から読む（静的メタデータはビルド時に固定されるため）。
 * 未設定・空なら従来どおり "https://ktak.dev"（空のオリジンは無効なため）。
 * 末尾の / を除去する。
 */
export const APP_ORIGIN = (
  process.env.NEXT_PUBLIC_APP_ORIGIN || "https://ktak.dev"
).replace(/\/+$/, "");
