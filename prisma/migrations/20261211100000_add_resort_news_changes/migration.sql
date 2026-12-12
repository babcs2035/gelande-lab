-- 一言ニュースの材料の変化（変化の箱）。AIの判断待ちを1スキー場1行で持つ
CREATE TABLE "resort_news_changes" (
    "id" TEXT NOT NULL,
    "skiResortId" TEXT NOT NULL,
    "place" VARCHAR(20) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "firstLook" BOOLEAN NOT NULL DEFAULT false,
    "before" TEXT,
    "after" TEXT,
    "newItems" JSONB,
    "sourceUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "judgment" JSONB,
    "resortNewsId" TEXT,
    "detectedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ(3),

    CONSTRAINT "resort_news_changes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "resort_news_changes_status_detectedAt_idx" ON "resort_news_changes"("status", "detectedAt");
CREATE INDEX "resort_news_changes_skiResortId_status_idx" ON "resort_news_changes"("skiResortId", "status");

ALTER TABLE "resort_news_changes" ADD CONSTRAINT "resort_news_changes_skiResortId_fkey" FOREIGN KEY ("skiResortId") REFERENCES "ski_resorts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 変化を比べるための「前回見た中身」（スキー場・場所ごとに1行）
CREATE TABLE "resort_news_watermarks" (
    "skiResortId" TEXT NOT NULL,
    "place" VARCHAR(20) NOT NULL,
    "text" TEXT,
    "seenKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "contentHash" CHAR(64),
    "seenAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "resort_news_watermarks_pkey" PRIMARY KEY ("skiResortId", "place")
);

CREATE INDEX "resort_news_watermarks_place_seenAt_idx" ON "resort_news_watermarks"("place", "seenAt");

ALTER TABLE "resort_news_watermarks" ADD CONSTRAINT "resort_news_watermarks_skiResortId_fkey" FOREIGN KEY ("skiResortId") REFERENCES "ski_resorts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 公式SNSから取った投稿（1投稿=1行）
CREATE TABLE "resort_social_posts" (
    "id" TEXT NOT NULL,
    "skiResortId" TEXT NOT NULL,
    "platform" VARCHAR(20) NOT NULL,
    "username" VARCHAR(100) NOT NULL,
    "postId" VARCHAR(100) NOT NULL,
    "permalink" TEXT NOT NULL,
    "caption" TEXT,
    "mediaType" VARCHAR(30),
    "mediaUrl" TEXT,
    "postedAt" TIMESTAMPTZ(3) NOT NULL,
    "fetchedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumedAt" TIMESTAMPTZ(3),

    CONSTRAINT "resort_social_posts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "resort_social_posts_platform_postId_skiResortId_key" ON "resort_social_posts"("platform", "postId", "skiResortId");
CREATE INDEX "resort_social_posts_consumedAt_skiResortId_idx" ON "resort_social_posts"("consumedAt", "skiResortId");
CREATE INDEX "resort_social_posts_skiResortId_postedAt_idx" ON "resort_social_posts"("skiResortId", "postedAt");

ALTER TABLE "resort_social_posts" ADD CONSTRAINT "resort_social_posts_skiResortId_fkey" FOREIGN KEY ("skiResortId") REFERENCES "ski_resorts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 公式SNSのアカウントごとの取得の記録
CREATE TABLE "resort_social_accounts" (
    "platform" VARCHAR(20) NOT NULL,
    "username" VARCHAR(100) NOT NULL,
    "fetchedAt" TIMESTAMPTZ(3) NOT NULL,
    "lastPostedAt" TIMESTAMPTZ(3),
    "note" VARCHAR(300),
    "skipUntil" TIMESTAMPTZ(3),

    CONSTRAINT "resort_social_accounts_pkey" PRIMARY KEY ("platform", "username")
);

CREATE INDEX "resort_social_accounts_platform_fetchedAt_idx" ON "resort_social_accounts"("platform", "fetchedAt");

-- AIが書いた一言（題名＋一文）の明暗。null は種類のラベル＋一言
ALTER TABLE "resort_news" ADD COLUMN "tone" VARCHAR(10);
