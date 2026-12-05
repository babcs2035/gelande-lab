/**
 * スマホの下シートが、全画面の地図の下側をどれだけ隠しているか（px）。
 *
 * シートを指で動かしている間は毎フレーム変わるので、React の状態にはせず、
 * ここで配る。地図は次の2つに使う。
 * - 下端のボタン類（凡例・縮尺・設定）を、シートの上端に合わせて持ち上げる
 * - スキー場やコースへ寄せるとき、シートに隠れない範囲に収める
 */
type Listener = (inset: number, animate: boolean) => void;

let current = 0;
let settled = 0;
let moving = false;
let covered = false;
const listeners = new Set<Listener>();

/**
 * @param inset シートが隠している高さ。中段より上へ広げても中段の高さまでにする
 *   （全開では地図が見えないので、ボタンもカメラも中段の位置のままでよい）
 * @param isSettled 指を離して段に収まった値か。false は指で動かしている途中
 * @param isCovered 全開で、地図がほぼ見えなくなっているか
 */
export const setMapSheetInset = (
  inset: number,
  isSettled: boolean,
  isCovered = false,
) => {
  const next = Math.max(0, Math.round(inset));
  moving = !isSettled;
  covered = isSettled && isCovered;
  if (isSettled) settled = next;
  if (next === current && !isSettled) return;
  current = next;
  for (const listener of listeners) listener(next, isSettled);
};

/** いま持ち上げる高さ。指で動かしている途中の値を含む */
export const getMapSheetLift = () => current;

/**
 * 地図が描き直しを控えるべきか。シートを指で動かしている間と、全開で地図が
 * 隠れている間は、リフトの流れる動きなどの見た目だけの更新を止めて、
 * シートの動きと中身のスクロールに処理を回す。
 */
export const isMapSheetBusy = () => moving || covered;

/** 段に収まったときの高さ。カメラを寄せるときの余白に使う */
export const getMapSheetInset = () => settled;

export const subscribeMapSheetInset = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
