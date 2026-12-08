-- スキー場のライブカメラ（1カメラ=1行）。映像・画像そのもののURL、埋め込みの可否、地図上の位置を持つ。
-- CreateTable
CREATE TABLE "resort_live_cameras" (
    "id" TEXT NOT NULL,
    "skiResortId" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "url" TEXT NOT NULL,
    "pageUrl" TEXT,
    "embedPolicy" VARCHAR(20) NOT NULL,
    "policyUrl" TEXT,
    "policyQuote" VARCHAR(500),
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "heading" DOUBLE PRECISION,
    "positionSource" VARCHAR(20),
    "note" VARCHAR(500),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "editorKind" VARCHAR(20) NOT NULL,
    "editorId" VARCHAR(100),
    "checkedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resort_live_cameras_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "resort_live_cameras_skiResortId_url_key" ON "resort_live_cameras"("skiResortId", "url");

-- CreateIndex
CREATE INDEX "resort_live_cameras_skiResortId_sortOrder_idx" ON "resort_live_cameras"("skiResortId", "sortOrder");

-- AddForeignKey
ALTER TABLE "resort_live_cameras" ADD CONSTRAINT "resort_live_cameras_skiResortId_fkey" FOREIGN KEY ("skiResortId") REFERENCES "ski_resorts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
