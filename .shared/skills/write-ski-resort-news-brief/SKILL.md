---
name: write-ski-resort-news-brief
description: スキー場のコメントが前回から変わった・お知らせに新しい項目が出た、という変化を1件受け取り、中身を読んで、一言ニュースとして載せるかを決め、載せるなら題名・一文のまとめ・出典・裏で持つ種類のタグ・明るい／暗いの別を書く。オープン・休止・再開・終了の一言では、絞り込みの「営業中」を決める営業する期間（resort_operating_periods）も、その知らせに合わせて書き直して反映する。初めて見る・久しぶりに見るスキー場では、変わった文だけでなくページ全体から、いまの営業の姿（今季もう開いたか・いま滑れるか・休止中か・いつ開くか）を読み取って期間を書く。「この変化を読んで一言にして」「コメントの変化を一言ニュースにして」「新しいお知らせを載せるか判断して」「変化の箱を処理して」「一言ニュースを書いて」「ニュースに合わせて営業状況を更新して」「オープン日・休止・終了を営業する期間に入れて」のような依頼や、サーバーが変化を検知したときの自動実行で使う。読む場所を決めてクローラーに読ませるのは update-ski-crawler-comment-news。
---

# 変化を読んで一言ニュースを書く

変化は、本番のアプリが5分ごとに機械的に見つけて「変化の箱」（`resort_news_changes`）に入れる。材料は3つ。
クローラーのコメント、クローラーのお知らせの項目、公式SNS（Instagram・Facebook・Threads）の投稿（公式のAPIで取る。設定があるSNSだけ）。
このスキルは箱から判断待ちの変化を取り出し（`pull`）、1件ずつ読んで判断を書き、検査して返す（`push`）。
返した判断は、その場で一言ニュースとして掲載され、営業する期間も書き直される。

入力は変化1件、出力は判断1件。オープン・休止・再開・終了の一言を書いたときは、営業する期間も同じ判断の中で書き直す。短く終える。
初めて見る・久しぶりに見るスキー場（`firstLook: true`）は別で、前回の記録を当てにできないので、載せる・載せないに関わらずページを読み、いまの営業の姿を確かめて期間を書く。ただし、書くと決めたものは、出典のページ全体を読んでから書く（変わった文だけで書くと、いつの話か・前提が何かを取り違える）。モデルはいちばん安いもの（Claude Code では `haiku`）でよい。

## 入力（変化ファイル）

`<run>/changes/<changeId>.json`

```json
{
  "changeId": "nozawa-onsen-news-20261126T0905",
  "resortId": "nozawa-onsen",
  "resortName": "野沢温泉スキー場",
  "shortName": "野沢",
  "place": "comment | news",
  "detectedAt": "2026-11-26T09:05:00+09:00",
  "firstLook": false,
  "sourceUrls": ["https://..."],
  "before": "前回のコメント（無ければ null）",
  "after": "今回のコメント",
  "newItems": [{ "title": "…", "url": "https://…", "date": "2026-11-26" }],
  "published": [{ "kind": "open_planned", "title": "…", "summary": "…", "publishedAt": "2026-11-20" }],
  "operatingPeriods": [{ "startDate": "2026-11-28", "endDate": null, "label": null, "editorKind": "skill" }],
  "crossCheck": {
    "courseUrls": ["https://…/lift-and-trail-status/"],
    "liftUrls": ["https://…/lift-and-trail-status/"],
    "commentUrls": ["https://…（お知らせの変化のときだけ）"],
    "courses": { "total": 60, "open": 12, "partial": 0, "closed": 48, "unknown": 0, "openNames": ["…"], "update": "2026/12/8(火) 9:26 現在", "savedAt": "…" },
    "lifts": { "total": 18, "open": 4, "partial": 0, "closed": 14, "unknown": 0, "openNames": ["…"], "update": "…", "savedAt": "…" },
    "comment": "いまのコメント（お知らせの変化のときだけ）"
  }
}
```

- `place: "comment"` は `before` / `after`、`place: "news"` は `newItems` を使う。
  箱から取り出した変化は、コメントの変化に `newItems` が付くこともある（同じスキー場の変化は1件にまとめる）。両方を見る。
