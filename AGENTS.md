# Project Notes

## モデル選択・サブエージェントのコスト方針
- この方針は通常作業とすべてのスキル実行に適用する。範囲が明確な検索・抽出・ログ整理・記事生成・定型JSON編集・局所修正は、原則 `gpt-6-luna` / `low` のサブエージェントへ委任する。数行の変更など、委任の手間が上回る作業は親が直接処理する。
- サブエージェントのモデルは `gpt-6-luna` に統一する。複雑な資料読解や照合ではLunaの `medium` / `high` を選ぶ。設計判断、原因不明の不具合、認証・DB・複数機能にまたがる変更、Lunaで解消できない問題は親が引き取る。ユーザーが明示して変更する場合を除き、Sol・Astraなど別モデルのサブエージェントは起動しない。
- モデルを明示し、対応する環境では `fork_turns: "none"` を使う。子には担当、必要な入力パス・スキルの関連節、制約、完了条件だけを渡す。会話履歴全体や巨大なDOM・ログをコピーしない。
- 原則1体、独立した作業がある場合だけ最大2体を使う。子からの再委任、同じ調査の重複、役割ごとの無条件な起動を避ける。子は成果・根拠パス・確認結果・未解決事項を簡潔に返し、親は判断に必要な箇所と差分を確認する。
- スキル固有の独立監査、元資料との照合、検証・完了条件は省略しない。既存スクリプトで実行できる変換・検証はスクリプトを使う。新規・更新スキルにもこの方針を反映する。
- 指定モデルや委任ツールが使えなければ親が続行し、その制約を報告する。総トークン数と費用・プラン利用枠は別に扱い、実測していない削減率を述べない。

## 作業データの保存先
- 調査・検証用の一時ファイル、GeoJSON、JSON、スクリーンショット、ログ、補助スクリプトは `src/private`（gelande-lab-library）配下に保存する。親リポジトリ直下の `tmp/`、`logs/` やルートには出力しない。
- 一時作業は `src/private/data/resorts-temporary/tmp/<task>/`、実行ログは `src/private/data/resorts-temporary/logs/` を使う。既存の用途別データディレクトリがある場合はそちらを使う。リダイレクト・`tee`・`--out`・`--report` の指定も同様。
- ローカル診断DOMは `src/private/data/resorts-temporary/crawl_latest_dom/` に保存し、Git管理対象外にする。本番APIの診断DOMは従来どおり非公開volumeに保存する。
- 一時作業用の `tmp/` と実行ログ用の `logs/` はlibrary側でもGit管理対象外にする。継続管理するデータや再利用するスクリプトは、用途別のデータディレクトリや `src/private/scripts/` に置く。

## ベースパスに関する注意 (既存)
- アプリは Next.js のベースパス `/rusutsu` 配下で配信される。
- ローカルアプリをブラウザや Playwright で開く際は `http://localhost:3000/rusutsu` を使用すること。

## プロジェクト概要
Rusutsu は、日本全国のスキー場情報（基本情報・コース/リフト稼働状況・気象予報・積雪履歴・リフト券料金・レビュー）を複数の外部サイトから収集・名寄せして一元的に可視化する Next.js アプリケーション。
主要スタック: Next.js 16 (App Router) + TypeScript (strict) + Prisma 7 / PostgreSQL、UI は shadcn/ui (Base UI) + Tailwind CSS v4 + Leaflet/Recharts、クローラーは Playwright + fetch、認証は Auth.js v5 (Google OAuth)。ツールチェーンは mise + Biome。

## 開発コマンド
`mise run <task>` で実行する（内部で `pnpm` を呼ぶタスクが多い）。

