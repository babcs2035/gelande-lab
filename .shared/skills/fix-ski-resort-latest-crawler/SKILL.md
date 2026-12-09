---
name: fix-ski-resort-latest-crawler
description: 既存のスキー場営業情報クローラーで、遷移・selector・抽出・バッチ実行時間・remote保存の失敗を調査して修正する。保存は成功していても、公式に載っているのにコース・リフト・天気の項目や欄が欠けている、状態が不明（null）のまま、出典URLが空、地図の名前と合わない、というデータの欠けも同じく直す（例: ヒラフのリフト状態が画像で出ていて読めていない）。直すときは、そのスキー場のコメントとお知らせの項目が取れているかも必ず点検する。対象を絞った修正に使い、新規作成や広範な公式情報調査ではbuild-ski-resort-latest-crawlerを使う。
---

# Ski Resort Latest Crawler の修正

`src/private/scripts/crawl_latest/resorts/<resort-id>.ts` の特定の不具合を、無関係な作業を保護しながら修正する。診断・修正の手順であり、remote環境の変更や根拠のない本番書き込みの許可ではない。

## 直す対象

不具合は2種類ある。どちらも同じ手順で直す。

| 種類 | 見つかり方 | 例 |
| --- | --- | --- |
| 失敗 | run が `FAILED` / `PARTIAL`、例外、timeout、POSTの失敗 | selector消失、遷移の失敗、保存の500 |
| 欠け | run は `SUCCESS` か警告付きで保存されているが、公式に載っている情報が結果に無い | 状態が `null`、カテゴリが空、出典URLが空、欄が `null` |

欠けの合図は警告のコードと結果の中身に出る。`node .claude/skills/triage-ski-crawler-health/scripts/crawler-health.mjs check --run <作業dir> --ids <resort-id>` で直近の警告を見る。

| 合図 | 疑うこと |
| --- | --- |
| `MAPPING.OPERATION_STATUS_MISSING` / `SERVER_VALIDATION.OPERATION_STATUS_MISSING` / `OPERATION_STATUS_UNKNOWN`、`unexpected status`・`Unknown ... status` の警告 | 状態を画像・class・`data-*`・`alt` で出しているのに文字だけ読んでいる、または凡例に無い文言を変換表に入れていない |
| `CAPABILITY.MISSING_*` | capability台帳が「営業期間中は載る」とする欄・地点を取れていない |
| `MAPPING.OPERATION_MISSING` / `mapping-gap` | 地図のコース・リフト名と取れた名前が合わない（名前の変更、行の取りこぼし、対応表の不足） |
| 公式ページには一覧があるのに `courses` / `lifts` が `[]`、`weather` が `{}`、`courseUrl` / `liftUrl` が空 | 一覧の場所・作りの変更、別タブ・別ページへの移動、取得の分岐（`if`）で読んでいない |
| 一部の行だけ `status: null`・名前が欠ける | 行ごとに作りが違う（区画見出し、分割線、画像と文字の混在） |

ユーザーが「〇〇のリフトが不明になっている」「コースが出ていない」と画面から指摘した場合も欠けとして扱い、警告が無くても調べる。

## 手順

