// 公開画面と HTTP 境界が直接利用する施設の取得・料金計算を集約する．
import "server-only";

import type { ResortOperatingCounts } from "@/features/home/utils/operatingCounts";
import type { LiftTicketSearchInput } from "@/features/lift-ticket/types";
import {
  type ResortPriceSummary,
  summarizeResortPrice,
} from "@/features/lift-ticket/utils/resortPriceCalculation";
import {
  applyOperatingState,
  operatingToday,
} from "@/features/operating-status/model";
import { legacyLinkItems } from "@/features/resort-links/legacy";
import type { ResortLinkItem } from "@/features/resort-links/model";
import type { ResortNewsView } from "@/features/resort-news/model";
import { getFinalizedResortMapData } from "@/lib/finalizedResortGeojson";
import { getResortLabelName } from "@/lib/resortAliases";
import { getLiftTicketDataMap } from "@/lib/resortDecisionData";
import { readDisplayGroupsForResort } from "@/lib/resortDisplayGroups";
import { getResortReadingInfo } from "@/lib/resortReadings";
import { readSkiResortsForMap } from "@/lib/skiResortData";
import { readOperatingSummaries } from "@/server/course-lift/summaryClient";
import { listLiftTicketSeasons } from "@/server/lift-tickets/client";
import { getResortLiveCameraLists } from "@/server/live-cameras/publicQueries";
import { findResortLinks } from "@/server/resort-links/client";
import {
  readActiveResortNewsByResort,
  resortNewsOf,
} from "@/server/resort-news/publicQueries";
import {
  readLegacyResortLinks,
  readLegacyResortLinksMap,
  readResortMapDataByIds,
  readSkiResortDetails,
  type SkiResortDetailData,
} from "@/server/ski-resorts/detail";
import { combineResortMaps } from "@/server/ski-resorts/displayGroupMap";
import { readPublicResortAccess } from "@/server/ski-resorts/publicAccess";
import {
  normalizeResortFeatureIds,
  type ResortFeatureLinks,
} from "@/shared/resortFeatures";
import { withMapElevation } from "@/shared/utils/resortElevation";

type LegacyLinksMap = Awaited<ReturnType<typeof readLegacyResortLinksMap>>;
// リンク文書は版が変わるまで同じオブジェクトを返すので、スクールのページは版ごとに1回だけ選ぶ。
// 絞り込みの「スクール」はページのあるスキー場で、一覧カード・詳細からはこのページを開く
type SchoolLinks = Pick<ResortFeatureLinks, "skiSchool" | "snowboardSchool">;
const schoolLinksByLinks = new WeakMap<
  LegacyLinksMap,
  Map<string, SchoolLinks>
>();
const schoolLinksOf = (linksMap: LegacyLinksMap): Map<string, SchoolLinks> => {
  let byResort = schoolLinksByLinks.get(linksMap);
  if (!byResort) {
    byResort = new Map(
      Object.entries(linksMap).flatMap(([id, links]) => {
        const skiSchool = links.skiSchoolUrls[0]?.url;
        const snowboardSchool = links.snowboardSchoolUrls[0]?.url;
        if (!skiSchool && !snowboardSchool) return [];
        return [
          [
            id,
            {
              ...(skiSchool ? { skiSchool } : {}),
              ...(snowboardSchool ? { snowboardSchool } : {}),
            },
          ] as const,
        ];
      }),
    );
    schoolLinksByLinks.set(linksMap, byResort);
  }
  return byResort;
};

