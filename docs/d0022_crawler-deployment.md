# 専用クローラーの配備と実行

`gelande-lab-crawler` はアプリとは別の Ubuntu x64 ホストで動く．GitHub Actions は専用イメージを配備し，コンテナ内の `node-cron` が巡回を開始する．収集したデータの検証・保存と診断 DOM の保管はアプリの内部 API が担う．

## 配備設定

GitHub Environment `crawler` に，Tailscale 上の接続先を `CRAWLER_DEPLOY_HOST`，配備ディレクトリの絶対パスを `CRAWLER_DEPLOY_TARGET` として登録する．SSH のユーザーと鍵には既存の `DEPLOY_USER` と `DEPLOY_KEY` を使う．Tailscale の認証情報，GHCR の読み取り資格情報，公開 API の URL も既存の本番配備と共用する．

クローラー用のトークンは既存の API トークンから用途を指定して導出し，巡回に必要な内部 API にだけ受け付ける．アプリ用の API トークンや DB 接続文字列は専用ホストへ渡さない．

CI は private submodule の固定リビジョンから `linux/amd64` のイメージを作り，非公開の GHCR に保存する．アプリの配備が成功してから，クローラー用 Compose と検証済みのイメージを別ホストへ配備する．本番運転の初回は，旧営業情報クローラーを停止し，新しい内部 API の疎通と対象を絞った手動実行を確認してから専用コンテナの cron を有効にする．

## 実行時刻と稼働確認

| ジョブ | JST | cron |
| --- | --- | --- |
| `crawl-latest` | 00・03・06・09・12・15・18・21 時の 0 分 | `0 */3 * * *` |
| `lift-ticket-source-check`，`yukimaji`，`tour-links` | 毎日 03:30 | `30 3 * * *` |

以下はクローラーのホストで実行する．`status` で直近の実行枠と状態，`logs` で次回の予定と終了理由を確認できる．失敗を調べるときは，対象ジョブと枠を指定して実行する．

```sh
docker logs --tail 100 gelande-lab-crawler
docker exec gelande-lab-crawler node --import tsx scripts/crawler/cli.ts status
docker exec gelande-lab-crawler node --import tsx scripts/crawler/cli.ts run crawl-latest -- --resort rusutsu-resort
docker exec gelande-lab-crawler node --import tsx scripts/crawler/cli.ts run tour-links --slot 2026-12-07T03:30:00+09:00
```

上の施設指定の例は保存先 API へ結果を反映する．03:00 の営業情報は現行で約 2 時間かかり，03:30 の 3 ジョブと重なる．営業情報が次の 06:00 枠までに終わることと，4 ジョブがすべて終了することを初回配備後に確認する．

`pause` で新しいジョブの開始を止め，`drain` で実行中のジョブの終了を待つ．`check` は内部 API の疎通を確認し，`resume` は定期ジョブの起動を再開する．停止中に対象を絞って確認するときは `run <job> --while-paused` を使う．

基本情報・ゲレンデ情報・旧天気・予報・積雪深・降雪量・旧営業レポート・AMeDAS はジョブ名を指定して手動で実行する．`run all` は従来の一括実行の対象を順番に起動する．`run pass-programs` は既定で差分を表示し，`-- --apply` を渡すと反映する．`run weekly` は点検レポートを出力する．