1. 対象ソース、git status、既存差分全体を編集前に読む。ユーザーの変更を保護し、dirtyなファイルをreset・checkout・上書きしない。診断のrunが記録したsource hash/revisionと現在のソースを照合してから原因を帰属させる。
2. 本番で失敗・警告・欠けが出ている場合は、再現や修正の前に、その本番runに紐づく保存DOMを取得して実際のHTMLを確認する。`mise run crawl:diagnostics:pull -- --run-id <失敗run-id>` を使う。`--resort <id>` は最新の警告run（冬季検証を含む）を選ぶため、対象障害のrun ID・日時・sourceModeが一致するか確かめる。run/issue、所要時間、要求/遷移先URL、selector、HTTP状態、ソースハッシュと保存DOMを照合し、確認したrun ID・artifact ID・ローカルパスを根拠として残す。DBにはrun/issue/DOMの参照情報、HTML本体はAPI側の非公開volumeにgzipで保存される。期限切れ・保存失敗・ブラウザ起動前の失敗・API保存自体の失敗ではDOMがないこともあるので、取得できない理由を記録し、現行ページの再取得を失敗時DOMの代わりに確認済みとしない。秘密値を出力しない。
3. 遅延・失敗箇所がnavigation（`goto`/load）、selector待機、抽出、ローカルバッチ上限、POST/remote API、サーバー永続化/現在値反映のどこかを特定する。ブラウザ抽出とAPI保存を別に扱う。APIのメモリ上の`Saved`表示は永続化の根拠にせず、run・カテゴリデータ・admin/current値を個別に確認する。
   API保存が500なら、送信済みpayloadとサーバー検証後のstate・validationState・eligibleForCurrentを、Prisma定義だけでなく適用済みSQLのCHECK制約とも照合する。LIVEだけ失敗しアーカイブは通る場合、現在値の採用条件がDB制約と一致するか確認する。再現はローカルの一時テーブルや隔離DBで行い、アーカイブ扱いや空データの捏造で本番の制約を回避しない。