// スキーリゾート一覧を地図表示用に軽量取得
// 料金データ本体は送らず、どのスキー場の料金データを使うかだけを持たせる。
// 料金は日付を入れたときに calculateLiftTicketAndRentalForList でサーバー計算する。
export async function getSkiResortsForMap() {
  const [
    resorts,
    liftTicketSeasons,
    operatingSummaries,
    newsByResort,
    schoolLinks,
  ] = await Promise.all([
    readSkiResortsForMap(),
    // 料金は付加情報なので、取得できなくても地図と一覧は表示する。
    listLiftTicketSeasons().catch(error => {
      console.warn("リフト券料金の一覧を取得できませんでした:", error);
      return [];
    }),
    readOperatingSummaries().catch(
      (error): Record<string, ResortOperatingCounts> => {
        console.warn("コース・リフトの集計を取得できませんでした:", error);
        return {};
      },
    ),
    // ニュースは付加情報なので、読めなくても地図と一覧は表示する。
    readActiveResortNewsByResort().catch(error => {
      console.warn("スキー場のニュースを取得できませんでした:", error);
      return new Map<string, ResortNewsView[]>();
    }),
    // スクールの有無は絞り込みの付加情報なので、読めなくても地図と一覧は表示する。
    readLegacyResortLinksMap()
      .then(schoolLinksOf)
      .catch(error => {
        console.warn("リンク文書を取得できませんでした:", error);
        return new Map<string, SchoolLinks>();
      }),
  ]);
  const resortIdsWithTickets = new Set(
    liftTicketSeasons.map(season => season.resortId),
  );
  const liftTicketResortIdOf = (
    resort: Pick<(typeof resorts)[number], "id" | "sourceResortIds">,
  ) => {
    // 完全統合で結合先の料金がなければ、引き継ぎ元の料金を使う。
    const candidates = [resort.id, resort.sourceResortIds?.[0]];
    return (
      candidates.find(
        (id): id is string => Boolean(id) && resortIdsWithTickets.has(id ?? ""),
      ) ?? null
    );
  };

  const today = operatingToday(new Date());
  return resorts.map(
    ({ operatingPeriods, featureIds, featureLinks, ...resort }) => {
      const school = [resort.id, ...resort.sourceResortIds]
        .map(id => schoolLinks.get(id))
        .find(Boolean);
      return {
        ...withMapElevation(resort, operatingSummaries[resort.id]?.elevation),
        ...getResortReadingInfo(resort),
        liftTicketResortId: liftTicketResortIdOf(resort),
        // 対象サービスを返す前のデータAPIでは欄が無い
        passProgramIds: resort.passProgramIds ?? [],
        /** 絞り込みの「施設」の項目。施設を返す前のデータAPIでは、スクールだけになる */
        featureIds: normalizeResortFeatureIds([
          ...(featureIds ?? []),
          ...(school ? ["school"] : []),
        ]),
        /**
         * 施設の案内ページ（絞り込みで施設を選んだとき、一覧カードから開く）。
         * ページを返す前のデータAPIでは欄が無く、スクールだけになる
         */
        featureLinks: {
          ...featureLinks,
          ...school,
        } satisfies ResortFeatureLinks,
        /** 今季のナイター・早朝営業の実施日。実施日を返す前のデータAPIでは欄が無い */
        sessionDays: resort.sessionDays ?? null,
        /** 掲載中の一言ニュース。先頭を一覧のカードに出す */
        news: resortNewsOf(newsByResort, resort),
        /**
         * operating: 営業しているか（期間の指定があればそれ、無ければクローラーの本数）。
         * operatingCounts: 期間の指定で休業のときは、動いている本数を0にしてある。
         * 期間を返す前のデータAPIでは欄が無く、クローラーの本数だけで決まる。
         */
        ...applyOperatingState(
          operatingPeriods ?? [],
          operatingSummaries[resort.id] ?? {
            hasMap: false,
            courses:
              resort.numberOfCourses > 0
                ? { active: null, total: resort.numberOfCourses }
                : null,
            lifts:
              resort.numberOfLifts > 0
                ? { active: null, total: resort.numberOfLifts }
                : null,
          },
          today,
        ),
      };
    },
  );
}

const RESORT_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const MAX_LIST_CALCULATION_RESORTS = 500;

