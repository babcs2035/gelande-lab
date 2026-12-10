---
name: check-ski-live-camera-health
description: 登録してあるライブカメラ（resort_live_cameras）を1台ずつ機械的に確かめ、YouTubeの動画が消えた・配信が終わった、静止画が404・空・更新が止まった、配信プレーヤー（SKIDAYなど）に表示できる画像が無い、配信元が他のサイトからの表示を断る、公式ページが切れている、を見つける。映らないと確かめたカメラは本番で「映らない」の印（hiddenAt）を付けて画面から外し、映るようになったら次の点検で戻す。行は消さず、人の「公開する」の設定にも触れない。「ライブカメラが映るか調べて」「映らないカメラを外して」「ライブカメラの点検をして」「ライブカメラのURLが生きているか見て」「YouTubeの配信が終わったカメラを探して」のような依頼で使う。新しいカメラ探しやURLの集め直しは collect-ski-live-cameras、週次の見回りでまとめて流すときは maintain-ski-data-weekly。
---

# ライブカメラの点検

登録したカメラが、いまこのアプリで映るかを数分で確かめる。
集めるとき（`collect-ski-live-cameras`）は、いま映っていないカメラも登録しておく。映らないものを画面から外すのは、このSkillの役目。

## 正本と参照先

このSkillの正本は `.shared/skills/check-ski-live-camera-health/`。`.agents/skills/` と `.claude/skills/` はシンボリックリンク。

| 必要なとき | 読むもの |
| --- | --- |
| 点検・反映 | `scripts/camera-health.mjs`（`check` / `apply`） |
| 既知の問題 | `src/private/data/maintenance/known-issues.json`（`area: "cameras"`） |
| 外す・戻すの書き込み | `POST /api/admin/live-cameras`（`src/server/live-cameras/repository.ts` の `applyLiveCameraHealthDirect`） |

データ:
- 読むもの: 本番の `resort_live_cameras`（公開中の行だけ。人が「公開する」を外した行は見ない）。
- 書くもの: 同じ行の点検の列（`healthStatus`・`healthReason`・`healthCheckedAt`・`lastSeenAt`・`hiddenAt`）だけ。
  `isPublished`（人の設定）・URL・位置・`updatedAt` は変えないので、管理画面の保存や調査の反映とぶつからない。
- 手元の状態: `src/private/data/maintenance/live-camera-health.json`（Git管理）。同じ結果がいつから続いているかと、静止画の指紋。
- 作業領域: `src/private/data/resorts-temporary/tmp/maintenance/<run-id>/cameras/`（Git管理外）。

## 判定

結果は4つ。確かめられなかったものでは外さない。

| 結果 | 意味 | 画面 |
| --- | --- | --- |
| `ok` | 映る（配信中・画像が届く・プレーヤーが開ける） | 外していれば戻す |
| `gone` | 映らないと確かめた | 外す（`hiddenAt` を付ける） |
| `idle` | チャンネルのライブ・配信プレーヤーで、いまは配信していないだけ | 前のまま |
| `unverified` | タイムアウト・拒否・5xx・YouTubeに止められた | 前のまま |

種類ごとの見方:

| 種類 | `gone` にする場合 | `ok` |
| --- | --- | --- |
| YouTube の動画（`watch?v=`） | 確認（oEmbed）が404、配信が終わった、ライブでない動画、再生できない | 配信中 |
| YouTube のチャンネル（`channel/UC…/live`） | チャンネルが404 | 配信中（配信していなければ `idle`） |
| 静止画 | 404・410・ドメインが引けない、SVG、0バイト、更新日時か画像の中身が14日以上変わらない | 画像が届く |
| SKIDAY のプレーヤー | プレーヤーが読む公開のJSONで、カメラが無い・表示できる画像が無い・最後の画像が14日より前 | 最近の画像がある |
| ほかのプレーヤー・映像・ページだけのカメラ | 404・410・ドメインが引けない | 開ける |

