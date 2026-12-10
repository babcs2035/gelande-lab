---
name: collect-ski-live-cameras
description: スキー場の公式サイトと公式YouTubeから、ゲレンデのライブカメラの「映像・画像そのもののURL」（YouTubeの配信URL、定期更新される静止画のURL、配信プレーヤーのURL）をカメラ1台ずつ集め、埋め込みを禁じる規定があるか（サイトポリシー・利用規約・カメラのページの注意書き）を調べて、埋め込むか・リンクだけにするかを決め、1スキー場×1JSONへ整理して検査し、resort_live_cameras へ反映する。「ライブカメラを集めて」「ライブカメラのURLを調べて」「〇〇スキー場のライブカメラを登録して」「全スキー場のライブカメラを小分けで調べて」「ライブカメラの続きをして」「埋め込み禁止のスキー場を調べて」「映らなくなったライブカメラを直して」のような依頼で使う。カメラの地図上の位置は管理画面（/admin/live-cameras）で人が置く。カメラが載っているページへのリンクだけを集めるのは collect-ski-resort-official-links。
---

# ライブカメラの収集

スキー場詳細の「カメラ」のタブと地図に、ライブカメラを1台ずつ出す。
このSkillは、カメラ1台ごとの「映像・画像そのもののURL」と「埋め込んでよいか」を、公式サイトから集める。

## 正本と参照先

このSkillの正本は `.shared/skills/collect-ski-live-cameras/`。`.agents/skills/` と `.claude/skills/` はシンボリックリンク。

| 必要なとき | 読むもの |
| --- | --- |
| 種類ごとのURLの取り方・埋め込みの可否の決め方・座標・迷いやすい境目 | `references/camera-rules.md` |
| 担当エージェントへの依頼文と収集ファイルの形 | `references/agent-brief.md` |
| 進み具合・材料集め・検査 | `scripts/live-cameras.mjs`（`status` / `prepare` / `audit`） |
| 形式の検査・本番との差分・反映 | `mise run live-cameras:publish -- <id...>`（`--check` で形式だけ、`--apply` で反映） |

データ:
- 収集ファイル: `src/private/data/live-cameras/<resortId>.json`（Git管理）。反映するのはこのファイルだけ。
  形の正本は `src/features/live-cameras/surveyFile.ts`。
- 反映先: 本番DBの `resort_live_cameras`（1カメラ=1行）。データAPI経由で、そのスキー場の自動の行を入れ替える。
  人が管理画面で直した行と、人が置いた位置は入れ替えない（同じ地点名でURLだけ変わったカメラには、置いた位置を引き継ぐ）。
- 位置: 管理画面 `/admin/live-cameras` で人が地図に置く。このSkillは、配信元のデータに座標が入っていたときだけ書く。
- 作業領域: `src/private/data/resorts-temporary/tmp/live-cameras/<run-id>/`（Git管理外）。

## 集めるもの

公式サイト（運営会社・自治体・エリアの公式サイト）が「ライブカメラ」として載せているゲレンデの映像と、公式のYouTubeチャンネルのライブ配信。
カメラ1台（1地点）を1項目にする。同じページに3台並んでいれば3項目。

| 種類 `kind` | 何を `url` に書くか | 画面での見せ方 |
| --- | --- | --- |
| `youtube` | 配信の動画URL（`watch?v=` / `live/`）。配信のたびにIDが変わるチャンネルは `https://www.youtube.com/channel/UC…/live` | プレーヤーを埋め込む |
| `image` | 一定間隔で上書きされる静止画ファイルのURL（毎回変わる時刻のパラメータは外す） | https なら配信元から直接表示する。http だけならこのアプリの中継を通して出す（どちらも1分ごとに取り直す） |
| `iframe` | 配信サービスのプレーヤーのURL（skiday.app、ipcamlive など） | https ならプレーヤーをそのまま埋め込む（http はリンク） |
| `video` | HLS（`.m3u8`）・MP4 など映像ファイルのURL | いまはリンクで開く |
| `page` | 映像のURLを取り出せないとき、カメラのページのURL | リンクで開く |

`iframe` は枠に入れるプレーヤーのURL（`<iframe src>`）を書く。`video` も、後でプレーヤーに対応したときに使えるよう、映像そのもののURLを書く。

## 埋め込みの可否（このSkillの要点）

カメラごとに `embedPolicy` を決める。決め方の詳細と例は `references/camera-rules.md`。

| 値 | 決める条件 | 画面 |
| --- | --- | --- |
| `prohibited` | 埋め込み・直リンク・フレーム内表示・カメラ映像の他サイトでの表示や再配信を禁じる**明記**がある。その文を `policyQuote`、文のあるページを `policyUrl` に写す | リンクだけ |
| `unavailable` | 禁止の明記は無いが技術的に埋め込めない（YouTubeで配信者が埋め込みを無効にしている、画像に直接アクセスできない など）。理由を `unavailableReason` に書く | リンクだけ |
| `allowed` | 上のどちらでもない（禁止の明記が見つからない） | 埋め込む |