4. 失敗selectorと抽出値を、保存済みrendered DOMおよび公式ページと照合する。
   欠けの場合は、結果の各カテゴリ・各行（名前・状態・`note`・`update`・出典URL）を、保存DOMと現行の公式ページに並べて、公式にあって結果に無いものを1つずつ挙げる。それぞれについて、公式が本当に出していないのか（夜間・開業前・休止日・`notPosted` の根拠あり）、出しているのに読めていないのかを分ける。前者は直さず、根拠の文言・日時を報告する。後者を直す。
   - 状態を画像・class・`data-*` で出すページは、`src` のファイル名・`alt`・class・凡例を確かめて対応表を作る。今見えている1種類（夜間なら全部「休止」など）だけで表を作らず、営業中の保存DOM・冬季アーカイブ・凡例で他の状態の識別子も確かめる。確かめられなかった識別子は `null` のまま警告し、冬季再調査TODOに書く。詳しくは[実装ガイドの「状態」](../build-ski-resort-latest-crawler/references/implementation-guidelines.md#状態)と「画像天気」。
   - 一覧が空・出典URLが空なら、取得の分岐とselectorが今の公式ページの場所を指しているかを見る。場所が変わっていれば [url-discovery](../build-ski-resort-latest-crawler/references/url-discovery.md) で探し直す。
   - 名前が地図と合わないなら、公式の名前の変更か、行の取りこぼしかを分ける。対応表（`liftNameMap` 等）で直すのは、同じ施設だと公式の資料で確かめられたものだけ。季節性が関わる場合、冬季アーカイブと現行冬季情報を別々に確認する。根拠なく旧シーズンの在庫を新シーズンへ流用しない。
   全体の営業可否を個別コース・リフトへ展開していないか、`全体` 等の架空項目を作っていないかも確認する。個別状態が非掲載ならカテゴリと専用出典URLを空にし、公式の総括表示は出典付きコメントへ移す。詳細は[実装ガイドの「全体営業表示だけのページ」](../build-ski-resort-latest-crawler/references/implementation-guidelines.md#全体営業表示だけのページ)を参照する。同様の実装の一覧調査では、resortsとsharedの両方を検索し、全体可否からの推測、架空項目、公式が対象を明示する状態表を区別する。調査だけを依頼されたスキー場は変更しない。
5. 根拠に沿って最小限のコード変更を行う。対象要素が存在するが遅れて読み込まれる実測がある場合だけtimeoutを延長する。DOMに存在しないselectorの待ち時間は延ばさない。季節限定情報が未確認なら冬季再調査TODOを残すか更新する。
   コース紹介カードの状態欄が消えた場合は、公式のコース図・SVGの `data-name` と状態class・凡例も照合する。ほうだいぎでは紹介カードの `.label` が無くても、図の各線に `is-active` / `is-ready` / `is-close` がある。取得しやすい紹介文 `.desc` を当日の備考へ入れない。分割線は同名コースごとに照合し、開閉混在・未知状態・図や名称の欠落を実際の抽出経路で回帰テストする。ニュース先頭記事を当日コメントへ代用しない。
6. コメントとお知らせを点検する。直す対象が別の箇所でも、そのスキー場の調査ファイル（`src/private/data/comment-news/<resort-id>.json`）と、クローラーの `comment` / `news` を必ず見る。
   - 調査ファイルが無い、またはクローラーがお知らせの項目（`news`）を返していない: [update-ski-crawler-comment-news](../update-ski-crawler-comment-news/SKILL.md) の条件（`references/place-rules.md`）で調べ、コメントとお知らせを読むように足す。
   - 調査ファイルがある: `node --import tsx .claude/skills/update-ski-crawler-comment-news/scripts/comment-news.mjs check --ids <resort-id> --crawl` を実行し、`!` を0件にする。警告 `News source returned no items` / `Notice element was not found` は、読む場所の作りが変わった合図なので場所を調べ直す。
   - コメント・お知らせの読み取りは、コース・リフト・天気の保存を止めない作りのままにする（`shared/notices.ts` の共通部品を使い、保存の条件に入れない）。
7. [build-ski-resort-latest-crawler](../build-ski-resort-latest-crawler/SKILL.md) の適用可能な検証要件に従い、ソース/DOM/状態、失敗経路、永続化を独立して検証する。まず現行公式DOMと抽出を確認し、次に想定失敗の診断を確認し、その後remote run・保存カテゴリ・admin/current値を確認する。ローカル結果やHTTP応答だけで永続化確認を代替しない。アーカイブや異常注入結果を現行値として扱わせない。各段階の結果と未確認事項を分けて報告する。
   欠けを直した場合は、直す前と後の件数（`status: null` の行数、空だったカテゴリ・欄）を並べて報告し、次の定時実行の後に `crawler-health.mjs check --ids <resort-id>` で同じ警告のコードが消えたことを確かめる。消えるのを待っている間は「本番で直った」と書かない。

## 適用範囲と運用上の制約

- コメントとお知らせだけを直す依頼（取り損ね、項目が取れない、場所の変更）は [update-ski-crawler-comment-news](../update-ski-crawler-comment-news/SKILL.md) を使う。そのSkillはコース・リフト・天気に触らない。
- DOM抽出、状態、出典URL、冬季アーカイブ検証、クローラー固有の検証要件は[build-ski-resort-latest-crawler](../build-ski-resort-latest-crawler/SKILL.md)を正とする。実装マニュアルを重複させず、関連箇所を読む。
- 調査メモ・診断取得物・補助資料は`src/private/data/resorts-temporary/tmp/<resort-id>-audit/`、DOMは既存の`crawl_latest_dom/<resort-id>/`、実行ログは`logs/`に置く。再利用スクリプトは`src/private/scripts/`で管理する。
- 範囲の狭い検索・抽出・定型JSON/コード編集は、`gpt-6-luna` lowのサブエージェントを優先し、複数資料の照合はmediumを使う。通常1体、独立作業がある場合のみ最大2体とし、子から再委譲しない。原因判断、差分保護、独立検証は親が担う。使えない場合や難しい場合は直接続行する。
- API token、cookie、DB接続文字列などの秘密値を表示しない。POST失敗時は同条件の盲目的な再試行を止め、観測結果を報告する。原因調査のための独立した読み取り、別モード、ローカル検証は続けてよい。remote再試行は新しい診断根拠と理由が得られてから判断する。永続化したと断定しない。

## GALA湯沢の事例

このスキー場または同じ季節性selector問題に限り、[references/gala-yuzawa.md](references/gala-yuzawa.md)を読む。既知のtimeout証拠と、原因未確認のremote API失敗を区別している。
