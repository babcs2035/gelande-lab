-- ライブカメラの点検結果（点検スキルが書く。人の「掲載」isPublished とは別）
ALTER TABLE "resort_live_cameras"
  ADD COLUMN "healthStatus" VARCHAR(20),
  ADD COLUMN "healthReason" VARCHAR(300),
  ADD COLUMN "healthCheckedAt" TIMESTAMPTZ(3),
  ADD COLUMN "lastSeenAt" TIMESTAMPTZ(3),
  ADD COLUMN "hiddenAt" TIMESTAMPTZ(3);
