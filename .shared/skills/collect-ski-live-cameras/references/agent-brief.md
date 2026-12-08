# 担当エージェントへの依頼（1バッチ＝最大3スキー場）

親は `prepare` を済ませ、下の依頼文の `{…}` を埋めて渡す。会話履歴・ページのHTMLは渡さない。Claude Code では `model: "sonnet"`。

## 依頼文

```
スキー場のライブカメラの調査を担当してください。リポジトリ: /Users/kohei/workspace/rusutsu（ルートで実行）。
最初に読む: .shared/skills/collect-ski-live-cameras/references/camera-rules.md（URLの取り方と、埋め込みの可否の決め方）
対象と材料: {run}/brief/{id}.json （スキー場ごとに1つ。公式サイト、既知のカメラのページ、公式YouTube、前回の結果）

やること（スキー場ごと）:
- knownLiveCameraPages と公式サイト（トップ・メニュー・フッター・当日のゲレンデ情報）、公式YouTubeの「ライブ」から、
  ゲレンデのライブカメラを探す。検索エンジンや第三者のサイトからは探さない。
- カメラ1台（1地点）ごとに、映像・画像そのもののURLを取り出す（ページのHTMLと通信を見る。JSで出すページは Playwright）。
  種類は youtube / image / iframe / video / page。
- 埋め込みを禁じる規定を探して読む（カメラのページの注意書き、フッターのサイトポリシー・利用規約・著作権・リンクについて）。
  読んだページを policy.checkedUrls に書く。禁止の明記があれば、その文を一字一句写す。
  一般の「無断転載禁止」だけなら allowed のまま、その文を policy.generalClause に写す。
- 座標は、配信元のデータにそのカメラの緯度経度が入っているときだけ書く（地点名からの推定は書かない）。
- note に、設置場所と向きの手がかり（ページから分かる範囲）を書く。
- previous（前回の結果）があれば出発点にしてよい。URLが今も同じ映像かは開いて確かめる。
- 映像が取れるか・YouTubeが埋め込みを許しているか・引用がページにあるかは、後で親がスクリプトで確かめる。
  カメラを漏らさないこと、URLを正確に取り出すこと、規定の文を正確に写すことに集中する。

出力: src/private/data/live-cameras/{id}.json を下の形で書き、次で形式を検査して OK になるまで直す。
  node --import tsx scripts/publishLiveCameras.ts {id} {id} --check
ページは curl と Playwright で開く（Chrome拡張は使わない）。メニューの名前や検索結果の文面だけで判断しない。
チャットには、スキー場ごとに「開いたページ → 見つけたカメラ（地点名・種類・URL）→ 規定の判断と根拠の文」を短く返し、最後に迷った点を書く。
親はその根拠を抜き取りで同じページと照合する。
```

## 収集ファイルの形

```json
{
  "resortId": "example-kogen",
  "checkedAt": "2026-12-07",
  "status": "found",
  "searchedPages": [
    "https://example.com/",
    "https://example.com/livecamera/"
  ],
  "policy": {
    "checkedUrls": ["https://example.com/livecamera/", "https://example.com/sitepolicy/"],
    "embed": "allowed",
    "generalClause": {
      "url": "https://example.com/sitepolicy/",
      "quote": "当サイトに掲載されている文章・画像等の無断転載を禁じます。"
    }
  },
  "cameras": [
    { "name": "山頂", "kind": "youtube",
      "url": "https://www.youtube.com/watch?v=abcdefghijk",
      "pageUrl": "https://example.com/livecamera/",
      "embedPolicy": "allowed",
      "note": "第2クワッド山頂駅から山麓方向" },
    { "name": "センターハウス前", "kind": "image",
      "url": "https://example.com/cam/base.jpg",
      "pageUrl": "https://example.com/livecamera/",
      "embedPolicy": "allowed",
      "lat": 36.12345, "lng": 138.12345,
      "positionEvidence": "カメラのページの地図（Googleマップ埋め込み）の印の座標" },
    { "name": "第1リフト乗り場", "kind": "image",
      "url": "https://example.com/snapshot.jpg",
      "pageUrl": "https://example.com/livecamera/",
      "embedPolicy": "unavailable",
      "unavailableReason": "公式ページからの参照（Referer）が無いと画像が取れない" }
  ],
  "notes": ["パークのカメラは「今季は休止」と書かれていたので載せていない"]
}
```

サイトの規定で禁止のとき:

```json
{
  "policy": {
    "checkedUrls": ["https://example.com/policy/"],
    "embed": "prohibited",
    "url": "https://example.com/policy/",
    "quote": "ライブカメラの映像・画像の転載、二次利用を禁じます。"
  },
  "cameras": [
    { "name": "ゲレンデ", "kind": "youtube",
      "url": "https://www.youtube.com/watch?v=abcdefghijk",
      "pageUrl": "https://example.com/live/",
      "embedPolicy": "prohibited",
      "policyUrl": "https://example.com/policy/",
      "policyQuote": "ライブカメラの映像・画像の転載、二次利用を禁じます。" }
  ]
}
```

- `status`: `found`（カメラが1台以上）/ `none`（調べたが無い。`cameras` は空）/ `unchecked`（調べきれていない。`notes` に理由。反映されない）。
- `searchedPages`: 実際に開いて確かめたページ。`none` のときも、どこを見て無いと判断したかを書く。
- `cameras` は、利用者が見たい順（ベース → 中腹 → 山頂、またはページの並び順）。
- `policyUrl` / `policyQuote` は `prohibited` のときだけ、`unavailableReason` は `unavailable` のときだけ書く。
- `lat` / `lng` を書いたら `positionEvidence` も書く。
