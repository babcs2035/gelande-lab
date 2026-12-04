# 未着手TODO: 当日の圧雪・非圧雪を地図に反映する

記録日: 2026-11-28。`origin/feat/refactoring` が main に入ってから着手する。

## やりたいこと

公式が当日の圧雪・非圧雪を出しているスキー場では、詳細の地図でその日の値を使って、非圧雪コースを破線で描く。

## 今の仕組み

- 地図の破線は、コースのGeoJSONに入っている固定の `piste` 属性から決めている（`src/features/map/maplibre/sources.ts` の `isUngroomedPiste`）。営業情報から変わるのは開閉だけ。
- 営業情報のコースには圧雪の欄が無い（`src/private/scripts/crawl_latest/shared/type.ts` の `Course` は `name` / `status` / `update` / `note`）。
- 暫定で、夏油高原は非圧雪OPENのコースの `note` に「非圧雪」と入れている（`src/private/scripts/crawl_latest/shared/geto-kogen-operations.ts`）。

## 必要な変更

1. `Course` に圧雪の欄を足し、取れるクローラーで埋める（夏油高原は `note` の「非圧雪」から移す）。
2. 本番APIの検証・保存とDBスキーマに足す。
3. 名称対応（latest-status-mapping）を通して地図のコースへ渡す。
4. 地図で、当日の値があれば固定の `piste` 属性より優先して描く。

2〜4 は `feat/refactoring` が変更している `prisma/schema.prisma`、`src/server/crawl-latest/`、`src/features/latest-status-mapping/`、`src/features/map/` と重なるので、ブランチが入る前には着手しない。