- `newItems` のうち `source` が `"instagram"`・`"facebook"`・`"threads"` の項目は公式SNSの投稿で、`text` に本文が入っている。
  本文は `pull` が `<run>/pages/<changeId>.txt` に先に入れるので、投稿のページは開かない（`evidence` は本文から抜き出し、`sourceUrl` は投稿のURL）。
  画像の中の文字は読めていない。本文に日付や内容が無い投稿（「詳しくは画像で」）では書かない。
- 箱から取り出した変化には `boxId`（箱の中の番号）と `revision`（読んだ時点の版）が付く。判断ファイルには写さなくてよい。
- `firstLook: true` は、このスキー場を初めて見る、または前に見てから間が空いている、という印。前回のコメントも、出ている一言も、期間も当てにできない。
- `published` は、そのスキー場でいま出ている一言（重ねて出さないために見る）。
- `operatingPeriods` は、そのスキー場の今季の営業する期間のいまの中身（無ければ `[]`）。
  今季の期間が1件でもあるスキー場は、期間の中の日だけ営業、外の日は休業と表示される。無いスキー場は、クローラーのコース・リフトの本数で決まる。
- `crossCheck` は、書こうと決めたときに照らし合わせる材料。クローラーが最後に保存したコース・リフトの状況と、その出典のページ。
  お知らせの変化では、いまのコメントとその出典のページも入る。営業情報の無いスキー場では空。

## 手順

0. **箱から取り出す。** 変化ファイルを直接渡された依頼では飛ばす。

   ```bash
   node .claude/skills/write-ski-resort-news-brief/scripts/brief.mjs status                                  # 箱の件数と、公式SNSの取得の様子
   node .claude/skills/write-ski-resort-news-brief/scripts/brief.mjs pull --run <run> [--limit 20] [--detect]  # 判断待ちを <run>/changes/ に置く
   ```

   - `<run>` は `src/private/data/resorts-temporary/tmp/news-brief/<日付-連番>`。
   - 新しい知らせ（差分の変化）が先、初めて見るスキー場があとに出てくる。1回に取り出す数は `--limit`（既定20）。
   - `--detect` は、取り出す前に本番で比べ直しを1回走らせる（ふだんは5分ごとに自動で走っている）。
   - `~` の付いた変化は、前に取り出したあとで材料が足されたもの。前の判断は消えているので、読み直して書く。
   - 複数件あるときは、AGENTS.md の方針どおり、判断を書く作業を安いモデルのサブエージェントへ小分けで渡してよい（1体に4〜6件）。検査（`check`）と返す操作（`push`）は親が行う。

1. **変化を読む。**
   - コメント: `before` と `after` を比べ、増えた・変わった文だけを見る。
   - お知らせ: `newItems` の題名を見る。新しい項目は題名の語で選ばずに全部入っているので、営業に関わらない項目も混ざる。
     題名だけで営業に関わらないと分かる項目（イベント・食事・宿泊・採用・問い合わせ先）は、ここで外す。
     題名だけでは中身が分からない項目（「おトク。」「今週末について」「12/19(土)〜」「『土日も全休』」）は外さず、3 で開いて読む。
2. **書くかどうかを決める。** `references/writing-rules.md` の「載せる・載せない」に当てはめる。ここではまだページを開かない。
   はっきり載せないと決まったら、`publish: false` を書いて終える。
   書こうと決めたもの、迷うもの（営業案内が今季初めてのオープンを兼ねていそう、など）は、次へ進む。
   `firstLook: true` の変化は、載せないと決めても次へ進む（ページを読んで、いまの営業の姿と期間を決めるため）。
3. **元のページと、照らし合わせるページを読む。** 変わった文や題名だけで書かない。
   コマンドはリポジトリのルートで、下の形のまま全部書いて実行する。

   ```bash
   node .claude/skills/write-ski-resort-news-brief/scripts/brief.mjs read --run <run> --change <changeId>                 # コメントの変化
   node .claude/skills/write-ski-resort-news-brief/scripts/brief.mjs read --run <run> --change <changeId> --url <項目のURL>  # お知らせの変化
   ```

   `read` は次のページを順に開き、全部の文を表示して保存する（同じURLは1回だけ）。

   | 変化 | 元のページ | 照らし合わせるページ |
   | --- | --- | --- |
   | コメント | コメントの出典（`sourceUrls`） | コースとリフトの出典 |
   | お知らせ | 書こうと決めた項目の記事（`--url`） | コースとリフトの出典、コメントの出典 |

   - 表示された文を、変化と関係なさそうな部分も含めて、上から下まで読む。`crossCheck` の数（開いているコース・リフト）も見る。
   - 確かめることは `references/writing-rules.md` の「書く前に確かめること」。
   - 営業の状況と合わない、もう古い、食い違いがあって決められない、と分かったら書くのをやめ、`publish: false` と理由を書く。
   - ページを開けないときは確かめられないので載せない（`reason` に「出典を開けない」と書く。次の変化でまた試される）。
   - WebFetch などの要約で済ませない。要約は文を作り替えることがある。
   - 読んだページだけでは決められないとき（コメントがページに出ていない、いつから営業しているかが書いていない）は、
     同じ公式サイトのトップ・お知らせ・営業案内のページを `--url <URL>` で足して読む（何回でも足せる）。`firstLook: true` では、分かるまで読む。
