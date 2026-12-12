import "server-only";

import { prisma } from "@/lib/prisma";
import {
  normalizeResortFeatureIds,
  type ResortFeatureId,
  type ResortFeatureLinks,
} from "@/shared/resortFeatures";

/**
 * 絞り込みの「施設」の項目を、スキー場ごとに集計する。
 * 一覧を読むたびに呼ぶので、1回の問い合わせにまとめ、どの行もインデックスだけで読む
 * （resort_links は種類、map_lifts は種類と速さのインデックス）。
 * スクールだけはリンク文書にあるので、一覧を組み立てる側（queries.ts）で足す。
 */
export async function findResortFeatureIdsDirect(): Promise<
  Map<string, ResortFeatureId[]>
> {
  const rows = await prisma.$queryRaw<
    Array<{ resortId: string; feature: string }>
  >`SELECT "skiResortId" AS "resortId", 'kidsPark' AS feature
      FROM resort_links WHERE type = 'kidsPark'
    UNION
    SELECT "skiResortId", 'snowPark'
      FROM resort_links WHERE type IN ('parkInfo', 'parkStatus')
    UNION
    SELECT "skiResortId", 'liveCamera'
      FROM resort_live_cameras WHERE "isPublished" AND "hiddenAt" IS NULL
    UNION
    SELECT "resortId", 'gondola'
      FROM map_lifts
      WHERE "archivedAt" IS NULL AND "hiddenAt" IS NULL
        AND type IN ('ゴンドラ', 'ロープウェイ', 'コンビ')
    UNION
    SELECT "resortId", 'highSpeedLift'
      FROM map_lifts
      WHERE "archivedAt" IS NULL AND "hiddenAt" IS NULL AND speed = '高速'
        AND (type IS NULL OR type IN ('リフト', 'コンビ', ''))
    UNION
    SELECT id, 'gondola'
      FROM ski_resorts WHERE gondolas > 0 OR ropeways > 0`;
  const byResort = new Map<string, string[]>();
  for (const row of rows) {
    const features = byResort.get(row.resortId) ?? [];
    features.push(row.feature);
    byResort.set(row.resortId, features);
  }
  return new Map(
    [...byResort].map(([resortId, features]) => [
      resortId,
      normalizeResortFeatureIds(features),
    ]),
  );
}

/**
 * 一覧カードから開く、キッズパーク・スノーパークのページ（スキー場ごとに1件）。
 * 公式を先に、スノーパークは「パーク情報」を「パーク状況」より先に、リンク一覧の並び順で選ぶ。
 * スクールはリンク文書にあるので、一覧を組み立てる側（queries.ts）で足す。
 */
export async function findResortFeatureLinksDirect(): Promise<
  Map<string, ResortFeatureLinks>
> {
  const rows = await prisma.$queryRaw<
    Array<{ resortId: string; feature: "kidsPark" | "snowPark"; url: string }>
  >`SELECT DISTINCT ON ("resortId", feature) "resortId", feature, url
    FROM (
      SELECT "skiResortId" AS "resortId",
             CASE WHEN type = 'kidsPark' THEN 'kidsPark' ELSE 'snowPark' END
               AS feature,
             url, source, type, "sortOrder", id
        FROM resort_links
        WHERE type IN ('kidsPark', 'parkInfo', 'parkStatus')
    ) links
    ORDER BY "resortId", feature, (source = 'official') DESC,
             (type = 'parkStatus'), "sortOrder", id`;
  const byResort = new Map<string, ResortFeatureLinks>();
  for (const row of rows) {
    byResort.set(row.resortId, {
      ...byResort.get(row.resortId),
      [row.feature]: row.url,
    });
  }
  return byResort;
}
