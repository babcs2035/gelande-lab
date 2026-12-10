-- スキー場が営業する期間の指定（人またはAIが入れる。1件 = 1期間）
CREATE TABLE "resort_operating_periods" (
    "id" TEXT NOT NULL,
    "skiResortId" TEXT NOT NULL,
    "startDate" VARCHAR(10),
    "endDate" VARCHAR(10),
    "label" VARCHAR(40),
    "sourceUrl" TEXT,
    "evidence" TEXT,
    "editorKind" VARCHAR(20) NOT NULL,
    "editorId" VARCHAR(100),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resort_operating_periods_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "resort_operating_periods_skiResortId_idx" ON "resort_operating_periods"("skiResortId");

ALTER TABLE "resort_operating_periods" ADD CONSTRAINT "resort_operating_periods_skiResortId_fkey" FOREIGN KEY ("skiResortId") REFERENCES "ski_resorts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 一覧の絞り込みに使う集計を、インデックスだけで読めるようにする
CREATE INDEX "resort_links_type_skiResortId_idx" ON "resort_links"("type", "skiResortId");
CREATE INDEX "map_lifts_archivedAt_resortId_type_speed_idx" ON "map_lifts"("archivedAt", "resortId", "type", "speed");
