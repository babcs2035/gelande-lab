<!-- CI/CD パイプライン（.github/workflows/ci-cd.yml）の構成，各ジョブの役割，ロールバックと手動トリガーを説明する． -->
# CI/CD パイプライン

ワークフローは `.github/workflows/ci-cd.yml` 単体である．トリガーは次の 3 通り．

- `main` または `staging` への push で，同じ検査・ビルド・配備ジョブを実行する．
- `main` または既定ブランチの `staging` を対象にした pull request では，`Code Quality Checks` を実行する．
- `workflow_dispatch`（手動）：入力 `initialize_data`（初回正規文書・shortName の import 実行）と `rollback_image_sha`（過去に成功したイメージ SHA へのロールバック）を受け取る

## ジョブ構成と依存

```
Code Quality Checks → Build and Push Image → Deploy Image to VPS
```

- `Code Quality Checks`（`ci-checks`）：全トリガーで実行．
- `Build and Push Image`（`build-and-push`）は，両ブランチへの push と，`main` で rollback を指定しない手動実行で動く．
- `Deploy Image to VPS`（`deploy`）は，検査とビルドが成功した push でアプリをブランチごとの配備先に配置する．`main` の通常リリースでは専用クローラーも配備する．rollback は `main` の手動実行で行う．

本番の配備後に，共有ロックを取得して `docker image prune -a -f` を実行し，どのコンテナも参照していないイメージを削除する．rollback では対象を GHCR から SHA 指定で取得する．

## Code Quality Checks

`ubuntu-latest` と使い捨ての PostgreSQL 16（`rusutsu_test_1`）を service として起動し，次の順に実行する．

| # | ステップ | 内容 |
| - | -------- | ---- |
| 1 | Checkout | `submodules: recursive`，`SUBMODULES_TOKEN` で private submodule を取得 |
| 2 | Setup mise | ツールチェーンの復元 |
| 3 | 環境変数の準備 | `cp .env.example .env` |
| 4 | 依存のインストール | `pnpm install --frozen-lockfile` |
| 5 | Prisma Client 生成 | `mise run db:generate` |
| 6 | 整形・lint・型 | `mise run check`（読み取り専用） |
| 7 | Playwright browser | `playwright install --with-deps chromium` |
| 8 | 単体・契約テスト | `mise run test -- --unit` |
| 9 | DB 統合テスト | `mise run test -- --db`（service の使い捨て DB） |
| 10 | 料金データ検証 | `LIFT_TICKET_DATA_ROOT=... mise run test -- --unit src/features/lift-ticket/utils/uiContract.test.ts` |
| 11 | migration 欠如の拒否 | `prisma migrate diff --from-config-datasource --to-schema ... --exit-code` |
| 12 | 配備スクリプト検証 | `bash -n scripts/ops/*.sh`，`py_compile verify-deployment-migration.py`，`docker compose config --quiet`，`git diff --check` |
| 13 | ブラウザ試験 | fixture 投入 → `mise run build` → standalone サーバー（:3001，`.next-qa`）起動 → `xvfb-run -a mise run test -- --browser` |

テストの分類（`--unit` / `--db` / `--browser`）と使い捨て DB の安全条件は [d0020_testing.md](./d0020_testing.md) を参照する．

- ステップ 11 は，`prisma/schema.prisma` の変更に対してマイグレーションが追加されていないと失敗し，スキーマとマイグレーションの不一致を配備前に止める．
- ステップ 13 は本番と同じ standalone ビルドを隔離環境（CSP enforce，編集ジョブ・モデレーションを無効化）で起動し，ブラウザ試験を実行する．

### キャッシュ

各ステップは `actions/cache` で使い回しし，lockfile 変更で無効化する．

| ステップ | キャッシュ対象 | キー |
| -------- | -------------- | ---- |
| `pnpm install` | pnpm ストア（`pnpm store path` で取得） | `pnpm-<os>-<lockfile hash>` |
| `playwright install` | `~/.cache/ms-playwright` | `playwright-<os>-chromium-<lockfile hash>` |
| Docker イメージ（`build-and-push`） | Buildx の GHA キャッシュ（`--cache-from=type=gha`） | Buildx が管理 |

pnpm ストアのパスは実行時に `pnpm store path` で取得し，mise 管理の pnpm でも正しい場所を指すようにする．

## Build and Push Image

両ブランチで，アプリの `linux/arm64` イメージとクローラーの `linux/amd64` イメージを同じ手順でビルドし，GHCR に push する．同じコミットを両方でビルドした場合にタグが上書きされないよう，`staging` の公開先には `-staging` を付ける．

