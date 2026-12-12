import { refreshMapOperations } from "@/server/course-lift/operations";
import "server-only";

import { Prisma } from "@prisma/client";
import {
  type ResortSessionDays,
  sessionDaysEnd,
} from "@/features/lift-ticket/utils/sessionDays";
import {
  type OperatingPeriodRange,
  operatingSeasonStart,
  operatingToday,
} from "@/features/operating-status/model";
import { prisma } from "@/lib/prisma";
import { resolveSessionDaysDirect } from "@/server/lift-tickets/sessionDays";
import { findCurrentOperatingPeriodsDirect } from "@/server/operating-periods/repository";
import {
  type AdminSkiResortRecord,
  type AdminSkiResortUpdate,
  type AdminSkiResortUpdateResult,
  adminSkiResortRecordSchema,
  adminSkiResortUpdateSchema,
} from "@/server/ski-resorts/adminContract";
import { isPassProgramId } from "@/shared/passPrograms";
import {
  normalizeResortFeatureIds,
  type ResortFeatureId,
  type ResortFeatureLinks,
} from "@/shared/resortFeatures";
import {
  parseEvChargers,
  summarizeEvChargers,
} from "@/shared/utils/evChargers";
import {
  summarizeYukimaji,
  type YukimajiDocument,
} from "@/shared/utils/yukimajiSummary";
import { projectResort } from "./detailProjection";
import {
  findResortFeatureIdsDirect,
  findResortFeatureLinksDirect,
} from "./features";
import {
  mergeResortSummary,
  type ResortMergeRequest,
  type ResortMergeResult,
  type ResortUnlinkRequest,
  type ResortUnlinkResult,
  resortMergeRequestSchema,
  resortUnlinkRequestSchema,
} from "./mergeContract";
import { ensureMergedGeometryDocuments } from "./mergeGeometry";
import {
  type PublicSkiResortRecord,
  publicResortWhere,
  publicSkiResortSelect,
} from "./publicProjection";
import { readingRelationsSelect } from "./readingContract";

/** 公開処理に必要な施設 ID と，統合後も掲載を継続する資料の出どころを読む． */
export function findPublicResortSourcesDirect(): Promise<
  { id: string; sourceResortIds: string[] }[]
> {
  return prisma.skiResort.findMany({
    where: publicResortWhere,
    select: { id: true, sourceResortIds: true },
  });
}

export const resortDetailQuery = {
  // Legacy Weather JSON and LatestReport rows are not used by the detail UI.
  // Current operations and weather links are projected by their own services.
  select: publicSkiResortSelect,
} satisfies Prisma.SkiResortDefaultArgs;

export type SkiResortDetailRecord = PublicSkiResortRecord;

export type SkiResortMapRecord = Awaited<
  ReturnType<typeof findSkiResortsForMapDirect>
>[number];

const adminSkiResortSelect = {
  id: true,
  mergedIntoId: true,
  sourceResortIds: true,
  updatedAt: true,
  nameJa: true,
  nameEn: true,
  shortName: true,
  ...readingRelationsSelect,
  readingNeedsReview: true,
  isActive: true,
  prefecture: true,
  town: true,
  latitude: true,
  longitude: true,
  topElevation: true,
  baseElevation: true,
  verticalDrop: true,
  numberOfCourses: true,
  longestCourse: true,
  steepestSlope: true,
  beginnersCoursesPercent: true,
  intermediateCoursesPercent: true,
  advancedCoursesPercent: true,
  courseImages: true,
  typeNotPressed: true,
  typePressed: true,
  typeBump: true,
  angleMax: true,
  angleAvg: true,
  numberOfLifts: true,
  ropeways: true,
  gondolas: true,
  quadLifts: true,
  tripleLifts: true,
  pairLifts: true,
  singleLifts: true,
  otherLifts: true,
  liftCapacity: true,
  weekdayOpen: true,
  weekdayClose: true,
  weekendOpen: true,
  weekendClose: true,
  timesComment: true,
  website: true,
  skiersPercent: true,
  snowboardersPercent: true,
  sources: true,
  descriptionShort: true,
  descriptionLong: true,
  outlineImages: true,
  condition: true,
  status: true,
  review: true,
  evChargers: true,
} satisfies Prisma.SkiResortSelect;

type AdminSkiResortRow = Prisma.SkiResortGetPayload<{
  select: typeof adminSkiResortSelect;
}>;

const serializeAdminSkiResort = (
  resort: AdminSkiResortRow,
): AdminSkiResortRecord =>
  adminSkiResortRecordSchema.parse({
    ...resort,
    updatedAt: resort.updatedAt.toISOString(),
  });