- セットアップ: `mise run setup`（.env作成 → pnpm install → playwright install → DB起動 → migrate → generate → seed）
- 開発サーバ: `mise run dev`（= `pnpm dev`, `next dev`）
- Lint: `mise run lint`（= `pnpm lint` = `biome check src scripts`、読み取り専用）
- Format: `mise run format`（= `pnpm format` = `biome format --write src scripts`）
- 型チェック: `mise run typecheck`（= `pnpm typecheck` = `tsc --noEmit`）
- 一括チェック: `mise run check`（lint → typecheck の順に実行、読み取り専用）
- ビルド: `mise run build`（= `pnpm build` = `next build`）
- DBコンテナ起動/停止: `mise run db:up` / `mise run db:down`
- マイグレーション実行: `mise run db:migrate`（= `pnpm prisma migrate dev`）
- Prisma Client生成: `mise run db:generate`（= `pnpm prisma generate`）
- シード: `mise run db:seed`（= `pnpm prisma db seed`）
- DBリセット: `mise run db:reset`（= `pnpm prisma migrate reset --force`、全データ削除）
- Prisma Studio: `mise run db:studio`
- 個別クローラー: `mise run crawl:ski-areas` / `crawl:gelendes` / `crawl:weathers` / `crawl:forecasts`
- 全クローラー一括: `mise run crawl:all`（上記4件 + snowDepths/snowFalls/latestReports/yukiMagi/amedas を順次実行）
- リフト券の出典の点検: 本番アプリ内で毎日1時に自動実行（AIは使わない）。各券の金額がいまも公式の出典ページの本文にあるかを確かめ、前は載っていたのに20時間以上空けて2回続けて消えた Web・前売・早割の券を、公開時に販売終了として扱う（`lift_ticket_offer_checks`。保存し直すとそのシーズンは数え直し）。手元では `watch-ski-official-pages` の `offer-price-gone` / `offer-price-not-found` で同じ判定を見る
- ツアー会社サイトのリンク収集: `mise run crawl:tour-links [-- <siteId...>]`（結果は `src/private/data/tour-links/<siteId>.json`。本番アプリ内では毎週月曜4時に自動実行）
- リンクの本番反映: `mise run resort-links:publish -- --official <resortId...>` / `-- --source <siteId...>`（既定は差分の確認だけ、`--check` で形式のみ、`--apply` で `resort_links` へ反映）
- ライブカメラ: 映像・画像そのもののURLと埋め込みの可否はスキル `collect-ski-live-cameras` が集め、`mise run live-cameras:publish -- <resortId...>`（既定は差分の確認だけ、`--check` で形式のみ、`--apply` で `resort_live_cameras` へ反映）で入れる。地図上の位置は管理画面 `/admin/live-cameras` で置く（調査で入れ替えても、人が置いた位置と人が直した行は残る）。埋め込むのは禁止の明記がない YouTube・静止画・配信プレーヤー（SKIDAY など https の iframe）だけ。静止画は https なら配信元から直接表示し、http だけのものに限ってこのアプリの中継 `/api/live-cameras/image` を通す。開いている間に映らなかったカメラは、画面で公式ページへのリンクだけに縮む。映るかの点検はスキル `check-ski-live-camera-health`（週次の見回り `cameras` にも入る）。映らないと確かめたカメラは行を消さずに「映らない」の印（`hiddenAt`、人の「公開する」とは別の列）を付けて画面から外し、映れば次の点検で戻す。集めるときは、いま映っていないカメラも登録しておく
- 営業状況: 絞り込みの「営業中」は、人またはAIが入れた「営業する期間」（`resort_operating_periods`）が今季にあればその期間の中の日だけ営業、無ければ営業情報クローラーの本数で決める。人は管理画面 `/admin/operating-status` のカレンダーで入れる。AIは `src/private/data/operating-periods/<resortId>.json` に書いて `mise run operating-periods:publish -- <resortId...>`（既定は差分の確認だけ、`--check` で形式のみ、`--apply` で反映。人が入れた指定があるスキー場は `--overwrite-human` を付けない限り入れ替えない）。一言ニュースのスキル `write-ski-resort-news-brief` は、オープン・休止・再開・終了の一言を書くときに、その知らせが告げた日だけを動かした期間を同じファイルへ書く（`brief.mjs periods`）
- 一言ニュースの見回り: 本番アプリ内で5分ごとに自動実行（AIは使わない）。クローラーのコメント・お知らせの項目と、公式SNSの投稿（Meta の公式API。Instagram は環境変数 `INSTAGRAM_GRAPH_USER_ID`・`INSTAGRAM_GRAPH_TOKEN`、Facebook は `FACEBOOK_GRAPH_TOKEN`、Threads は `THREADS_GRAPH_TOKEN` があるときだけ。Facebook と Threads は Meta の審査が通るまで他人の投稿を読めない）を前回見た中身と比べ、コメントと投稿は営業に関わる変化を、お知らせは新しい項目を全部（題名の語では選ばない）、「変化の箱」（`resort_news_changes`）へ入れる（`src/server/news-watch/`。語と比べ方は `material.ts`）。AIはスキル `write-ski-resort-news-brief` が箱から取り出して判断し（`brief.mjs pull` → 判断 → `check` → `push`）、返した判断がそのまま一言ニュースとして掲載され、営業する期間も書き直される（人が入れた期間があるスキー場の期間は書かない）。AIが書いた一言は、種類のラベルを出さず「題名＋一文」で出す（`resort_news.tone` が入っている行）。箱の様子は `node .claude/skills/write-ski-resort-news-brief/scripts/brief.mjs status`
- 営業時間外の営業状況: 営業時間が終わると公式がコース・リフトを運休・閉鎖へ戻すスキー場だけを台帳（`src/private/data/resorts-temporary/latest_status_after_hours.json` の `resets`）に登録し、15時〜翌9時はその日に○だった行を○で出す。登録していないスキー場は公式の値をそのまま出す。状態（○△×）はクローラーが公式の表示から決め、時刻やコメントで解釈し直さない（運行待ち・運行予定・準備中は待機と同じ△。ただし公式が予定（準備）と待機を別の文言に分けているスキー場（ルスツの運行待ち／待機調査中、テイネの運行予定／天候調査中）は、予定の文言を○にして行に予定の印 `scheduled` を付け、その印のある取得は持ち越さずに公式の予定をそのまま出す。分かれていないスキー場（志賀高原・五竜の準備中など）は△のまま、台帳に判断待ちとして書いて記録をためる）。登録・登録漏れの点検・クローラーの修正はスキル `register-ski-after-hours-status`（`node .shared/skills/register-ski-after-hours-status/scripts/after-hours.mjs check`。本番へは書かない）
- データの定期点検: `mise run maintain:weekly [-- --only crawlers,pages,yukimaji,links,maps,listings]`（シーズン中は週1回。クローラーの失敗・料金ページの変化・リンク切れなどを点検して1枚の報告にする。本番へは書かない。直し方はスキル `maintain-ski-data-weekly`）。シーズン前の全スキー場の再調査はスキル `resurvey-ski-data-seasonal`（台帳は `mise run maintain:seasonal -- status`）

