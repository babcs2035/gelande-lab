// クローラーにサイトマップの公開 URL を知らせる．
import type { MetadataRoute } from "next";
import { APP_ORIGIN } from "@/shared/utils/appOrigin";
import { withBasePath } from "@/shared/utils/basePath";

/** 配備先の公開オリジンとベースパスからサイトマップの場所を指定する． */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: new URL(withBasePath("/sitemap.xml"), APP_ORIGIN).href,
  };
}
