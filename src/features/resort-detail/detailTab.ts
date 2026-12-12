import { writeStorage } from "@/features/map/session/storage";

/**
 * 詳細の画面の状態（タブ・スクロール位置など）を保存するキーの頭。
 * 読み込み中は "loading" のキーを使い、届いたらそのスキー場のキーへ移る。
 */
export const detailStateKey = (resortId: string | null | undefined) =>
  `rusutsu:detail:v1:${resortId ?? "loading"}`;

/**
 * 次に開いたとき、このタブで開くようにする。一覧カードの施設のボタン
 * （ライブカメラ → カメラ、ページ未取得 → リンク）から、スキー場を選ぶ直前に呼ぶ。
 */
export function openDetailOnTab(resortId: string, tab: "カメラ" | "リンク") {
  writeStorage(`${detailStateKey(resortId)}:tab`, tab);
}
