---
name: write-ski-resort-news-brief
description: スキー場のコメントが前回から変わった・お知らせに新しい項目が出た、という変化を1件受け取り、中身を読んで、一言ニュースとして載せるかを決め、載せるなら題名・一文のまとめ・出典・裏で持つ種類のタグ・明るい／暗いの別を書く。「この変化を読んで一言にして」「コメントの変化を一言ニュースにして」「新しいお知らせを載せるか判断して」「変化の箱を処理して」「一言ニュースを書いて」のような依頼や、サーバーが変化を検知したときの自動実行で使う。読む場所を決めてクローラーに読ませるのは update-ski-crawler-comment-news。
---

# 変化を読んで一言ニュースを書く

入力は変化1件、出力は判断1件。短く終える。ただし、書くと決めたものは、出典のページ全体を読んでから書く（変わった文だけで書くと、いつの話か・前提が何かを取り違える）。モデルはいちばん安いもの（Claude Code では `haiku`）でよい。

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
  "sourceUrls": ["https://..."],
  "before": "前回のコメント（無ければ null）",
  "after": "今回のコメント",
  "newItems": [{ "title": "…", "url": "https://…", "date": "2026-11-26" }],
  "published": [{ "kind": "open_planned", "title": "…", "summary": "…", "publishedAt": "2026-11-20" }],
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
- `published` は、そのスキー場でいま出ている一言（重ねて出さないために見る）。
- `crossCheck` は、書こうと決めたときに照らし合わせる材料。クローラーが最後に保存したコース・リフトの状況と、その出典のページ。
  お知らせの変化では、いまのコメントとその出典のページも入る。営業情報の無いスキー場では空。

## 手順

1. **変化を読む。**
   - コメント: `before` と `after` を比べ、増えた・変わった文だけを見る。
   - お知らせ: `newItems` の題名を見る。題名だけで営業に関わらないと分かる項目（イベント・食事・宿泊・採用・問い合わせ先）は、ここで外す。
2. **書くかどうかを決める。** `references/writing-rules.md` の「載せる・載せない」に当てはめる。ここではまだページを開かない。
   はっきり載せないと決まったら、`publish: false` を書いて終える。
   書こうと決めたもの、迷うもの（営業案内が今季初めてのオープンを兼ねていそう、など）は、次へ進む。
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
4. **書く。** `references/writing-rules.md` の「書き方」で題名・一文のまとめ・種類・明暗・出典・根拠を決める。
   1つの変化から書くのは1件まで（いちばん大事なもの）。
5. **出力して検査する。** `<run>/briefs/<changeId>.json` に書き、検査を通す。

   ```bash
   node .claude/skills/write-ski-resort-news-brief/scripts/brief.mjs check --run <run>
   ```

   `!` は直す。直せない（根拠の原文に日付や数が無い）なら `publish: false` にする。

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
  "replaces": null
}
```

- 載せないときは `publish: false` と `reason` だけを書き、ほかは `null`。
- `kind` は画面に出さないタグ、`tone` は色（`bright` 明るい・`dark` 暗い・`neutral` どちらでもない）。
- `sourceUrl` は、その事実が書いてあるページ。コメントなら `sourceUrls` のどれか、お知らせなら読んだ項目のURL。
- `evidence` は変わったコメントか読んだページから、`context` は読んだページから、そのまま抜き出す。題名とまとめの数字は、この2つ（お知らせは項目の題名・日付も）にあるものだけ。
- `pageCheck` は、元のページのほかの部分と、照らし合わせるページ（コース・リフト・コメント）を読んで何を確かめたかを一言で書く。
- `replaces` は、`published` のうちこの一言で古くなるものの `kind`（オープン予定 → オープン延期 など）。無ければ `null`。

## 試すとき

本番のいまのコメントから、変化ファイルを作って試せる（前回が無い初回の変化として作る）。

```bash
node .claude/skills/write-ski-resort-news-brief/scripts/brief.mjs sample --ids <id,id> \
  --run src/private/data/resorts-temporary/tmp/news-brief/<run-id>
```

## まだつながっていないもの

- 変化ファイルを自動で作る仕組み（サーバーが保存のたびに前回と比べ、`crossCheck` も入れる）と、判断ファイルを画面へ出す保存は、これから作る。
  いまは判断ファイルまで。画面へ出すときは管理画面 `/admin/news` から手で入れる。
- 載せる条件と文の決まりは仮のもの。ユーザーが決め直したら `references/writing-rules.md` だけを直す。

## 完了条件

- 変化1件につき判断ファイルが1件あり、`check` の `!` が0件。
- 載せる一言はどれも、元のページと照らし合わせるページを `read` で読んでから書いている（`<run>/pages/<changeId>.txt` が残る）。
- 載せる一言の日付・数・固有名は、すべて `evidence` / `context` の原文にある。
