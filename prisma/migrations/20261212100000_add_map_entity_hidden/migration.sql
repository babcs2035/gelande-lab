-- コース・リフトを1本ずつ「表示しない」にする。行・形・名寄せは残し、公開の地図・一覧・集計から外す
ALTER TABLE "map_courses" ADD COLUMN "hiddenAt" TIMESTAMPTZ(3);
ALTER TABLE "map_lifts" ADD COLUMN "hiddenAt" TIMESTAMPTZ(3);