4. **書く。** `references/writing-rules.md` の「書き方」で題名・一文のまとめ・種類・明暗・出典・根拠を決める。
   1つの変化から書くのは1件まで（いちばん大事なもの）。
   種類がオープン・休止・再開・終了（`open_*`・`opened`・`suspended`・`resumed`・`close_*`・`closed`）なら、
   同じファイルの「営業する期間」で `operatingPeriods` も書く。入力の `operatingPeriods` を写し、この知らせが告げた日だけを動かす。
   `firstLook: true` の変化は、種類や載せる・載せないに関わらず、同じ節の「初めて見るとき」で、いまの営業の姿を `operatingCheck` に、それに合う期間を `operatingPeriods` に書く。
5. **出力して検査する。** `<run>/briefs/<changeId>.json` に書き、検査を通す。

   ```bash
   node .claude/skills/write-ski-resort-news-brief/scripts/brief.mjs check --run <run>
   ```

   `!` は直す。直せない（根拠の原文に日付や数が無い）なら `publish: false` にする。
   期間を書いた判断には、いまの期間からの差分が `期間: + 12/26〜 ／ - 12/19〜` の形で出る。知らせの中身と合っているかを見る。
6. **返す。** 箱から取り出した変化（`pull`）のときに行う。

   ```bash
   node .claude/skills/write-ski-resort-news-brief/scripts/brief.mjs push --run <run> --dry   # 送る中身を見る
   node .claude/skills/write-ski-resort-news-brief/scripts/brief.mjs push --run <run>         # 本番へ返す
   ```

   - 検査を通った判断だけを返す。載せる判断は一言ニュースとして掲載され（同じ系列の前の一言は入れ替わる）、`operatingPeriods` を書いた判断は営業する期間も書き直される。載せない判断は、変化を判断済みにするだけ。
   - 判断の無い変化・検査の問題が残る判断は返さない。箱に残り、次の回にまた出てくる。
   - `!`「読んだあとに材料が足された」は、`pull` で読み直して判断し直す。
   - `?`「人が入れた期間がある」「判断のあとに期間が変わっていた」は、一言は掲載済みで、期間だけ書かれていない。差分を報告に書き、人が管理画面 `/admin/operating-status` で直す。
   - 返した結果は `<run>/pushed/` に残る（同じ判断を2回返さない）。
   - 箱から取り出した変化では、次の手順7（`periods`）は行わない（期間は `push` が書く）。

7. **営業する期間を反映する（箱を通さないとき）。** `sample` で作った変化や、直接渡された変化で、期間を書いた判断があるときだけ行う。

   ```bash
   node .claude/skills/write-ski-resort-news-brief/scripts/brief.mjs periods --run <run>
   mise run operating-periods:publish -- <resortId...>           # 本番との差分を見る
   mise run operating-periods:publish -- <resortId...> --apply   # 反映する
   ```

   - `periods` は、検査を通った判断の期間を本番のいまの期間と比べ、変わるスキー場だけ `src/private/data/operating-periods/<resortId>.json` に書いて、続けて打つコマンドを表示する（本番へは書かない）。
     動かした期間の出典と根拠には、その一言の `sourceUrl` と `evidence` が入る。変わらない期間は出典ごとそのまま残る。
   - 差分が知らせの中身どおりなら `--apply` で反映する。依頼が「書いて確かめるだけ」なら差分まで。
   - `?` のスキー場は人が管理画面で期間を入れている。ファイルは書かれないので、表示された差分を報告に書き、人が管理画面 `/admin/operating-status` で直す。

## 出力（判断ファイル）