画面から外れるのは、利用者が見ても何も映らないものだけ。シーズン前で画像が無いカメラも外れ、画像が出れば次の点検で戻る。

## 手順

1. **点検する。** 約350台で2分ほど。本番は読むだけ。

   ```bash
   node .claude/skills/check-ski-live-camera-health/scripts/camera-health.mjs check \
     --run src/private/data/resorts-temporary/tmp/maintenance/<run-id>/cameras
   ```

   `--ids a,b` でスキー場を、`--kinds youtube,image,iframe,video,page` で種類を絞れる。試しに動かすときは `--no-state` を付けて手元の状態を書き換えない。
   YouTube を短い間に何度も点検すると止められる（`unverified` が増える）。続けて流さず、時間を空ける。

2. **指摘を読む。** `summary.md` に出る。

   | 指摘 | 重さ | 意味 | 回す先 |
   | --- | --- | --- | --- |
   | `gone` | 中 | 新しく映らなくなった。apply で外す | `collect-ski-live-cameras`（新しいURLを探す） |
   | `hotlink-blocked` | 中 | 配信元が他のサイトからの画像の表示を断る。このアプリでは映らないのに埋め込みになっている | `collect-ski-live-cameras`（`embedPolicy` を `unavailable`） |
   | `embed-off` | 中 | YouTube 側で埋め込みが無効なのに埋め込みになっている | 同上 |
   | `page-gone` | 中 | 公式ページ（リンク先）が無くなった | `collect-ski-live-cameras` |
   | `idle-long` | 中 | 28日以上配信していない | `collect-ski-live-cameras`（チャンネルが変わっていないか） |
   | `unverified-long` | 中 | 21日以上確かめられない | 人がブラウザで開く |
   | `still-hidden` | 低 | 外したまま | なし |
   | `unverified` | 低 | 今回は確かめられなかった | なし |
   | `idle`・`restored` | 参考 | 配信していない・戻す | なし |

3. **外す・戻す。** まず差分を見る。

   ```bash
   node .claude/skills/check-ski-live-camera-health/scripts/camera-health.mjs apply --run <check の --run>
   ```

   外す台数が点検した台数の25%を超える（かつ6台以上）ときは止まる。点検側の不具合（YouTube に止められた、配信元の一時的な障害）でないかを、何台かブラウザで開いて確かめる。
   間違いなければ `--force`。止まらなければそのまま反映する。外す印は次の点検で映れば自動で戻るので、依頼が「調べて」「点検して」だけでも反映まで行う。

   ```bash
   node .claude/skills/check-ski-live-camera-health/scripts/camera-health.mjs apply --run <…> --apply
   ```

   本番がまだ点検の列を持っていない（アプリのデプロイ前）ときは書かずに止まる。

4. **集め直しへ回す。** `summary.md` の「次に回す先」に出たスキー場を `collect-ski-live-cameras` で調べ直す。
   配信が終わったYouTube（配信ごとに動画IDが変わる）は、1台だけのチャンネルなら `channel/UC…/live` の形にすると次から外れなくなる。

## 既知の問題

人がブラウザで開けば映るのに、点検では確かめられないもの（自動アクセスを拒否するカメラなど）は `unverified` のままでよい。
映らないのが分かっていて、ユーザーが「そのままにする」と決めたものだけ `known-issues.json` に足す。

```json
{ "area": "cameras", "id": "<resort-id>", "code": "gone", "url": "<カメラのURL>", "reason": "…", "addedAt": "YYYY-MM-DD" }
```

## 完了報告

1項目1文の箇条書きで書く。
- 点検した台数と、結果ごとの台数（映る・映らない・配信していない・確かめられない）。
- 外したカメラ・戻したカメラ（スキー場・カメラ名・理由）。apply しなかったならその旨。
- 集め直しへ回したスキー場（指摘ごと）。
- 確かめられなかったカメラ（各行にURL）。