/** ツアーの名寄せに必要な施設名，旧称，短縮名，都道府県だけを読む． */
export async function findTourMatchingResortsDirect(): Promise<
  {
    id: string;
    nameJa: string;
    shortName: string | null;
    prefecture: string;
    formerNames: { name: string }[];
  }[]
> {
  return prisma.skiResort.findMany({
    where: publicResortWhere,
    orderBy: { nameJa: "asc" },
    select: {
      id: true,
      nameJa: true,
      shortName: true,
      prefecture: true,
      formerNames: { select: { name: true }, orderBy: { position: "asc" } },
    },
  });
}

const mapResortSelect = {
  id: true,
  urlCode: true,
  mergedIntoId: true,
  sourceResortIds: true,
  nameJa: true,
  nameEn: true,
  shortName: true,
  ...readingRelationsSelect,
  prefecture: true,
  town: true,
  latitude: true,
  longitude: true,
  topElevation: true,
  baseElevation: true,
  verticalDrop: true,
  numberOfCourses: true,
  numberOfLifts: true,
  yukiMagiId: true,
  yukiMagi: { select: { tag: true } },
  evChargers: true,
  passPrograms: { where: { removedAt: null }, select: { programId: true } },
} satisfies Prisma.SkiResortSelect;

/** 結合先のスキー場には、結合元の分もまとめる */
const withSourceResorts = <T>(
  byResortId: ReadonlyMap<string, T[]>,
  resort: { id: string; sourceResortIds: string[] },
): T[] =>
  [resort.id, ...resort.sourceResortIds].flatMap(
    id => byResortId.get(id) ?? [],
  );

type MapResortRow = Prisma.SkiResortGetPayload<{
  select: typeof mapResortSelect;
}>;

/**
 * 地図・一覧には充電器・雪マジの中身を送らず、一覧カードに出す1行（無ければ null）だけを渡す。
 * 雪マジはリフト券データの yukimaji 欄を優先し、無ければ雪マジのテーブルの区分を出す。
 */
const projectMapResort = (
  { evChargers, yukiMagi, passPrograms, ...resort }: MapResortRow,
  yukimajiByResortId: Map<string, string>,
  featureIdsByResortId: Map<string, ResortFeatureId[]>,
  featureLinksByResortId: Map<string, ResortFeatureLinks>,
  operatingPeriodsByResortId: Map<string, OperatingPeriodRange[]>,
  sessionDaysByResortId: Map<string, ResortSessionDays>,
) => ({
  ...resort,
  /** 今季のナイター・早朝営業の実施日。料金データが無い・実施が無いスキー場は null */
  sessionDays:
    [resort.id, resort.sourceResortIds[0]]
      .map(id => (id ? sessionDaysByResortId.get(id) : undefined))
      .find(Boolean) ?? null,
  /** 絞り込みの「施設」の項目（src/shared/resortFeatures.ts の id）。スクールは一覧を組み立てる側で足す */
  featureIds: normalizeResortFeatureIds(
    withSourceResorts(featureIdsByResortId, resort),
  ),
  /** 施設の案内ページ。結合先に無い種類は結合元のページを使う。スクールは一覧を組み立てる側で足す */
  featureLinks: Object.assign(
    {},
    ...[resort.id, ...resort.sourceResortIds]
      .map(id => featureLinksByResortId.get(id))
      .reverse(),
  ) as ResortFeatureLinks,
  /** 人またはAIが入れた、今季の営業する期間。無ければクローラーの本数で営業を決める */
  operatingPeriods: withSourceResorts(operatingPeriodsByResortId, resort),
  /** 対象スキー場一覧に載っているシーズン券・キッズパス（src/shared/passPrograms.ts の id） */
  passProgramIds: [
    ...new Set(passPrograms.map(program => program.programId)),
  ].filter(isPassProgramId),
  evChargerSummary: summarizeEvChargers(parseEvChargers(evChargers)),
  yukiMagiSummary: resort.yukiMagiId
    ? ([resort.id, resort.sourceResortIds[0]]
        .map(id => (id ? yukimajiByResortId.get(id) : undefined))
        .find(Boolean) ??
      yukiMagi?.tag ??
      null)
    : null,
});

