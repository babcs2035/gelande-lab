---
name: update-ski-crawler-comment-news
description: スキー場の公式サイトを見て、営業について文章で書いてある場所（コメント）と、告知が項目で並ぶ場所（お知らせ一覧、または一覧のURLが無くてもトップページなどにある告知の枠）を決まった条件で調べ直し、営業情報クローラー（crawl_latest）がコメントを取り、お知らせの項目（題名・URL・日付）を返すように、コメントとお知らせの部分だけを直す。当日のコース・リフト・天気を公式が載せていないスキー場には、コメントとお知らせだけを読むクローラーを作る。コース・リフト・天気の取得には触らない。「コメントとお知らせを調べ直して」「クローラーにお知らせを足して」「コメントを取り損ねているスキー場を直して」「全スキー場のコメントとお知らせを小分けで進めて」「コメントとお知らせの続きをして」「お知らせが取れなくなったのを直して」のような依頼で使う。コース・リフト・天気を含めて作る・直すのは build-ski-resort-latest-crawler / fix-ski-resort-latest-crawler、変化を読んで一言ニュースを書くのは write-ski-resort-news-brief。
---

# コメントとお知らせの調査とクローラーの更新

一言ニュース（オープン決定・延期・営業休止など）の材料は、クローラーが毎回読む2つだけにする。

- **コメント**: 公式が営業について、その場に文章で書いているもの。
- **お知らせ**: 告知が項目（題名とリンク）で並ぶ場所から読んだ、項目の一覧。

クローラーは読んだものをそのまま返す。前回から変わったかはサーバーが機械的に比べ、変わったときだけ
AI が中身を読んで載せるかを決める（write-ski-resort-news-brief）。このSkillは「どこを読むか」を決め、クローラーに読ませる。

## 触る範囲

- 触るのは、クローラーの `comment` / `commentUrl` / `news` / `newsUrl` / `notPosted.comment` と、その読み取りだけ。
- **コース・リフト・天気の取得、待機の selector、名前の対応表、保存の条件には触らない。** 直す必要を見つけたら変更せず、報告して fix-ski-resort-latest-crawler へ回す。
- 調査の途中で、登録の無い当日のコース・リフト・天気の情報を見つけたら、調査ファイルの `statusInfo` に書いて報告する（実装は build-ski-resort-latest-crawler）。

## 正本と参照先

正本は `.shared/skills/update-ski-crawler-comment-news/`。`.agents/skills/` と `.claude/skills/` はシンボリックリンク。

| 必要なとき | 読むもの |
| --- | --- |
| コメント・お知らせと認める条件、登録しないもの、迷いやすい境目 | `references/place-rules.md` |
| クローラーの直し方・作り方（コードの形、触ってよい行） | `references/crawler-edits.md` |
| 担当エージェントへの依頼文と調査ファイルの形 | `references/agent-brief.md` |
| 進み具合・材料集め・試し読み・検査 | `scripts/comment-news.mjs`（`status` / `prepare` / `probe` / `check`） |

データ:
- 調査ファイル: `src/private/data/comment-news/<resortId>.json`（Git管理。1スキー場1ファイル）。
- クローラー: `src/private/scripts/crawl_latest/resorts/<resortId>.ts`。読み取りの共通部品は `shared/notices.ts`（`readNews` / `readNotice` / `joinComments` / `crawlNotices`）。
- 作業領域: `src/private/data/resorts-temporary/tmp/comment-news/<run-id>/`（Git管理外）。

道具は必ず tsx を付けて、リポジトリのルートで実行する（クローラーと同じ読み取り処理を使うため）。
コマンドは毎回この形で全部書く（変数に入れて `node --import tsx .claude/skills/update-ski-crawler-comment-news/scripts/comment-news.mjs status` のように呼ぶと、zsh では1語として扱われて失敗する）。

```bash
node --import tsx .claude/skills/update-ski-crawler-comment-news/scripts/comment-news.mjs <command>
```

## 結果の4通り

| 調査の結果 | クローラーがある | クローラーが無い |
| --- | --- | --- |
| コメントもお知らせもある | 両方を読むように直す | `crawlNotices` で両方を読むクローラーを作る |
| どちらか一方だけある | ある方を読むように直す | ある方だけを読むクローラーを作る |
| どちらも無い | 変えない（`unchanged`） | 作らない（`none`） |

「無い」は、`references/place-rules.md` の「無いと判断する前に見るページ」を全部開いたうえで決め、何を見たかを `evidence` に書く。

## モデルと分担

プロジェクトの `AGENTS.md` のコスト方針に従う（Claude Code では `sonnet`）。

| 作業 | 担当 | 成果物 |
| --- | --- | --- |
| 進み具合の確認・材料集め | 親（`status` / `prepare`） | `<run>/brief/<id>.json`、`<run>/before/<id>.ts` |
| 1バッチ（最大4スキー場）の調査とクローラーの編集 | サブエージェント sonnet / medium | 調査ファイル、クローラーの差分 |
| 検査 | 親（`check --run <run> --crawl`） | `<run>/check/*.txt` |
| 問題の解消、差分の確認、抜き取りの目視 | 親（直せないものだけ担当へ差し戻す） | 直した調査ファイル・クローラー |

