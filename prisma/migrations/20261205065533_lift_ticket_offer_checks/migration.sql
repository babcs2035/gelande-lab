-- リフト券の券ごとに、料金がいまも公式の出典ページに載っているかを毎日確かめた記録。
-- 前は載っていたのに続けて見えなくなった Web・前売・早割の券は、公開時に販売終了として扱う。
-- CreateTable
CREATE TABLE "lift_ticket_offer_checks" (
    "skiResortId" TEXT NOT NULL,
    "seasonId" VARCHAR(9) NOT NULL,
    "offerId" VARCHAR(200) NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "lastFoundAt" TIMESTAMPTZ(3),
    "missingSince" TIMESTAMPTZ(3),
    "missingCount" INTEGER NOT NULL DEFAULT 0,
    "lastMissingAt" TIMESTAMPTZ(3),
    "excludedAt" TIMESTAMPTZ(3),
    "checkedAt" TIMESTAMPTZ(3) NOT NULL,
    "headline" BOOLEAN NOT NULL DEFAULT false,
    "name" TEXT NOT NULL DEFAULT '',
    "urls" JSON NOT NULL DEFAULT '[]',

    CONSTRAINT "lift_ticket_offer_checks_pkey" PRIMARY KEY ("skiResortId","seasonId","offerId")
);

-- CreateIndex
CREATE INDEX "lift_ticket_offer_checks_excludedAt_idx" ON "lift_ticket_offer_checks"("excludedAt");