/** 今季のものだけ残す。前のシーズンのナイターを、今季あるものとして出さない */
const currentSessionDays = (
  days: ResortSessionDays,
  seasonId: string,
  seasonStart: string,
): ResortSessionDays | null => {
  const current = Object.fromEntries(
    Object.entries(days).filter(
      ([, value]) =>
        // 日が読めていないデータは、シーズンIDの年で今季かを見る
        (sessionDaysEnd(value) ?? `${seasonId.slice(0, 4)}-09-01`) >=
        seasonStart,
    ),
  );
  return Object.keys(current).length > 0 ? current : null;
};

/**
 * スキー場ごとに最新シーズンのリフト券データから、雪マジの1行と、
 * ナイター・早朝営業の実施日を作る。実施日は版ごとに計算結果を持つので、
 * ふだんはこの1本のSQLだけで済む。
 */
async function findLatestTicketSeasonExtrasDirect() {
  const rows = await prisma.$queryRaw<
    Array<{
      skiResortId: string;
      seasonId: string;
      version: number;
      yukimaji: YukimajiDocument;
    }>
  >`SELECT DISTINCT ON ("skiResortId") "skiResortId", "seasonId", version,
           data -> 'yukimaji' AS yukimaji
    FROM lift_ticket_seasons
    ORDER BY "skiResortId", "seasonId" DESC`;
  const sessionDays = await resolveSessionDaysDirect(rows);
  const seasonStart = operatingSeasonStart(operatingToday(new Date()));
  return {
    yukimajiByResortId: new Map(
      rows.flatMap(row => {
        const summary = summarizeYukimaji(row.yukimaji);
        return summary ? [[row.skiResortId, summary] as const] : [];
      }),
    ),
    sessionDaysByResortId: new Map(
      rows.flatMap(row => {
        const days = sessionDays.get(row.skiResortId);
        const current =
          days && currentSessionDays(days, row.seasonId, seasonStart);
        return current ? [[row.skiResortId, current] as const] : [];
      }),
    ),
  };
}

export async function findSkiResortsForMapDirect() {
  // 絞り込みに使う集計は、一覧と同じ読み出しに載せる（画面からの問い合わせを増やさない）
  const [
    rows,
    ticketExtras,
    featureIdsByResortId,
    featureLinksByResortId,
    operatingPeriods,
  ] = await Promise.all([
    prisma.skiResort.findMany({
      where: publicResortWhere,
      select: mapResortSelect,
      orderBy: { nameJa: "asc" },
    }),
    findLatestTicketSeasonExtrasDirect(),
    findResortFeatureIdsDirect(),
    findResortFeatureLinksDirect(),
    findCurrentOperatingPeriodsDirect(),
  ]);
  return rows.map(row =>
    projectMapResort(
      row,
      ticketExtras.yukimajiByResortId,
      featureIdsByResortId,
      featureLinksByResortId,
      operatingPeriods,
      ticketExtras.sessionDaysByResortId,
    ),
  );
}

export async function findSkiResortByIdDirect(
  id: string,
): Promise<SkiResortDetailRecord | null> {
  const source = await prisma.skiResort.findUnique({
    where: { id },
    select: { mergedIntoId: true },
  });
  const row = await prisma.skiResort.findFirst({
    where: {
      id: source?.mergedIntoId ?? id,
      isActive: true,
      mergedIntoId: null,
    },
    ...resortDetailQuery,
  });
  return row ? projectResort(row) : null;
}

export async function findYukiMagiListDirect() {
  return prisma.yukiMagi.findMany({ orderBy: { name: "asc" } });
}

export async function findSkiResortNamesDirect(ids?: string[]) {
  return prisma.skiResort.findMany({
    where: {
      ...publicResortWhere,
      ...(ids ? { id: { in: ids } } : {}),
    },
    select: { id: true, nameJa: true, shortName: true },
    orderBy: { id: "asc" },
  });
}

export async function findExistingSkiResortIdsDirect(ids: string[]) {
  if (ids.length === 0) return [];
  const resorts = await prisma.skiResort.findMany({
    where: { id: { in: ids } },
    select: { id: true },
  });
  return resorts.map(resort => resort.id);
}

export async function findAdminSkiResortsDirect(): Promise<
  AdminSkiResortRecord[]
> {
  const resorts = await prisma.skiResort.findMany({
    select: adminSkiResortSelect,
    orderBy: [{ isActive: "desc" }, { nameJa: "asc" }],
  });
  return resorts.map(serializeAdminSkiResort);
}

export async function readAdminSkiResortInTransaction(
  transaction: Prisma.TransactionClient,
  id: string,
): Promise<AdminSkiResortRecord | null> {
  const row = await transaction.skiResort.findUnique({
    where: { id },
    select: adminSkiResortSelect,
  });
  return row ? serializeAdminSkiResort(row) : null;
}

