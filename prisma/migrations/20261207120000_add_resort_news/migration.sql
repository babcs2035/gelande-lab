-- スキー場の一言ニュース（オープン決定・営業休止など。1件=1行）。
-- 掲載中（published かつ期限内）のものだけを、一覧のカード・詳細・比較に出す。
-- CreateTable
CREATE TABLE "resort_news" (
    "id" TEXT NOT NULL,
    "skiResortId" TEXT NOT NULL,
    "kind" VARCHAR(30) NOT NULL,
    "date" VARCHAR(10),
    "reason" VARCHAR(20),
    "text" VARCHAR(40) NOT NULL,
    "body" VARCHAR(200),
    "sourceUrl" TEXT,
    "status" VARCHAR(20) NOT NULL,
    "origin" VARCHAR(20) NOT NULL,
    "detector" VARCHAR(20),
    "confidence" DOUBLE PRECISION,
    "evidence" TEXT,
    "editorId" VARCHAR(100),
    "publishedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resort_news_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "resort_news_status_expiresAt_idx" ON "resort_news"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "resort_news_skiResortId_status_idx" ON "resort_news"("skiResortId", "status");

-- AddForeignKey
ALTER TABLE "resort_news" ADD CONSTRAINT "resort_news_skiResortId_fkey" FOREIGN KEY ("skiResortId") REFERENCES "ski_resorts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
