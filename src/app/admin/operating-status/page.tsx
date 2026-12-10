import type { Metadata } from "next";
import type { ResortOperatingCounts } from "@/features/home/utils/operatingCounts";
import { operatingToday } from "@/features/operating-status/model";
import { OperatingStatusAdminClient } from "@/features/operating-status/OperatingStatusAdminClient";
import { getResortSearchName } from "@/lib/resortAliases";
import { readSkiResortsForMap } from "@/lib/skiResortData";
import { readOperatingSummaries } from "@/server/course-lift/summaryClient";
import { requireAdminPage } from "@/server/edit-requests/authPages";
import { findOperatingPeriods } from "@/server/operating-periods/client";
import { normalizeSearchText } from "@/shared/utils/japaneseSearchText";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "営業状況 | 管理画面" };

export default async function OperatingStatusAdminPage() {
  // 申請を通さずそのまま公開画面の営業状況が変わるので、管理者だけが開ける
  await requireAdminPage();
  const [resorts, periods, summaries] = await Promise.all([
    readSkiResortsForMap(),
    findOperatingPeriods(),
    // クローラーの本数は、期間の指定と見比べるために出す。読めなくても期間は入れられる
    readOperatingSummaries().catch(
      (): Record<string, ResortOperatingCounts> => ({}),
    ),
  ]);
  return (
    <OperatingStatusAdminClient
      resorts={resorts.map(resort => ({
        id: resort.id,
        name: resort.nameJa,
        prefecture: resort.prefecture,
        searchText: normalizeSearchText(
          [
            resort.nameJa,
            getResortSearchName(resort.id, resort.nameJa, resort.shortName),
            resort.id,
            resort.prefecture,
          ].join(" "),
        ),
        counts: summaries[resort.id] ?? null,
      }))}
      initialPeriods={periods}
      today={operatingToday(new Date())}
    />
  );
}
