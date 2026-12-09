import type { Metadata } from "next";
import { resortNewsToday } from "@/features/resort-news/model";
import { ResortNewsAdminClient } from "@/features/resort-news/ResortNewsAdminClient";
import { sourceAccountKey } from "@/features/resort-news/sourceAccount";
import { getResortSearchName } from "@/lib/resortAliases";
import { requireAdminPage } from "@/server/edit-requests/authPages";
import { findAdminResortNews } from "@/server/resort-news/client";
import { readLegacyResortLinksMap } from "@/server/ski-resorts/detail";
import { getSkiResortsForMap } from "@/server/ski-resorts/queries";
import { normalizeSearchText } from "@/shared/utils/japaneseSearchText";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ニュース | 管理画面" };

export default async function ResortNewsAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ url?: string | string[] }>;
}) {
  // 投稿は申請を通さずそのまま掲載するので、管理者だけが開ける
  await requireAdminPage();
  const [{ url }, resorts, news, linksMap] = await Promise.all([
    searchParams,
    getSkiResortsForMap(),
    findAdminResortNews(),
    // リンクは出典のURLからスキー場を選ぶためだけに使う。読めなくても投稿はできる
    readLegacyResortLinksMap().catch(() => null),
  ]);
  const now = new Date();
  return (
    <ResortNewsAdminClient
      resorts={resorts.map(resort => {
        const searchName = getResortSearchName(
          resort.id,
          resort.nameJa,
          resort.shortName,
        );
        return {
          id: resort.id,
          name: resort.nameJa,
          prefecture: resort.prefecture,
          searchText: normalizeSearchText(
            [
              resort.nameJa,
              searchName,
              resort.reading ?? "",
              resort.id,
              resort.prefecture,
            ].join(" "),
          ),
          // 結合先は、結合元のアカウント・公式サイトからも選べるようにする
          sourceKeys: [resort.id, ...resort.sourceResortIds].flatMap(id => {
            const links = linksMap?.[id];
            return links
              ? [
                  ...links.xUrls,
                  ...links.instagramUrls,
                  ...links.facebookUrls,
                  ...links.officialSiteUrls,
                ].flatMap(link => sourceAccountKey(link.url) ?? [])
              : [];
          }),
        };
      })}
      initialNews={news}
      initialUrl={(Array.isArray(url) ? url[0] : url)?.slice(0, 2000) ?? ""}
      today={resortNewsToday(now)}
      now={now.toISOString()}
    />
  );
}
