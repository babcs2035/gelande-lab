-- 状況が分かる（○△×）コースの滑走距離。一覧の「滑走できる距離/状況が分かる距離」の分母
-- （営業情報と対応付いていないコースを分母に入れない）。
-- 既存の行は calculationVersion が古いので、読み取り時に再集計されて埋まる
ALTER TABLE "ski_resort_operation_summaries"
  ADD COLUMN "courseDistanceKnown" INTEGER;
