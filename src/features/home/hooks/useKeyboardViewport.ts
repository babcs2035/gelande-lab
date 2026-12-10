import { useEffect, useState } from "react";
import { isKeyboardInputElement } from "../utils/dom";

/** キーボードが出ているあいだ画面に見えている範囲（レイアウト上の位置と高さ、px） */
export type KeyboardViewport = { top: number; height: number };

// アドレスバーの出入りをキーボードと取り違えないための下限
const KEYBOARD_MIN_HEIGHT = 120;

/**
 * スマホで入力欄を押してキーボードが出ているあいだ、見えている範囲を返す（出ていなければ null）。
 * 画面中央に固定したモーダルは、キーボードが出ても位置と高さが変わらず、
 * 下の入力欄やヘッダーが隠れる。返した範囲にモーダルを収めて使う。
 */
export const useKeyboardViewport = (active: boolean) => {
  const [viewport, setViewport] = useState<KeyboardViewport | null>(null);

  useEffect(() => {
    const visualViewport = window.visualViewport;
    if (!active || !visualViewport) return;

    const sync = () => {
      // 拡大表示でも見えている範囲は縮むので、倍率を掛けて元の高さに戻して比べる
      const hidden =
        window.innerHeight - visualViewport.height * visualViewport.scale;
      const next =
        hidden > KEYBOARD_MIN_HEIGHT &&
        isKeyboardInputElement(document.activeElement)
          ? {
              top: Math.round(visualViewport.offsetTop),
              height: Math.round(visualViewport.height),
            }
          : null;
      setViewport(previous =>
        previous?.top === next?.top && previous?.height === next?.height
          ? previous
          : next,
      );
    };

    // 隣の入力欄へ移るときは一瞬どこも選ばれていないので、移り終えてから見る
    let focusTimer: number | undefined;
    const syncAfterFocusMove = () => {
      window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(sync, 0);
    };

    sync();
    visualViewport.addEventListener("resize", sync);
    visualViewport.addEventListener("scroll", sync);
    document.addEventListener("focusin", syncAfterFocusMove);
    document.addEventListener("focusout", syncAfterFocusMove);
    return () => {
      window.clearTimeout(focusTimer);
      visualViewport.removeEventListener("resize", sync);
      visualViewport.removeEventListener("scroll", sync);
      document.removeEventListener("focusin", syncAfterFocusMove);
      document.removeEventListener("focusout", syncAfterFocusMove);
      setViewport(null);
    };
  }, [active]);

  // 範囲に収めて高さが変わったあと、押した入力欄をモーダルの中で見える位置へ送る
  useEffect(() => {
    if (!viewport) return;
    const frame = requestAnimationFrame(() => {
      const focused = document.activeElement;
      if (isKeyboardInputElement(focused))
        focused?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [viewport]);

  return viewport;
};