## ディレクトリ構成
- `src/app`: Next.js App Router のエントリ（`layout.tsx`, `page.tsx`, `admin/` 管理画面, `api/` API ルート。ページ本体は features 側に実装）
- `src/features/<domain>`: 機能単位のディレクトリ。`filters`, `home`, `lift`, `lift-ticket`, `map`, `resort-detail`, `review`, `reviews`, `slope`, `ticket`, `weather` の11ドメインがあり、各ドメイン配下に `components/`, `hooks/`, `utils/` を持つ（ドメインによっては `tabs/`, `server/` も持つなど、内訳はドメインごとに多少異なる）
- `src/shared`: ドメインをまたぐ共通コード置き場（`components/`, `types/`, `utils/`）
- `src/lib`: Prisma クライアント (`prisma.ts`)、クローラー実行管理 (`crawlerManager.ts`)、cron スケジューラ (`scheduler.ts`)、GeoJSON 生成ロジックなどインフラ寄りの処理
- `src/actions`: Server Actions（`skiResorts.ts`, `crawl.ts`, `auth.ts`）
- `src/components`: shadcn/ui コンポーネント (`ui/`) と管理画面共通部品
- `src/auth.ts`, `src/proxy.ts`, `src/instrumentation.ts`: Auth.js v5 ハンドラ、`/admin` ルートの保護 (JWT 検証)、本番起動時のクローラースケジューラ開始
- `src/private`: 一般には公開しないデータ・スクリプト置き場（git submodule で別リポジトリ管理）。`data/`（クロール結果・名寄せ辞書・GeoJSON等）と `scripts/`（クローラー本体）

