import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  LiftTicketConflictError,
  type LiftTicketSeason,
  type LiftTicketSeasonSummary,
  type LiftTicketSeasonWrite,
  liftTicketSeasonSchema,
  liftTicketSeasonSummarySchema,
  liftTicketSeasonWriteSchema,
  mainLinkColumnsOfLiftTicket,
  statusOfLiftTicket,
} from "./contract";
import { applyOfferExclusions } from "./sourceCheckRules";

const SERIALIZABLE_TRANSACTION_ATTEMPTS = 3;

const summarySelect = {
  skiResortId: true,
  seasonId: true,
  status: true,
  version: true,
  updatedAt: true,
} satisfies Prisma.LiftTicketSeasonSelect;
const seasonSelect = {
  ...summarySelect,
  data: true,
} satisfies Prisma.LiftTicketSeasonSelect;

type SummaryRow = Prisma.LiftTicketSeasonGetPayload<{
  select: typeof summarySelect;
}>;
type SeasonRow = Prisma.LiftTicketSeasonGetPayload<{
  select: typeof seasonSelect;
}>;

const toSummary = (row: SummaryRow): LiftTicketSeasonSummary =>
  liftTicketSeasonSummarySchema.parse({
    resortId: row.skiResortId,
    seasonId: row.seasonId,
    status: row.status,
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
  });

const toSeason = (row: SeasonRow): LiftTicketSeason =>
  liftTicketSeasonSchema.parse({ ...toSummary(row), data: row.data });

export async function listLiftTicketSeasonsDirect(): Promise<
  LiftTicketSeasonSummary[]
> {
  const rows = await prisma.liftTicketSeason.findMany({
    select: summarySelect,
    orderBy: [{ skiResortId: "asc" }, { seasonId: "desc" }],
  });
  return rows.map(toSummary);
}

export async function getLiftTicketSeasonDirect(
  resortId: string,
  seasonId: string,
): Promise<LiftTicketSeason | null> {
  const row = await prisma.liftTicketSeason.findUnique({
    where: { skiResortId_seasonId: { skiResortId: resortId, seasonId } },
    select: seasonSelect,
  });
  return row === null ? null : toSeason(row);
}

/**
 * 公開画面用。指定スキー場の全シーズンを新しい順に返す。
 * 毎日の出典の点検で「前は公式に載っていたのに続けて消えた」Web・前売・早割の券は、
 * 販売終了として扱った写しを返す（保存されている本文は書き換えない。sourceCheckRules.ts）
 */
export async function findLiftTicketSeasonsDirect(
  resortIds: readonly string[],
): Promise<LiftTicketSeason[]> {
  if (resortIds.length === 0) return [];
  const [rows, excludedRows] = await Promise.all([
    prisma.liftTicketSeason.findMany({
      where: { skiResortId: { in: [...resortIds] } },
      select: seasonSelect,
      orderBy: [{ skiResortId: "asc" }, { seasonId: "desc" }],
    }),
    prisma.liftTicketOfferCheck.findMany({
      where: {
        skiResortId: { in: [...resortIds] },
        excludedAt: { not: null },
      },
      select: {
        skiResortId: true,
        seasonId: true,
        offerId: true,
        excludedAt: true,
      },
    }),
  ]);
  const excluded = new Map<string, Map<string, Date>>();
  for (const row of excludedRows) {
    if (!row.excludedAt) continue;
    const key = `${row.skiResortId}\u0000${row.seasonId}`;
    const offers = excluded.get(key) ?? new Map<string, Date>();
    offers.set(row.offerId, row.excludedAt);
    excluded.set(key, offers);
  }
  return rows.map(row => {
    const offers = excluded.get(`${row.skiResortId}\u0000${row.seasonId}`);
    return toSeason(
      offers
        ? {
            ...row,
            data: applyOfferExclusions(
              row.data as { offers?: Array<Record<string, unknown>> },
              offers,
            ) as Prisma.JsonValue,
          }
        : row,
    );
  });
}

export async function writeLiftTicketSeasonInTransaction(
  transaction: Prisma.TransactionClient,
  input: LiftTicketSeasonWrite,
): Promise<LiftTicketSeason> {
  const write = liftTicketSeasonWriteSchema.parse(input);
  const key = { skiResortId: write.resortId, seasonId: write.seasonId };
  const status = statusOfLiftTicket(write.data);
  const data = write.data as Prisma.InputJsonObject;
  // メインのリンクは文書が正本。保存のたびに列へ写す
  const mainLinks = mainLinkColumnsOfLiftTicket(write.data);
  const current = await transaction.liftTicketSeason.findUnique({
    where: { skiResortId_seasonId: key },
    select: { version: true },
  });
  const actualVersion = current?.version ?? null;
  if (actualVersion !== write.expectedVersion)
    throw new LiftTicketConflictError(actualVersion);
  const row = await transaction.liftTicketSeason.upsert({
    where: { skiResortId_seasonId: key },
    create: { ...key, status, data, ...mainLinks },
    update: { status, data, ...mainLinks, version: { increment: 1 } },
    select: seasonSelect,
  });
  // 人が料金データを保存し直したら、出典の点検の記録は数え直す（販売終了として扱っていた券も戻る）
  await transaction.liftTicketOfferCheck.deleteMany({ where: key });
  return toSeason(row);
}

/**
 * 読んだ時点の version と一致するときだけ保存する。
 * 管理画面と `mise run lift-ticket:publish` が同じ規則で競合を検出する。
 */
export async function writeLiftTicketSeasonDirect(
  input: LiftTicketSeasonWrite,
): Promise<LiftTicketSeason> {
  const write = liftTicketSeasonWriteSchema.parse(input);

  for (
    let attempt = 1;
    attempt <= SERIALIZABLE_TRANSACTION_ATTEMPTS;
    attempt++
  ) {
    try {
      return await prisma.$transaction(
        async transaction => {
          return writeLiftTicketSeasonInTransaction(transaction, write);
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          timeout: 30_000,
        },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        // 同じ未登録シーズンの並行作成は一意制約違反(P2002)になることがある。
        (error.code === "P2034" || error.code === "P2002") &&
        attempt < SERIALIZABLE_TRANSACTION_ATTEMPTS
      )
        continue;
      throw error;
    }
  }
  throw new Error("Serializable lift ticket transaction retry limit exceeded");
}
