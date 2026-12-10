import "server-only";

import type { ResortOperatingPeriod } from "@prisma/client";
import {
  type OperatingPeriodRange,
  operatingSeasonStart,
  operatingToday,
} from "@/features/operating-status/model";
import { prisma } from "@/lib/prisma";
import {
  type OperatingPeriodRecord,
  type OperatingPeriodsWrite,
  type OperatingPeriodsWriteResult,
  UnknownOperatingPeriodResortError,
} from "./contract";

const toRecord = (row: ResortOperatingPeriod): OperatingPeriodRecord => ({
  id: row.id,
  resortId: row.skiResortId,
  startDate: row.startDate,
  endDate: row.endDate,
  label: row.label,
  sourceUrl: row.sourceUrl,
  evidence: row.evidence,
  editorKind: row.editorKind,
  updatedAt: row.updatedAt.toISOString(),
});

/** 始まりの早い順。始まりが無い（以前から営業）ものを先頭にする */
const periodOrder = [
  { startDate: { sort: "asc", nulls: "first" } },
  { endDate: { sort: "asc", nulls: "last" } },
] as const;

/** 管理画面の一覧。過去のシーズンの指定も返す */
export async function findOperatingPeriodsDirect(): Promise<
  OperatingPeriodRecord[]
> {
  const rows = await prisma.resortOperatingPeriod.findMany({
    orderBy: [{ skiResortId: "asc" }, ...periodOrder],
  });
  return rows.map(toRecord);
}

/**
 * 一覧の判定に使う、今季の期間だけをスキー場ごとに返す。
 * 一覧を読むたびに呼ぶので、日付の2列だけを読む。
 */
export async function findCurrentOperatingPeriodsDirect(
  now = new Date(),
): Promise<Map<string, OperatingPeriodRange[]>> {
  const seasonStart = operatingSeasonStart(operatingToday(now));
  const rows = await prisma.resortOperatingPeriod.findMany({
    where: {
      OR: [
        { endDate: { gte: seasonStart } },
        { endDate: null, startDate: { gte: seasonStart } },
      ],
    },
    select: { skiResortId: true, startDate: true, endDate: true },
  });
  const byResort = new Map<string, OperatingPeriodRange[]>();
  for (const { skiResortId, startDate, endDate } of rows) {
    const periods = byResort.get(skiResortId) ?? [];
    periods.push({ startDate, endDate });
    byResort.set(skiResortId, periods);
  }
  return byResort;
}

/** 1スキー場ぶんの指定をまとめて入れ替える */
export async function replaceOperatingPeriodsDirect(
  write: OperatingPeriodsWrite,
): Promise<OperatingPeriodsWriteResult> {
  return prisma.$transaction(async tx => {
    const resort = await tx.skiResort.findUnique({
      where: { id: write.resortId },
      select: { id: true },
    });
    if (!resort) throw new UnknownOperatingPeriodResortError(write.resortId);
    const existing = await tx.resortOperatingPeriod.findMany({
      where: { skiResortId: write.resortId },
      orderBy: [...periodOrder],
    });
    // 人が入れた指定は、AIの調査で黙って入れ替えない
    if (
      write.editorKind === "skill" &&
      !write.overwriteHuman &&
      existing.some(row => row.editorKind === "admin")
    )
      return { status: "kept_human", periods: existing.map(toRecord) } as const;
    await tx.resortOperatingPeriod.deleteMany({
      where: { skiResortId: write.resortId },
    });
    await tx.resortOperatingPeriod.createMany({
      data: write.periods.map(period => ({
        skiResortId: write.resortId,
        startDate: period.startDate,
        endDate: period.endDate,
        label: period.label,
        sourceUrl: period.sourceUrl,
        evidence: period.evidence,
        editorKind: write.editorKind,
        editorId: write.editorId,
      })),
    });
    const saved = await tx.resortOperatingPeriod.findMany({
      where: { skiResortId: write.resortId },
      orderBy: [...periodOrder],
    });
    return { status: "saved", periods: saved.map(toRecord) } as const;
  });
}