同時に動かすのは最大2体。共有モジュール（`shared/<site>.ts`）を使うスキー場は、同じモジュールのスキー場を1つのバッチにまとめる。
複数バッチの依頼は、全バッチが終わるまで止めない。

## 手順

1. **進み具合を見て、材料を集める。**

   ```bash
   node --import tsx .claude/skills/update-ski-crawler-comment-news/scripts/comment-news.mjs status
   node --import tsx .claude/skills/update-ski-crawler-comment-news/scripts/comment-news.mjs prepare --ids <id,id> --run src/private/data/resorts-temporary/tmp/comment-news/<run-id>
   ```

   `--ids` の代わりに `--next 8` で未着手の先頭から選ぶ（クローラーのあるスキー場が先）。
   `prepare` は、公式サイト・登録済みのお知らせ一覧・クローラーのコメントとお知らせに関わる行・本番のいまのコメントを材料に書き、
   編集前のクローラーを `<run>/before/` に控える（あとで触った範囲を比べる）。

2. **調べる。** `references/agent-brief.md` の依頼文でバッチを渡す。担当は公式サイトを開き、`references/place-rules.md` の条件で
   コメントの場所とお知らせの場所を決め、`probe` で実際に読めることを確かめてから調査ファイルに書く。

   ```bash
   node --import tsx .claude/skills/update-ski-crawler-comment-news/scripts/comment-news.mjs probe --url <url> [--selector <項目のCSS>] [--filter 語,語] [--feed <RSSのURL>]   # お知らせの場所
   node --import tsx .claude/skills/update-ski-crawler-comment-news/scripts/comment-news.mjs probe --notice --url <url> --selector <文章を囲むCSS>                              # コメントの場所
   ```

3. **クローラーを直す・作る。** `references/crawler-edits.md` のとおりに、コメントとお知らせの部分だけを書く。

4. **検査する。**

   ```bash
   node --import tsx .claude/skills/update-ski-crawler-comment-news/scripts/comment-news.mjs check --ids <id,id> --run <run> --crawl
   ```

   - 調査ファイルの形、各場所の試し読み、調査ファイルとクローラーの一致を確かめる。
   - `--run` があれば、編集前との差分のうちコース・リフト・天気に触れた疑いのある行を出す。
   - `--crawl` は、クローラーを手元で1回実行し（本番へは送らない）、コメント・お知らせの件数・コース・リフト・天気の件数を出して、結果のファイルを消す。
   - `!` が問題、`?` は確かめる点（日付の無い枠、営業の語が無い文、題名が長い項目、クローラーの警告）。

5. **問題を解消する。** `!` をすべて直して 4 をやり直す。
   バッチごとに1スキー場は、親が公式サイトを開き、取れたコメント・項目が画面の表示と合っていること、
   営業の告知が出る場所を取り逃していないことを目で確かめる。`<run>/before/` との差分は全スキー場ぶん読む。

6. **型と書式を確かめる。** 触ったファイルを Biome で検査し、`mise run typecheck` を通す。

7. **報告する。** スキー場ごとに、コメントの場所・お知らせの場所（URLを省略せず全部）、`none` / `image_only` の根拠、
   作ったクローラー、`statusInfo`（build へ回すもの）、見つけたが触らなかったコース・リフト・天気の不具合、
   親が目で確かめたスキー場と `check` だけのスキー場の区別。

本番へは送らない。コミットとクローラーの配備のあと、定期実行で入る。
クローラーのファイルを単体で直接実行しない（`node --import tsx src/private/scripts/crawl_latest/resorts/<id>.ts`）。`.env.local` の `API_BASE_URL` が本番を指していると、実行結果が本番のAPIへ送られる。実行して確かめるのは `check … --crawl`（手元保存で走る）か、`node --import tsx scripts/runCrawlLatestBatch.ts --local-files --resort <id>` にする。
お知らせの項目は、本番のAPIが受け取れる版になっていれば保存され、古い版なら項目だけを外して送り直すので、コース・リフトの保存は止まらない。

## 完了条件

- 対象のどのスキー場にも調査ファイルがあり、`check --run <run> --crawl` の `!` が0件。
- コメント・お知らせの場所があるスキー場は、クローラーがそれを読み、実行結果に入っている。
- 編集前との差分に、コース・リフト・天気の取得を変えた行が無い（親が差分を読んで確かめた）。
- 「無い」としたスキー場は、見たページと根拠が `pages` / `evidence` にある。
- Biome と型チェックが通っている。

## 壊れたとき（週次の見回りから回ってきたとき）

クローラーの警告 `News source returned no items` / `Notice element was not found` / `News output is empty` は、
読む場所の作りが変わった合図。そのスキー場を `prepare` → 2〜7 でやり直す。

## 人に聞くとき

- 営業の告知が公式サイトに出ず、SNS にしか出ないスキー場が多いとき（手で投稿する対象にしてよいか）。
- 市町村のページが、そのスキー場の営業を告知しているのか、施設の案内だけなのか判断できないとき。

質問は各行にURLを付け、候補と自分の案を添える。
