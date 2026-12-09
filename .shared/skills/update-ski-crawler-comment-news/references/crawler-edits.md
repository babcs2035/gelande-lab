# クローラーの直し方・作り方

読み取りは `src/private/scripts/crawl_latest/shared/notices.ts` の共通部品を使う。自前で一覧を読むコードを書かない。

## 触ってよい行

- `import`（`../shared/notices` の追加）
- `comment` / `commentUrl` / `news` / `newsUrl` / `notPosted.comment` の定義と読み取り
- 結果のオブジェクトへの受け渡し、`Utils.checkUrl` の引数

それ以外（コース・リフト・天気の読み取り、URL、待機の selector、名前の対応表、`if (success1 && success2)` などの保存の条件）は変えない。

## クローラーがあるスキー場

```ts
import {
  joinComments,
  type NewsSource,
  type NoticeSource,
  readNews,
  readNotice,
} from "../shared/notices";

// お知らせの項目が並ぶ場所（調査ファイルの news.places と同じ）
const newsSources: NewsSource[] = [
  { url: "https://example.com/", itemSelector: "section.information a" },
  { url: "https://example.com/news/" },
];
// 営業の告知の文がある場所（調査ファイルの comment.places の notice）
const noticeSources: NoticeSource[] = [
  { url: "https://example.com/", selector: ".important-notice", optional: true },
];

// コース・リフト・天気を読み終えたあと、保存の前で読む
const { news, newsUrl } = await readNews(resortName, page, newsSources);
const notice = await readNotice(resortName, page, noticeSources);
const comment = joinComments(dailyComment, notice.comment);
const commentUrl = [...dailyCommentUrl, ...notice.commentUrl];

const result = { resortName, time: now, comment, commentUrl, news, newsUrl, /* ほかは元のまま */ };
```

- `readNews` / `readNotice` は別のタブで開くので、コース・リフトを読んだページは動かない。開けない・読めないときは警告だけを出し、保存は止めない。
- 当日のコメント欄（`daily`）が、クローラーがすでに開いているページにあるなら、そのページを読んでいる箇所で
  `Utils.trimAndToHalfWidth(page.locator(...))` で読む（いまの書き方のまま）。別のページにあるなら `readNotice` に入れる。
- `const comment = null;` のままになっているクローラーは、読む場所があれば上の形に替える。無ければ変えない。
- 前からある `newsUrl` の配列（リンクだけ）は、`newsSources` に置き換える。`readNews` が返す `newsUrl` は、読んだ場所のURL。
- お知らせが無いスキー場は `news` を書かない（空の配列を作らない）。
- コメントとお知らせが同じページ（トップページ）にあってよい。
- 共有モジュール（`shared/<site>.ts`）で複数のスキー場を読むクローラーは、共有側が返す結果に同じ形で足し、
  そのモジュールを使う全スキー場で `check --crawl` を通す。スキー場ごとに場所が違うなら、各 `resorts/<id>.ts` から場所を渡す。

## クローラーが無いスキー場

当日のコース・リフト・天気を公式が載せていないスキー場は、コメントとお知らせだけを読むクローラーを作る。

```ts
// <スキー場名>は、コース・リフト・天気の当日情報を公式が載せていない（YYYY-MM-DD 確認）。
// 調査の記録: src/private/data/comment-news/<resort-id>.json
import { crawlNotices } from "../shared/notices";

crawlNotices("<resort-id>", import.meta.url, {
  notices: [{ url: "https://example.com/", selector: ".open-info" }],
  news: [{ url: "https://example.com/news/" }],
});
```

- ファイル名と1つ目の引数は、公開中のスキー場ID（結合元ではなく結合先）。
- コメントの場所が無ければ `notices` を、お知らせの場所が無ければ `news` を省く。両方無ければクローラーを作らない。
- `resorts/` に置いたファイルは、定期実行が自動で拾う。

## 読めないとき

- 項目が0件: `itemSelector` を、項目1件を囲む要素（`li`・`article`・カード）かリンクそのものにする。JavaScript で遅れて出る一覧も `itemSelector` を書けば待つ。
- 題名に本文の抜粋まで入る: 見出し（`h2` など）のあるカードなら自動で見出しだけになる。ならなければ、見出しのリンクを `itemSelector` にする。
- ページからは安定して読めない: `feedUrl` を書く。
- ほかの施設の項目が混ざる: `filter`。
- 告知の文が長い・余計な文が入る: `selector` を告知の文だけを囲む要素に絞る。