```json
{
  "changeId": "nozawa-onsen-news-20261126T0905",
  "resortId": "nozawa-onsen",
  "publish": true,
  "reason": "オープン日の延期を公式が告知した",
  "kind": "open_delayed",
  "tone": "dark",
  "title": "野沢 28日オープン延期",
  "summary": "11月28日に予定していたオープンを、積雪不足のため延期し、新しい日程は未定としている。",
  "eventDate": "2026-11-28",
  "sourceUrl": "https://…/news/8981/",
  "evidence": "根拠にした原文をそのまま抜き出した一節",
  "context": "ページのほかの部分から使った・確かめた一節（そのまま抜き出す。無ければ null）",
  "pageCheck": "ページ全体を読んで確かめたこと（例: 営業期間の欄は12/19〜で、延期の告知と食い違わない）",
  "replaces": null,
  "operatingCheck": null,
  "operatingPeriods": []
}
```

- 載せないときは `publish: false` と `reason` だけを書き、ほかは `null`（`firstLook: true` のときは、載せなくても `operatingCheck` と `operatingPeriods` を書く）。
- `kind` は画面に出さないタグ、`tone` は色（`bright` 明るい・`dark` 暗い・`neutral` どちらでもない）。
- `sourceUrl` は、その事実が書いてあるページ。コメントなら `sourceUrls` のどれか、お知らせなら読んだ項目のURL。
- `evidence` は変わったコメントか読んだページから、`context` は読んだページから、そのまま抜き出す。題名とまとめの数字は、この2つ（お知らせは項目の題名・日付も）にあるものだけ。
- `pageCheck` は、元のページのほかの部分と、照らし合わせるページ（コース・リフト・コメント）を読んで何を確かめたかを一言で書く。
- `replaces` は、`published` のうちこの一言で古くなるものの `kind`（オープン予定 → オープン延期 など）。無ければ `null`。
- `operatingPeriods` は、この知らせのあとの今季の営業する期間の全部（`startDate`・`endDate`・`label`）。
  オープン・休止・再開・終了の種類と、`firstLook: true` の変化では必ず配列で書く（変わらなければ入力のまま、期間が無くなるなら `[]`。上の例は、延期で新しい日が未定なので、28日からの期間を外した形）。ほかは `null`。
  足した・動かした期間の根拠は、一言の `evidence`・`context` と `sourceUrl`。日付が別のところに書いてあるとき、載せないときは、期間ごとに `evidence`（その日付が書いてある原文の一節）と `sourceUrl`（読んだページ）を付ける。
  始まりの日と終わりの日が別の知らせに書いてあるとき（オープンの知らせと休止の知らせ）は、期間の `evidence` に2つの一節を「…」でつないで書く。
- `operatingCheck` は、`firstLook: true` のときに書く、いまの営業の姿の一言（例: 「北エリアが11/28から営業中でリフト2本が動いている。南エリアは12/18まで見送り」）。ほかは `null`。

## 試すとき

本番の箱を通さずに試すときの手順。手元の確認用サーバーの箱で試すときは、環境変数 `BRIEF_API_BASE_URL`・`BRIEF_API_BEARER_TOKEN` で接続先を差し替える。

本番のいまのコメントから、変化ファイルを作って試せる（前回が無い初回の変化として作る）。

```bash
node .claude/skills/write-ski-resort-news-brief/scripts/brief.mjs sample --ids <id,id> \
  --run src/private/data/resorts-temporary/tmp/news-brief/<run-id>
```

本番APIが止まっているときは `--local` を付ける。クローラーを手元で1回ずつ動かして同じ形の変化ファイルを作る（本番へは何も送らない）。
いまの営業する期間は読めないので `[]` として作られる。判断ファイルを書いたら `periods --run <run> --local` で、本番を読まずに期間のファイルまで書いておける。
本番APIが戻ったら `mise run operating-periods:publish -- <resortId...>` で本番との差分を見て、`--apply` で反映する（人が入れた期間があるスキー場は、ここで入れ替えずに止まる）。

## 見回りの仕組み（変化の箱）

