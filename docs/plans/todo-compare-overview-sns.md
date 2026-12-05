# TODO: 比較の概要タブに SNS リンクを載せる

- 記録日: 2026-12-04
- 状態: 未着手（方針だけ決定）

## やりたいこと

- 比較の概要タブに、スキー場ごとの SNS リンク（X・Instagram・Facebook など）を載せる。
- 概要は「比較をもっと分かりやすくする」方向で見直す予定で、SNS はその一部として扱う。

## 現状

- 比較の概要に「X の最新投稿」（`src/features/home/components/compare/CompareXTimelineLink.tsx`）を置いた。比較中のスキー場の X を 1 本の検索（`from:A OR from:B`、新しい順、返信を除く）にまとめて開く。並び替えの右隣（PC は見出しの行／タブの下の段、スマホは概要の一番上）。
- SNS のリンクは今はリンク集タブの「SNS」グループにだけ並んでいる（`docs/d0010_ui-guidelines.md` の「リンク集のタブ」）。
- Instagram・Facebook には、複数アカウントを 1 本の URL にまとめる機能がない。まとめて見せるには Instagram の公式 API（Business Discovery）で取得する仕組みが要る。

## 決めること

- 概要カードのどこに SNS を置くか（カードの中か、まとめボタンの並びか）。
- X のまとめボタンと、各スキー場の SNS リンクの並べ方。
- ガイドラインの「SNS はリンク集の SNS グループに並べる」との関係を書き直す。