## Prisma 関連
- `prisma/schema.prisma`: データモデル定義（`SkiResort`, `Course`, `Lift`, `Weather`, `SnowDepthRecord`, `SnowFallRecord`, `LatestReport`, `AmedasData`, `YukiMagi` 等）とマイグレーション・generator/datasource 設定。
- `prisma.config.ts`: Prisma CLI の接続設定を一元管理するファイル（`DATABASE_URL` を dotenv 経由で読み込む）。Prisma 7 では `schema.prisma` 内で datasource URL を直接指定しない構成になっており、実行時の接続先はこちらが担う。

## UI を作る・直すとき
- 必ず `docs/d0010_ui-guidelines.md` を読んでから着手する。特にスマホは縦の余白を無駄にしない（ボタンだけの行を作らない、タブ・ヘッダーは詰める）。
- スマホは、全画面の地図1枚の上に、一覧と詳細を3段の下シート（`shared/components/BottomSheet.tsx`）で重ねる。画面ごとに別のシートや2枚目の地図を作らない。段・押し方・畳んだときに残すものは `docs/d0010_ui-guidelines.md` の 0.5 章に従う。
- 新規画面・主要なUI変更は、着手前に同じ用途の既存画面と実装を確認し、再利用するヘッダー・閉じる操作・ボタン・入力・読み込み表示・地図を特定する。見た目が似ている独自実装を増やさず、既存コンポーネントを直接使う。部品が不足するときは、既存部品への拡張を先に検討する。
- スキー場詳細内の機能追加では、既存の見た目・共通部品・パネル幅を使う。必要な画面構成は操作の意味に合わせ、ヘッダーまで機械的にコピーしない。現地レポート中はスキー場ヘッダーを非表示にし、既存デザインの×で投稿を閉じて詳細へ戻す。終了のための説明文や別名ボタンを勝手に足さない。投稿のために別の地図や異なる見た目の×を作らない。地図のインスタンス・表示範囲・難易度／斜度・タイル・選択状態を、意図のない画面遷移や再マウントで失わせない。
- 読み込み中・失敗時・空状態・完了時も同じ画面構成と共通部品を使う。通常時だけ整えて完了としない。読み込みでヘッダー、×、パネル幅、高さが入れ替わったり、表示が跳ねたりしないことを確認する。
- UI変更の完了条件に、既存画面との実画面比較を含める。PCと375pxのスマホでスクリーンショットを自分で確認し、詳細パネルは346px／500px、該当するポップアップは320pxでも確認する。重なり・横はみ出し・縦スクロール・文字サイズ・余白・ボタンの形と色・閉じる／戻る操作を検査し、問題を直してから提出する。型・lint・機能テストの成功だけではUIの確認完了としない。
- LunaへUI実装を委任しても、親が既存部品との一致と実画面を確認する。子の「実装済み」「テスト成功」という報告だけで完了としない。最終報告では実際に確認した画面・状態と未確認の範囲を区別し、ユーザーに初回の見た目確認や不具合探しを任せる形で提出しない。
- スキー場詳細（PC・スマホとも）にはログイン／アカウントのボタンを置かない。
- スキー場詳細の天気タブ「リンク一覧」は、4サイトのリンクがそれぞれ1件ずつの場合、スマホでも必ず横1列に全て収める（横スクロール不可）。同じサイトに複数地点などの項目がある場合は2行以上に折り返してよい。コンテナ幅に応じて文字・余白を調整し、詳しくは `docs/d0010_ui-guidelines.md` を守る。

## コーディングスタイル・設計パターンについて
- **一貫している点**: Biome によるフォーマット（ダブルクォート、セミコロン必須、インデント2スペース、行幅80）と lint ルールはプロジェクト全体で強制されている（`mise run check` で担保）。Prisma へのアクセスは `src/lib/prisma.ts` のシングルトンクライアント経由に統一されている。
- **現状は統一されていない点**: クローラースクリプト間で「削除→再作成」「upsert」「create + try/catch」のいずれを使うかはサイト・モデルごとに異なり、明文化された規約はない。また `src/features/<domain>` 配下のサブディレクトリ構成（`layout/` vs `layouts/`、`tabs/` の有無など）もドメインごとにばらつきがあり、共通テンプレートに従っているわけではない。名寄せ辞書のキー→値の向き（正式名→別名か別名→正式名か）もファイルごとに異なるため、利用時は個別に確認が必要。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
