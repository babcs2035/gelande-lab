// 公開中のスキー場ページを検索エンジン向けの XML に掲載する．
import type { MetadataRoute } from "next";
import { readSkiResortNames } from "@/lib/skiResortData";
import { APP_ORIGIN } from "@/shared/utils/appOrigin";
import { isResortIdSegment, resortPathname } from "@/shared/utils/resortPath";

export const dynamic = "force-dynamic";

/** 施設の公開状態をリクエストごとに読み，正規 URL を返す． */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const resorts = await readSkiResortNames();
  const paths = [
    resortPathname(null),
    ...resorts
      .filter(({ id }) => isResortIdSegment(id))
      .map(({ id }) => resortPathname(id)),
  ];
  return paths.map(path => ({ url: new URL(path, APP_ORIGIN).href }));
}