1. Checkout（submodules）・mise setup・QEMU・Buildx setup・GHCR login（`GITHUB_TOKEN`）．
2. `docker buildx build` で `latest` と `${{ github.sha }}` の 2 タグを付与してビルド（GHA キャッシュ使用，`RUSUTSU_CSP_ENFORCE` はリポジトリ変数から）．公開オリジンは `NEXT_PUBLIC_APP_ORIGIN` から渡す．ルート配信では `NEXT_PUBLIC_BASE_PATH` に `/` を指定し，ビルド時に空のベースパスへ正規化する．
3. `scripts/ops/verify-deployment-migration.py` で，ビルドしたイメージのマイグレーションを使い捨て DB に対して検証する．
4. 検証通过后に `latest` と SHA タグを push する（検証失敗時は push しない）．

Dockerfile の runner ステージは `check-runtime-files.ts`，`importCanonicalDataDocuments.ts --dry-run`，`importSkiResortShortNames.ts --dry-run` を直接実行し，`projection.ts`／`crawlTourLinks.ts`／`crawlPassPrograms.ts` を import してロードを検証する．これらの import は `main()` を走らせない（CLI スクリプトは直接実行時のみ `main()` を実行するガードを持つ）．

## Deploy Image to VPS

配備先に応じて以下の GitHub 設定を読む．公開 URL は認証に使い，本番では配備後の疎通確認にも使う．ビルドに埋め込む公開オリジンは両ブランチで共通である．

| ブランチ | SSH ホスト（Secret） | 配備ディレクトリ（Secret） | アプリのホスト側ポート（Secret） | 公開 HTTPS URL（Secret） |
| --- | --- | --- | --- | --- |
| `main` | `DEPLOY_PRO_HOST` | `DEPLOY_PRO_TARGET` | `PRO_PORT` | `PRO_API_BASE_URL` |
| `staging` | `DEPLOY_STA_HOST` | `DEPLOY_STA_TARGET` | `STA_PORT` | `STA_API_BASE_URL` |

両ブランチを同じ Docker ホストに配備する．配備ディレクトリ，アプリの公開ポート，HTTPS のオリジンは環境ごとに分け，各オリジンから対応するポートへリバースプロキシで転送する．SSH の接続ポートは両方で `DEPLOY_PORT` を使う．`main` は `API_BEARER_TOKEN` を GitHub から読み，`staging` は既存の設定から引き継ぐ．初回のステージング配備は本番の保存済み設定を使う．

アプリコンテナの名前は `main` が `gelande-lab-pro-app`，`staging` が `gelande-lab-sta-app` である．PostgreSQL コンテナ `gelande-lab-db` と既存のボリュームは共有する．DB コンテナがない場合は，保存済みの設定と PostgreSQL 16 のデータを検証してから起動する．マイグレーションは `main` の通常の配備で実行する．

1. Checkout（submodules）・Tailscale setup・mise setup．
2. `scripts/ops/production-settings.ts` で GitHub の secrets/vars から本番設定を生成（既存の設定を上書きしない値は保持）．
3. SCP で `docker-compose.production.yml`，`scripts/ops`，`public/map-sw.js` を転送．
4. SSH で `scripts/ops/deploy.sh` を実行（`DEPLOY_IMAGE_TAG`，`ROLLBACK_IMAGE_SHA`，`INITIALIZE_CANONICAL_DATA` 等を渡す）．
5. （`main` のみ）`docker image prune -a -f` でどのコンテナも参照していないイメージを削除する．
6. （`main` の通常リリースのみ）`scripts/ops/crawler-token.ts` でクローラー用トークンを導出する．
7. （`main` の通常リリースのみ）SCP で `docker-compose.crawler.yml` を GitHub Environment `crawler` の Secrets で指定した Ubuntu ホストへ転送し，SSH で専用 Compose と検証済みのクローラーイメージを配備する．クローラーの定期実行は専用コンテナ内で設定する．[専用クローラーの配備と実行](d0022_crawler-deployment.md)

配備時は両環境でコンテナのヘルスチェックとホスト内の `map-sw.js` の照合を行う．公開 URL の疎通と `map-sw.js` の照合は本番で行う．ステージングの公開 URL は認証で保護されている．

rollback（`rollback_image_sha` 指定）では 6〜7 を実行しない（アプリのみを再配備する）．

## ロールバック

`workflow_dispatch` の `rollback_image_sha` に過去に成功したイメージ SHA を渡すと，`build-and-push` は skipped になり，`deploy` は指定 SHA（`DEPLOY_IMAGE_TAG`）で既存イメージを再配備する．新規ビルドを伴わないため，本番コードを変更せずに直前の既知良好イメージへ戻す用途である．
取得先は配備成功記録から決める．旧 `ghcr.io/babcs2035/rusutsu` で配備したイメージも，同じ記録を使って検証し切り戻せる．

## 本番監査との関係

配備が成功した後は，本番環境 `https://gelande-lab.com` を点検する（公開機能の遷移・地図・タブ・コース／リフト畳み込み・比較モーダル・コンソール／失敗リクエストの監視，PC 1440 px とスマホ 375 px）．この監査は CI に含まれず，配備後に手動で行う．