- 比べるのは本番のアプリ（`src/server/news-watch/`）。5分ごとに、クローラーのいまのコメント・お知らせと、公式SNSのまだ読んでいない投稿を、前回見た中身（`resort_news_watermarks`）と比べる。
  - コメントは行ごとに比べ、見たことのない行に営業に関わる語（オープン・休止・再開・終了・延期・延長・滑走可・雪不足など）があれば変化にする。
    毎日書き直される行（今日の日付・天気・積雪だけが違う）は、見たことのある行として扱う。延期先の日付だけが変わった行は新しい行として拾う。
  - お知らせは、見たことのない項目を全部変化にする（題名の語では選ばない。語の無い題名の営業の告知があるため）。
    載せるかは、このスキルが題名と中身を読んで決める。1件の変化に入れる項目は20件までで、超えたら題名に営業・料金・積雪の語が無い古い項目から外れる。
  - 公式SNSの投稿は、本文に営業に関わる語がある投稿だけを変化にする（ハッシュタグだけの行は数えない）。
  - 記録が無い・14日より長く見ていないスキー場は `firstLook: true` にして、いまのコメント全体とお知らせの上から5件を渡す。
  - 語と比べ方の決まりは `src/server/news-watch/material.ts`（テストは同じ場所の `material.test.ts`）。拾い漏れ・拾いすぎを見つけたら、ここを直す。
- 読む場所を増やすのはスキル `update-ski-crawler-comment-news`（クローラーがコメント・お知らせを返すようにする）。クローラーが返していないスキー場は、公式SNSの投稿だけが材料になる。
- Instagramは Meta の公式API（Business Discovery）。本番の環境変数 `INSTAGRAM_GRAPH_USER_ID`（自分のプロアカウントのID）と `INSTAGRAM_GRAPH_TOKEN` が要る。無ければ取りに行かない（`status` に「未設定」と出る）。
  見回るアカウントは、リンク文書（`SkiResortLinks.json`）の `instagramUrls`。スクール・レンタル店・観光協会・自治体のアカウントは外す（`src/server/news-watch/instagramAccounts.ts`）。
- Facebookはページの投稿（`/{ページ}/posts`）。環境変数 `FACEBOOK_GRAPH_TOKEN` が要る。見回るページはリンク文書の `facebookUrls`。
  自分が管理していないページを読むには、Meta の審査で Page Public Content Access（ビジネス認証つき）が通っている必要がある。通るまでは権限のエラーで止まり、1時間休む。
- Threadsはプロフィールの投稿（`/profile_posts`）。環境変数 `THREADS_GRAPH_TOKEN` が要る。見回るプロフィールはリンク文書の `threadsUrls`。
  他人のプロフィールを読むには、Meta の審査（`threads_profile_discovery`）が通っている必要があり、読めるのは公開でフォロワー100人以上のプロフィールだけ。回数は24時間に1,000回まで。
- 取得の本体は `src/server/news-watch/social.ts`、SNSごとのURLの見分け方と応答の読み方は `socialPlatforms.ts`。FacebookとThreadsは、審査が通っていないので実際のAPIではまだ試していない。
  1時間あたりの回数に上限があるので、3日以内に投稿のあるアカウントは約1時間おき、ほかは3〜12時間おきに回す。読めないアカウント（プロアカウントでない・非公開）は1週間外す。
- このスキルを定期的に走らせる仕組み（1時間ごとなど）は、アプリの外に置く。アプリの中ではAIを呼ばない。

## まだつながっていないもの

- 画像の中の文字（SNSの画像だけの告知、公式サイトの画像のお知らせ）は読まない。
- コース・リフトの本数の変化（全部閉じた・今季初めて開いた）からは、まだ変化を作らない。`crossCheck` で照らし合わせるだけ。
- 載せる条件と文の決まりは仮のもの。ユーザーが決め直したら `references/writing-rules.md` だけを直す。

## 完了条件

- 変化1件につき判断ファイルが1件あり、`check` の `!` が0件。
- 箱から取り出した変化は `push` で返してあり、`!` が0件。`?`（期間を書かなかったスキー場）は報告に書いてある。
- 載せる一言はどれも、元のページと照らし合わせるページを `read` で読んでから書いている（`<run>/pages/<changeId>.txt` が残る）。
- 載せる一言の日付・数・固有名は、すべて `evidence` / `context` の原文にある。
- `firstLook: true` の変化は、載せる・載せないに関わらずページを読み、`operatingCheck` と `operatingPeriods` を書いている。
- オープン・休止・再開・終了の一言には `operatingPeriods` があり、`periods` の `!` が0件。変わる期間は本番との差分を見て、反映まで頼まれていれば `--apply` 済み。人が入れた期間で止まったスキー場は報告に書いてある。
