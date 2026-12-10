-- 営業時間外の持ち越し。status は表示用の状態、officialStatus は公式のいまの状態。
-- statusBasis は status を公式から変えた理由（day = その日の営業）。
ALTER TABLE "map_courses"
  ADD COLUMN "officialStatus" TEXT,
  ADD COLUMN "statusBasis" TEXT;

ALTER TABLE "map_lifts"
  ADD COLUMN "officialStatus" TEXT,
  ADD COLUMN "statusBasis" TEXT;
