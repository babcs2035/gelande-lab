import { Prisma } from "@prisma/client";

export type MapOperationWrite = {
  id: string;
  /** 表示用の状態。営業時間外の持ち越しで公式と違うことがある */
  status: string | null;
  /** 公式のいまの状態 */
  officialStatus: string | null;
  /** status を公式から変えた理由（day）。変えていなければ null */
  statusBasis: string | null;
  statusName: string | null;
  latestNote: string | null;
  officialUpdatedAt: string | null;
  statusObservedAt: Date | null;
  statusSnapshotId: string | null;
  statusSourceUrls: string[];
  hasStatusSource: boolean;
};

/** 項目数に比例するDB往復を避け、カテゴリごとにまとめて反映する。 */
export async function writeMapOperations(
  tx: Prisma.TransactionClient,
  kind: "course" | "lift",
  rows: MapOperationWrite[],
) {
  if (!rows.length) return;
  const table =
    kind === "course" ? Prisma.sql`"map_courses"` : Prisma.sql`"map_lifts"`;
  const values = rows.map(
    row => Prisma.sql`(
    ${row.id}::text, ${row.status}::text, ${row.officialStatus}::text,
    ${row.statusBasis}::text, ${row.statusName}::text,
    ${row.latestNote}::text, ${row.officialUpdatedAt}::text,
    ${row.statusObservedAt}::timestamptz, ${row.statusSnapshotId}::text,
    ${row.statusSourceUrls.length ? Prisma.sql`ARRAY[${Prisma.join(row.statusSourceUrls)}]::text[]` : Prisma.sql`ARRAY[]::text[]`}, ${row.hasStatusSource}::boolean
  )`,
  );
  await tx.$executeRaw(Prisma.sql`
    UPDATE ${table} AS target SET
      "status" = incoming.status, "officialStatus" = incoming.official_status,
      "statusBasis" = incoming.basis, "statusName" = incoming.name,
      "latestNote" = incoming.note, "officialUpdatedAt" = incoming.published,
      "statusObservedAt" = incoming.observed, "statusSnapshotId" = incoming.snapshot,
      "statusSourceUrls" = incoming.urls, "hasStatusSource" = incoming.has_source,
      "updatedAt" = NOW()
    FROM (VALUES ${Prisma.join(values)})
      AS incoming(id, status, official_status, basis, name, note, published, observed, snapshot, urls, has_source)
    WHERE target.id = incoming.id
  `);
}

export type OperationSummaryWrite = {
  skiResortId: string;
  hasMap: boolean;
  courseTotal: number | null;
  courseActive: number | null;
  liftTotal: number | null;
  liftActive: number | null;
  courseCountSource: string;
  liftCountSource: string;
  /** 滑走距離（m）。斜面距離が無い線は水平距離で代える */
  courseDistanceTotal: number | null;
  /** ○・△のコースの滑走距離（m）。営業状況の出典が無ければ null */
  courseDistanceOpen: number | null;
  /** 状況が分かる（○△×）コースの滑走距離（m）。一覧の分母。営業状況の出典が無ければ null */
  courseDistanceKnown: number | null;
  courseDistanceFallbackLines: number;
  courseDistanceMissingLines: number;
  /** 地図のコースの最高・最低標高（m）。コースに標高が無ければ null */
  mapTopElevation: number | null;
  mapBaseElevation: number | null;
  /** ○・△のコースだけの最高・最低標高（m） */
  mapOpenTopElevation: number | null;
  mapOpenBaseElevation: number | null;
  calculationVersion: number;
};

export async function writeOperationSummaries(
  tx: Prisma.TransactionClient,
  rows: OperationSummaryWrite[],
) {
  if (!rows.length) return;
  const values = rows.map(
    row => Prisma.sql`(
    ${row.skiResortId}::text, ${row.hasMap}::boolean,
    ${row.courseTotal}::integer, ${row.courseActive}::integer,
    ${row.liftTotal}::integer, ${row.liftActive}::integer,
    ${row.courseCountSource}::text, ${row.liftCountSource}::text,
    ${row.courseDistanceTotal}::integer, ${row.courseDistanceOpen}::integer,
    ${row.courseDistanceKnown}::integer,
    ${row.courseDistanceFallbackLines}::integer, ${row.courseDistanceMissingLines}::integer,
    ${row.mapTopElevation}::integer, ${row.mapBaseElevation}::integer,
    ${row.mapOpenTopElevation}::integer, ${row.mapOpenBaseElevation}::integer,
    ${row.calculationVersion}::integer, NOW()
  )`,
  );
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO "ski_resort_operation_summaries"
      ("skiResortId", "hasMap", "courseTotal", "courseActive", "liftTotal", "liftActive",
       "courseCountSource", "liftCountSource", "courseDistanceTotal", "courseDistanceOpen",
       "courseDistanceKnown", "courseDistanceFallbackLines", "courseDistanceMissingLines", "mapTopElevation", "mapBaseElevation",
       "mapOpenTopElevation", "mapOpenBaseElevation", "calculationVersion", "updatedAt")
    VALUES ${Prisma.join(values)}
    ON CONFLICT ("skiResortId") DO UPDATE SET
      "hasMap" = EXCLUDED."hasMap", "courseTotal" = EXCLUDED."courseTotal",
      "courseActive" = EXCLUDED."courseActive", "liftTotal" = EXCLUDED."liftTotal",
      "liftActive" = EXCLUDED."liftActive", "courseCountSource" = EXCLUDED."courseCountSource",
      "liftCountSource" = EXCLUDED."liftCountSource",
      "courseDistanceTotal" = EXCLUDED."courseDistanceTotal", "courseDistanceOpen" = EXCLUDED."courseDistanceOpen",
      "courseDistanceKnown" = EXCLUDED."courseDistanceKnown",
      "courseDistanceFallbackLines" = EXCLUDED."courseDistanceFallbackLines",
      "courseDistanceMissingLines" = EXCLUDED."courseDistanceMissingLines",
      "mapTopElevation" = EXCLUDED."mapTopElevation", "mapBaseElevation" = EXCLUDED."mapBaseElevation",
      "mapOpenTopElevation" = EXCLUDED."mapOpenTopElevation",
      "mapOpenBaseElevation" = EXCLUDED."mapOpenBaseElevation",
      "calculationVersion" = EXCLUDED."calculationVersion",
      "updatedAt" = EXCLUDED."updatedAt"
  `);
}
