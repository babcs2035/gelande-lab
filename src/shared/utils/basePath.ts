/**
 * アプリのベースパス（next.config.ts の basePath と同じ値）。
 *
 * `next/link` や `redirect()` は basePath を自動で付けるが、`<form action>` や
 * 素の `<a href>`、fetch、window.location には付かない。そこは BASE_PATH で補う。
 *
 * 値はビルド時の環境変数 NEXT_PUBLIC_BASE_PATH から読む（Next.js の basePath は
 * ビルド時設定のため）。未設定は誤ったパスへの配備を招くためビルドを失敗させる。
 * 先頭の / を保証し末尾の / を除去する。空文字列または "/" はルート（""）を意味する。
 */
const normalizeBasePath = (value: string): string => {
  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "/") return "";
  return `/${trimmed.replace(/^\/+/, "").replace(/\/+$/, "")}`;
};

// 未設定（undefined）は ""（ルート）と区別して失敗させる。"" は有効な値。
if (process.env.NEXT_PUBLIC_BASE_PATH === undefined)
  throw new Error(
    'NEXT_PUBLIC_BASE_PATH must be set (use "" for the site root)',
  );
export const BASE_PATH = normalizeBasePath(process.env.NEXT_PUBLIC_BASE_PATH);

/** `<form action>` や素の `<a href>` に渡す、basePath込みのURLを作る。 */
export const withBasePath = (path: string): string => `${BASE_PATH}${path}`;

// 正規表現に BASE_PATH を埋め込むためのエスケープ（例: "my.app" → "my\.app"）。
const escapedBasePath = BASE_PATH.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// basePath を先頭に固定した正規表現の先頭部分。ルートなら "^"。
const basePathPrefix = BASE_PATH ? `^${escapedBasePath}` : "^";

/** 値がサイト内のパス（basePath 配下）か。絶対URLや外部パスは false。 */
export const isSitePath = (value: string | null): value is string => {
  if (!value || value.startsWith("//")) return false;
  if (!BASE_PATH) return value.startsWith("/");
  return new RegExp(`${basePathPrefix}(?:/|$)`).test(value);
};

/** basePath を先頭から取り除いた pathname を返す。先頭に無ければそのまま。 */
export const stripBasePath = (pathname: string): string => {
  if (!BASE_PATH) return pathname;
  return pathname.replace(new RegExp(`${basePathPrefix}(?=/|$)`), "") || "/";
};

/** basePath 直後の 1 セグメント（例: スキー場 ID）を取り出す。無ければ null。 */
export const firstSegmentAfterBasePath = (pathname: string): string | null => {
  const match = new RegExp(`${basePathPrefix}/([^/]+)/?$`).exec(pathname);
  return match ? match[1] : null;
};
