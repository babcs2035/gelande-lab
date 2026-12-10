import "server-only";

import { Prisma } from "@prisma/client";
import type { LiftTicketData } from "@/features/lift-ticket/types";
import {
  computeSessionDays,
  type ResortSessionDays,
} from "@/features/lift-ticket/utils/sessionDays";
import { prisma } from "@/lib/prisma";

type SeasonKey = { skiResortId: string; seasonId: string; version: number };

/**
 * ナイター・早朝営業の実施日は、リフト券データの版が変わらない限り同じ。
 * 一覧を読むたびに料金の文書を読み直さないよう、版ごとに計算結果を持つ。
 * 起動後の最初の1回と、料金を保存し直したスキー場だけ文書を読む。
 */
const cache = new Map<string, { version: number; days: ResortSessionDays }>();
const keyOf = (season: Pick<SeasonKey, "skiResortId" | "seasonId">) =>
  `${season.skiResortId}\u0000${season.seasonId}`;

/** 渡したシーズンの実施日を、スキー場ID → 実施日で返す（ナイターも早朝営業も無ければ載せない） */
export async function resolveSessionDaysDirect(
  seasons: readonly SeasonKey[],
): Promise<Map<string, ResortSessionDays>> {
  const stale = seasons.filter(
    season => cache.get(keyOf(season))?.version !== season.version,
  );
  if (stale.length > 0) {
    // 文書のうち、実施日の計算に要る3つの欄だけを取り出す
    const rows = await prisma.$queryRaw<
      Array<{
        skiResortId: string;
        seasonId: string;
        season: LiftTicketData["season"] | null;
        hours: LiftTicketData["operating_hours"] | null;
        calendars: LiftTicketData["calendars"] | null;
      }>
    >`SELECT "skiResortId", "seasonId", data -> 'season' AS season,
             data -> 'operating_hours' AS hours, data -> 'calendars' AS calendars
      FROM lift_ticket_seasons
      WHERE "skiResortId" IN (${Prisma.join(stale.map(season => season.skiResortId))})
        AND ((data -> 'operating_hours')::text LIKE '%"night"%'
          OR (data -> 'operating_hours')::text LIKE '%"early_morning"%')`;
    const rowByKey = new Map(rows.map(row => [keyOf(row), row]));
    for (const season of stale) {
      const row = rowByKey.get(keyOf(season));
      cache.set(keyOf(season), {
        version: season.version,
        days: row
          ? computeSessionDays(
              {
                season: row.season,
                operating_hours: row.hours ?? [],
                calendars: row.calendars ?? [],
              },
              season.seasonId,
            )
          : {},
      });
    }
  }
  const byResortId = new Map<string, ResortSessionDays>();
  for (const season of seasons) {
    const days = cache.get(keyOf(season))?.days;
    if (days && Object.keys(days).length > 0)
      byResortId.set(season.skiResortId, days);
  }
  return byResortId;
}
