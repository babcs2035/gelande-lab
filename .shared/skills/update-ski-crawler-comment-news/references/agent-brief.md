# 担当エージェントへの依頼文

親は `<...>` を埋めて渡す。会話の履歴や大きなDOMは渡さない。

```
担当: スキー場 <id, id, id, id> の「コメントの場所」と「お知らせの場所」を公式サイトで調べ、
クローラーのコメントとお知らせの部分だけを直す（無いスキー場には作る）。

読むもの（この順）:
1. .shared/skills/update-ski-crawler-comment-news/references/place-rules.md（条件。必ず全部）
2. .shared/skills/update-ski-crawler-comment-news/references/crawler-edits.md（コードの形と触ってよい行）
3. <run>/brief/<id>.json（公式サイト・登録済みの一覧・クローラーの該当行・本番のいまのコメント）

道具（リポジトリのルートで実行。コマンドは毎回この形で全部書く）:
node --import tsx .claude/skills/update-ski-crawler-comment-news/scripts/comment-news.mjs probe --url <url> [--selector css] [--filter 語,語] [--feed url]   # お知らせの場所を試し読み
node --import tsx .claude/skills/update-ski-crawler-comment-news/scripts/comment-news.mjs probe --notice --url <url> --selector css                           # コメントの場所を試し読み
node --import tsx .claude/skills/update-ski-crawler-comment-news/scripts/comment-news.mjs check --ids <id> --run <run> --crawl                                # 仕上げの検査

スキー場ごとの手順:
1. place-rules.md の「無いと判断する前に見るページ」を全部開く（Playwright。日本語の表示で開く）。
2. コメントの場所とお知らせの場所を条件に当てはめて決め、probe で読めることを確かめる。
3. 調査ファイル <output> を下の形で書く。
4. クローラーを直す。クローラーが無く、読む場所が1つでもあれば crawlNotices で作る。どちらも無ければ作らない。
5. check --crawl を通し、! を0件にする。

制約:
- コース・リフト・天気の取得、URL、待機の selector、名前の対応表、保存の条件は1行も変えない。直す必要を見つけたら変えずに報告する。
- 題名とリンクが並ぶ枠はお知らせ、その場に書いてある文はコメント。1項目の飛び先のページを読む場所にしない。
- お知らせ一覧の先頭の記事をコメントにしない。画像の中の文字は読まない（image_only）。
- 当日のコース・リフト・天気の情報を新しく見つけたら、実装せず statusInfo に書く。
- 本番へ送らない（--remote-api を使わない）。コミットしない。再委任しない。
- クローラーのファイルを単体で直接実行しない（`.env.local` の設定で実行結果が本番のAPIへ送られる）。実行して確かめるのは `check --ids <id> --run <run> --crawl` だけにする。
- 作業ファイルは <run>/ の下だけに置く。

返すもの（スキー場ごとに数行）:
- コメント: 結果と場所（URL・selector）。無い・画像だけなら根拠
- お知らせ: 結果と場所（URL・itemSelector・filter）。無いなら根拠
- クローラー: edited / created / unchanged / none と、変えた行の要約
- check の結果（! と ? の行）
- 見つけたが触らなかったこと、判断に迷ったこと（URLつき）
```

## 調査ファイルの形

`src/private/data/comment-news/<resortId>.json`

```json
{
  "resortId": "rusutsu-resort",
  "checkedAt": "2026-12-08",
  "pages": ["https://rusutsu.com/", "https://rusutsu.com/snow-and-weather-report/"],
  "comment": {
    "result": "found | none | image_only",
    "places": [
      { "kind": "daily | notice | overall", "url": "https://...", "selector": ".today-comment", "optional": false, "evidence": "見た欄と、そこに書かれていた文" }
    ],
    "evidence": "places が空のとき、どのページを見て無いと判断したか"
  },
  "news": {
    "result": "found | none",
    "places": [
      { "kind": "list | block | external", "url": "https://...", "itemSelector": "section.info a", "feedUrl": null, "filter": [], "evidence": "営業の告知が出ていた項目の例" }
    ],
    "evidence": "places が空のとき、どのページを見て無いと判断したか"
  },
  "crawler": { "action": "edited | created | unchanged | none", "note": "変えた内容" },
  "statusInfo": null,
  "notes": null
}
```

- `pages` は実際に開いたページ。`evidence` は「確認済み」とだけ書かず、見た欄・文・項目を書く。
- `statusInfo` は、登録の無い当日のコース・リフト・天気の情報を見つけたときだけ、URLと中身を書く。