/** 一覧用の料金。詳細の料金タブと同じ計算（summarizeResortPrice）で出す。 */
export async function calculateLiftTicketAndRentalForList(
  resortIds: string[],
  input: LiftTicketSearchInput,
): Promise<Record<string, ResortPriceSummary>> {
  if (
    !Array.isArray(resortIds) ||
    resortIds.length > MAX_LIST_CALCULATION_RESORTS ||
    !resortIds.every(
      id => typeof id === "string" && RESORT_ID_PATTERN.test(id),
    ) ||
    typeof input?.visitDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/u.test(input.visitDate) ||
    !Array.isArray(input.party) ||
    input.party.length > 50 ||
    (input.days !== undefined &&
      (!Array.isArray(input.days) || input.days.length > 31))
  ) {
    throw new Error("料金計算の条件が不正です。");
  }
  const uniqueIds = [...new Set(resortIds)];
  if (uniqueIds.length === 0) return {};
  const { ticketSourceIds } = await readPublicResortAccess();
  const seasonsByResortId = await getLiftTicketDataMap(
    uniqueIds.filter(id => ticketSourceIds.has(id)),
  );
  const results: Record<string, ResortPriceSummary> = {};
  for (const id of uniqueIds) {
    results[id] = summarizeResortPrice(seasonsByResortId.get(id) ?? [], input);
  }
  return results;
}

/** 公開中の施設を取得し，詳細がなければ null を返す． */
export async function getSkiResortById(
  id: string,
): Promise<(SkiResortDetailData & { liveCameraCount?: number }) | null> {
  const [[detail], cameraLists] = await Promise.all([
    readSkiResortDetails([id], { withMap: true }),
    // 「カメラ」のタブを詳細と同時に出す（後から足すとタブが詰め直されて跳ねる）。
    // カメラが読めなくても詳細は出し、タブを出さないだけにする
    getResortLiveCameraLists([id]).catch(error => {
      console.warn("ライブカメラを読めませんでした:", error);
      return [];
    }),
  ]);
  if (!detail) return null;
  return { ...detail, liveCameraCount: cameraLists[0]?.length ?? 0 };
}

const MAX_LINK_LIST_RESORT_IDS = 20;

/**
 * リンク一覧（リンクのタブ）を開いたときに読む。
 * リンクのテーブル（公式ページ・ツアー・割引）と、旧来のリンク文書の分をまとめて返す。
 * 営業状況・リフト券のURLは詳細データがすでに持っているので、ここでは読まない。
 */
async function getResortLinkList(
  resortIds: string[],
  linkSourceIds: ReadonlySet<string>,
): Promise<ResortLinkItem[]> {
  const ids = [...new Set(resortIds)];
  if (
    ids.length === 0 ||
    ids.length > MAX_LINK_LIST_RESORT_IDS ||
    ids.some(id => !RESORT_ID_PATTERN.test(id))
  )
    throw new Error("Invalid ids");
  const visibleIds = ids.filter(id => linkSourceIds.has(id));
  if (visibleIds.length === 0) return [];
  const [records, legacy] = await Promise.all([
    // リンクのテーブルが使えなくても、ほかのリンクは表示する
    findResortLinks(visibleIds).catch(error => {
      console.warn("リンクのテーブルを読めませんでした:", error);
      return [];
    }),
    readLegacyResortLinks(visibleIds),
  ]);
  return [
    ...records.map(
      ({ type, source, category, label, url, note, sortOrder }) => ({
        type,
        source,
        category,
        label,
        url,
        note,
        sortOrder,
      }),
    ),
    ...legacy.flatMap(links => legacyLinkItems(links)),
  ];
}

const MAX_LINK_LIST_RESORTS = 8;

/**
 * 複数のスキー場のリンク一覧を、スキー場ごとに分けて1回で返す（比較のリンク集）。
 * 1スキー場分は、結合元も含めたIDの組で渡す。結果は渡した順。
 */
