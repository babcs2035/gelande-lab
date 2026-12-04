/** コース写真の外部 URL を検証し，Next.js と表示側で同じ取得先を使う． */
export const COURSE_IMAGE_HOSTS = [
  "http://takatsue.jp",
  "https://nobeyama.chateraiseski.jp",
  "https://rusutsu.com",
  "https://shigakogen.co.jp",
  "https://winghills.net",
  "https://www.akihachi.jp",
  "https://www.dynaland.co.jp",
  "https://www.hakuba47.co.jp",
  "https://www.hakubaescal.com",
  "https://www.happo-one.jp",
  "https://www.norn.co.jp",
  "https://www.oito.co.jp",
  "https://www.yeti-resort.com",
  "https://www.yukidaruma-kogen.com",
];

const courseImageOrigins = new Set(COURSE_IMAGE_HOSTS);

/**
 * HTTP(S) の絶対 URL を正規化する．認証情報を含む URL は除く．
 */
export const getExternalImageUrl = (
  value: string | null | undefined,
): string | null => {
  const trimmed = value?.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.username ||
      url.password
    )
      return null;
    return url.toString();
  } catch {
    return null;
  }
};

/** 最適化エンドポイントが取得できるコース写真かを判定する． */
export function isCourseImageUrl(value: string): boolean {
  const url = getExternalImageUrl(value);
  return url !== null && courseImageOrigins.has(new URL(url).origin);
}