規定は毎回探して読む: カメラのページの注意書き、サイトポリシー・利用規約・著作権・リンクについてのページ（フッターから辿る）。
読んだページを `policy.checkedUrls` に残す。「探したが規定のページが無い」サイトは、フッターを確かめたトップページを書く。

「当サイトの内容の無断転載を禁じます」のような一般の文だけのときは `allowed` のまま、その文を `policy.generalClause` に写す
（埋め込みの禁止とは扱わない方針。後から方針を変えるときに、この欄で対象を引ける）。

## モデルと分担

プロジェクトの `AGENTS.md` のコスト方針に従う（Claude Code では `sonnet`）。

| 作業 | 担当 | 成果物 |
| --- | --- | --- |
| 進み具合の確認・材料集め | 親（`status` / `prepare`） | `<run>/brief/<id>.json` |
| 1バッチ（最大3スキー場）の調査 | サブエージェント sonnet / low（JSで映像を出すサイトは medium） | 収集ファイル |
| 検査 | 親（`audit`） | `<run>/audit/*.txt` |
| 問題の解消・規定の引用の読み直し・抜き取りの目視 | 親（直せないものだけ担当へ差し戻す） | 直した収集ファイル |
| 形式の検査・差分の確認・反映 | 親（`live-cameras:publish`） | 反映結果 |

同時に動かすのは最大2体。映像が取れるか・YouTubeが埋め込みを許しているか・引用がページにあるかは `audit` が確かめるので、
エージェントに同じ確認を繰り返させない。複数バッチの依頼は、全バッチが終わるまで止めない。

## 手順

1. **進み具合を見て、材料を集める。**

   ```bash
   node .claude/skills/collect-ski-live-cameras/scripts/live-cameras.mjs status
   node .claude/skills/collect-ski-live-cameras/scripts/live-cameras.mjs prepare \
     --ids <id,id> --run src/private/data/resorts-temporary/tmp/live-cameras/<run-id>
   ```

   `--ids` の代わりに `--next 6` で、まだ調べていないスキー場を先頭から選ぶ（カメラのページが分かっているスキー場が先）。
   `brief/<id>.json` に、公式サイト、公式リンクの収集で見つけたカメラのページ、公式YouTube、前回の結果が入る。

2. **調べる。** `references/agent-brief.md` の依頼文でバッチを渡す。担当は収集ファイルを書く。
   どのスキー場も `status` は「ある（found）・調べたが無い（none）・調べきれていない（unchecked）」のどれか。

3. **検査する。**

   ```bash
   node .claude/skills/collect-ski-live-cameras/scripts/live-cameras.mjs audit --ids <id,id> --run <run>
   ```

   - `youtube`: 動画があるか、配信者が埋め込みを許しているか（許していなければ `unavailable`）。
   - `image`: https で、参照元なしで画像として取れるか（取れなければ `unavailable` かURLの直し）。
   - 掲載ページ・規定のページが開けるか。`policyQuote` / `policy.quote` / `generalClause.quote` がそのページの本文にあるか。
   - `!` の行が問題。

4. **問題を解消する。** `!` をすべて読み、URL・種類・`embedPolicy`・引用を直す。直したら 3 をやり直す。
   `prohibited` にした項目と `generalClause` は、親がそのページを開いて文を読み、埋め込みの禁止にあたるかを自分で確かめる
   （担当の判断をそのまま通さない。境目は `references/camera-rules.md`）。
   種類の違うカメラを1スキー場につき1台は実際に開き、ゲレンデの今の映像であることを確かめる。

5. **差分を見る。** `mise run live-cameras:publish -- <id...>`。台数・埋め込みの内訳・追加と削除・人が直した行の数が出る。

6. **反映する。** 依頼が「調べて」だけなら反映しない。反映まで依頼されていれば `--apply` を付ける。
   反映後、位置の無いカメラは管理画面 `/admin/live-cameras`（状態「位置なし」で絞る）で人が置く。
   いま映るかどうかは、反映後に `check-ski-live-camera-health` の `check --ids <id...>` → `apply --apply` で確かめて印を付ける。

7. **報告する。** スキー場ごとの台数と内訳（埋め込み・規約で禁止・埋め込めない・座標あり）、`none` / `unchecked` の理由、
   `generalClause` があったスキー場、人に決めてほしい点（各行にURL）。

## 完了条件

- 対象のどのスキー場にも収集ファイルがあり、`live-cameras:publish --check` が通る。
- `audit` の `!` が0件。
- `prohibited` の根拠の文と `generalClause` を、親が元のページで読んでいる。
- 親が実際の映像を見たカメラと、見ていないカメラを区別して報告している。
- `unchecked` が残る理由を報告している（サイトが落ちていた、オフシーズンでカメラのページが閉じていた 等）。

## 人に聞くとき

- 規定の文が、埋め込みの禁止なのか一般の転載禁止なのか読み取れない（文とURLを添え、自分の案は `prohibited` 側に倒す）。
- 公式サイトが案内する外部のカメラ（自治体・道路・観光協会）が、ゲレンデを映しているのか判断できない。

質問は各行にURLを付け、候補と自分の案を添える。