export async function updateAdminSkiResortDirect(
  id: string,
  expectedUpdatedAt: string,
  data: AdminSkiResortUpdate,
): Promise<AdminSkiResortUpdateResult> {
  return prisma.$transaction(transaction =>
    updateAdminSkiResortInTransaction(transaction, id, expectedUpdatedAt, data),
  );
}

export async function updateAdminSkiResortInTransaction(
  transaction: Prisma.TransactionClient,
  id: string,
  expectedUpdatedAt: string,
  data: AdminSkiResortUpdate,
): Promise<AdminSkiResortUpdateResult> {
  const expectedDate = new Date(expectedUpdatedAt);
  const nextUpdatedAt = new Date(
    Math.max(Date.now(), expectedDate.getTime() + 1),
  );

  const { nameRuby, formerNames, evChargers, ...scalars } = data;

  const update = await transaction.skiResort.updateMany({
    where: { id, updatedAt: expectedDate },
    data: {
      ...scalars,
      // null（未確認）は JSON の null ではなく列の NULL にする
      ...(evChargers === undefined
        ? {}
        : { evChargers: evChargers ?? Prisma.DbNull }),
      updatedAt: nextUpdatedAt,
    },
  });

  if (update.count === 0) {
    const current = await transaction.skiResort.findUnique({
      where: { id },
      select: { updatedAt: true },
    });
    return current
      ? {
          status: "conflict" as const,
          currentUpdatedAt: current.updatedAt.toISOString(),
        }
      : { status: "not_found" as const };
  }

  await transaction.skiResortRubySegment.deleteMany({
    where: { skiResortId: id },
  });
  await transaction.skiResortFormerName.deleteMany({
    where: { skiResortId: id },
  });
  if (nameRuby.length)
    await transaction.skiResortRubySegment.createMany({
      data: nameRuby.map((segment, position) => ({
        skiResortId: id,
        position,
        text: segment.text,
        ruby: segment.ruby ?? null,
      })),
    });
  for (const [position, entry] of formerNames.entries()) {
    await transaction.skiResortFormerName.create({
      data: {
        skiResortId: id,
        position,
        name: entry.name,
        reading: entry.reading ?? null,
        nameRuby: {
          create: (
            entry.nameRuby ??
            (entry.reading ? [{ text: entry.name, ruby: entry.reading }] : [])
          ).map((segment, segmentPosition) => ({
            position: segmentPosition,
            text: segment.text,
            ruby: segment.ruby ?? null,
          })),
        },
      },
    });
  }
  const resort = await transaction.skiResort.findUniqueOrThrow({
    where: { id },
    select: adminSkiResortSelect,
  });
  await refreshMapOperations(transaction, [id]);
  return { status: "updated", resort: serializeAdminSkiResort(resort) };
}

class MergeConflict extends Error {}