export async function getResortLinkLists(
  resortIdGroups: string[][],
): Promise<ResortLinkItem[][]> {
  if (
    !Array.isArray(resortIdGroups) ||
    resortIdGroups.length === 0 ||
    resortIdGroups.length > MAX_LINK_LIST_RESORTS ||
    !resortIdGroups.every(Array.isArray)
  )
    throw new Error("Invalid ids");
  const { linkSourceIds } = await readPublicResortAccess();
  return Promise.all(
    resortIdGroups.map(ids => getResortLinkList(ids, linkSourceIds)),
  );
}

// 比較用の読み取りは数件ずつに限る。一度に大量のデータを取れる入口にしないため。
const MAX_COMPARE_DETAIL_IDS = 8;
const MAX_COMPARE_MAP_IDS = 4;

/** 比較で使う詳細を、地図（コース・リフトの形）抜きでまとめて返す */
export async function getSkiResortsForCompare(ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0 || unique.length > MAX_COMPARE_DETAIL_IDS)
    throw new Error("Invalid ids");
  return readSkiResortDetails(unique, { withMap: false });
}

/** 比較のゲレンデ表示に使う地図データ（コース・リフトの形と営業状況） */
export async function getResortMapDataForCompare(ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0 || unique.length > MAX_COMPARE_MAP_IDS)
    throw new Error("Invalid ids");
  const { sourceIdsByResort } = await readPublicResortAccess();
  const maps = await readResortMapDataByIds(
    unique.filter(id => sourceIdsByResort.has(id)),
  );
  const mapsById = new Map(maps.map(entry => [entry.id, entry]));
  return unique.map(id => mapsById.get(id) ?? { id, finalizedMapData: null });
}

/**
 * 同時表示の組の地図と、相手のスキー場の詳細。チェックを入れたときに読む。
 * 地図は自分を含む全スキー場分をまとめる。相手の詳細は SNS・料金・天気・投稿で
 * 使うので、重い地図は外して返す。
 */
export async function getSimultaneousView(resortId: string, groupId: string) {
  const { sourceIdsByResort } = await readPublicResortAccess();
  if (!sourceIdsByResort.has(resortId)) return null;
  const group = (await readDisplayGroupsForResort(resortId)).find(
    item => item.id === groupId,
  );
  if (!group) return null;
  // 相手ごとにリンク文書と営業集計を読み直さず，共通の読込を一度だけ行う．
  const publishedMembers = group.members.filter(member =>
    sourceIdsByResort.has(member.id),
  );
  if (publishedMembers.length < 2) return null;
  const partnerIds = publishedMembers
    .filter(member => member.id !== resortId)
    .map(member => member.id);
  const [ownMap, partnerDetails] = await Promise.all([
    publishedMembers.some(member => member.id === resortId)
      ? getFinalizedResortMapData(resortId)
      : null,
    readSkiResortDetails(partnerIds, { withMap: true }),
  ]);
  const byId = new Map(partnerDetails.map(detail => [detail.id, detail]));
  const members = publishedMembers.map(member => ({
    id: member.id,
    detail: byId.get(member.id),
    mapData: member.id === resortId ? ownMap : null,
  }));
  const partners = members.flatMap(member => {
    if (!member.detail) return [];
    const { finalizedMapData: _map, ...detail } = member.detail;
    return [detail];
  });
  return {
    communityResorts: members.map(member => {
      const map = member.detail?.finalizedMapData ?? member.mapData;
      return {
        id: member.id,
        name: (() => {
          const item = publishedMembers.find(item => item.id === member.id);
          return (
            item?.label ??
            getResortLabelName(
              member.id,
              item?.nameJa ?? member.id,
              item?.shortName,
            )
          );
        })(),
        courseIds: [
          ...new Set(
            (map?.courses?.features ?? []).map(feature => feature.groupId),
          ),
        ],
        liftIds: (map?.lifts?.features ?? []).map(feature => feature.id),
      };
    }),
    mapData: combineResortMaps(
      members.map(member =>
        member.detail
          ? member.detail.finalizedMapData
          : (member.mapData ?? null),
      ),
    ),
    conditions: partners.flatMap(partner =>
      (partner.currentConditions ?? []).filter(item => item.id === partner.id),
    ),
    partners,
  };
}