export async function mergeAdminSkiResortsDirect(
  rawRequest: ResortMergeRequest,
): Promise<ResortMergeResult> {
  const parsed = resortMergeRequestSchema.parse(rawRequest);
  try {
    return await prisma.$transaction(
      async transaction => {
        const rows = await transaction.skiResort.findMany({
          where: { id: { in: parsed.sources.map(source => source.id) } },
          select: { ...adminSkiResortSelect, yukiMagiId: true },
        });
        if (
          rows.length !== parsed.sources.length ||
          rows.some(row => row.mergedIntoId || row.sourceResortIds.length)
        )
          return { status: "invalid_sources" as const };
        if (
          await transaction.skiResort.findUnique({
            where: { id: parsed.id },
            select: { id: true },
          })
        )
          return { status: "id_exists" as const };
        const request = parsed;
        if (
          rows.some(
            row =>
              row.updatedAt.getTime() !==
              new Date(
                request.sources.find(source => source.id === row.id)
                  ?.expectedUpdatedAt ?? "",
              ).getTime(),
          )
        )
          return { status: "conflict" as const };
        const primary = rows.find(row => row.id === request.primaryId);
        if (!primary) return { status: "invalid_sources" as const };
        const members = rows.map(({ yukiMagiId: _yukiMagiId, ...row }) =>
          serializeAdminSkiResort(row),
        );
        const primaryMember = members.find(member => member.id === primary.id);
        if (!primaryMember) return { status: "invalid_sources" as const };
        const summary = mergeResortSummary(primaryMember, members);
        const {
          id: _id,
          updatedAt: _updated,
          mergedIntoId: _parent,
          sourceResortIds: _sources,
          ...editable
        } = summary;
        const {
          nameRuby: _ruby,
          formerNames: _former,
          // 結合先は代表のスキー場の充電器をそのまま引き継ぐ
          evChargers,
          ...scalars
        } = adminSkiResortUpdateSchema.parse(editable);
        const sourceResortIds = [
          request.primaryId,
          ...request.sources
            .map(source => source.id)
            .filter(id => id !== request.primaryId),
        ];
        const created = await transaction.skiResort.create({
          data: {
            ...scalars,
            evChargers: evChargers ?? Prisma.DbNull,
            id: request.id,
            nameJa: request.nameJa,
            nameEn: request.nameEn,
            shortName: null,
            readingNeedsReview: true,
            isActive: true,
            yukiMagiId: primary.yukiMagiId,
            sourceResortIds,
          },
          select: adminSkiResortSelect,
        });
        await ensureMergedGeometryDocuments(
          transaction,
          request.id,
          sourceResortIds.map(id => ({
            id,
            nameJa: members.find(member => member.id === id)?.nameJa ?? id,
          })),
        );
        for (const source of request.sources) {
          const result = await transaction.skiResort.updateMany({
            where: {
              id: source.id,
              updatedAt: new Date(source.expectedUpdatedAt),
              mergedIntoId: null,
            },
            data: {
              mergedIntoId: request.id,
              updatedAt: new Date(
                Math.max(
                  Date.now(),
                  new Date(source.expectedUpdatedAt).getTime() + 1,
                ),
              ),
            },
          });
          if (result.count !== 1) throw new MergeConflict();
        }
        const sources = await transaction.skiResort.findMany({
          where: { mergedIntoId: request.id },
          select: adminSkiResortSelect,
        });
        await refreshMapOperations(transaction, [
          request.id,
          ...sourceResortIds,
        ]);
        return {
          status: "created" as const,
          resort: serializeAdminSkiResort(created),
          sources: sources.map(serializeAdminSkiResort),
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 30_000,
      },
    );
  } catch (error) {
    if (
      error instanceof MergeConflict ||
      (error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034")
    )
      return { status: "conflict" };
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      return { status: "id_exists" };
    throw error;
  }
}

const bumpedUpdatedAt = (expected: Date) =>
  new Date(Math.max(Date.now(), expected.getTime() + 1));

const isRetryableConflict = (error: unknown) =>
  error instanceof MergeConflict ||
  (error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034");

/**
 * 完全統合を解除する。結合元は通常のスキー場に戻し、結合先は非公開にして残す。
 * 結合先の地図・料金・レビューは消さず、結合元の元の地図データもそのまま使える。
 */
export async function unlinkAdminSkiResortsDirect(
  rawRequest: ResortUnlinkRequest,
): Promise<ResortUnlinkResult> {
  const request = resortUnlinkRequestSchema.parse(rawRequest);
  const expected = new Date(request.expectedUpdatedAt);
  try {
    return await prisma.$transaction(
      async transaction => {
        const parent = await transaction.skiResort.findUnique({
          where: { id: request.id },
          select: { mergedIntoId: true, updatedAt: true },
        });
        if (!parent || parent.mergedIntoId)
          return { status: "not_linked" as const };
        if (parent.updatedAt.getTime() !== expected.getTime())
          return { status: "conflict" as const };
        const members = await transaction.skiResort.findMany({
          where: { mergedIntoId: request.id },
          select: { id: true, updatedAt: true },
        });
        if (!members.length) return { status: "not_linked" as const };
        for (const member of members) {
          const result = await transaction.skiResort.updateMany({
            where: {
              id: member.id,
              updatedAt: member.updatedAt,
              mergedIntoId: request.id,
            },
            data: {
              mergedIntoId: null,
              updatedAt: bumpedUpdatedAt(member.updatedAt),
            },
          });
          if (result.count !== 1) throw new MergeConflict();
        }
        const resort = await transaction.skiResort.update({
          where: { id: request.id },
          data: { isActive: false, updatedAt: bumpedUpdatedAt(expected) },
          select: adminSkiResortSelect,
        });
        const sources = await transaction.skiResort.findMany({
          where: { id: { in: members.map(member => member.id) } },
          select: adminSkiResortSelect,
        });
        await refreshMapOperations(transaction, [
          request.id,
          ...members.map(member => member.id),
        ]);
        return {
          status: "unlinked" as const,
          resort: serializeAdminSkiResort(resort),
          sources: sources.map(serializeAdminSkiResort),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (isRetryableConflict(error)) return { status: "conflict" };
    throw error;
  }
}
