"use client";

import { useSyncExternalStore } from "react";

/**
 * 開いている間に映らなかったカメラ（画像を取れない・YouTube がエラーか配信中でない）。
 * 天気タブ・地図・開いたカメラが同じ記録を見て、映らないカメラは公式ページへのリンクだけにする。
 * ページを読み直すと忘れる（次に見る人の画面では、改めて確かめる）。
 */
let failed: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

export function markLiveCameraFailed(cameraId: string): void {
  if (failed.has(cameraId)) return;
  failed = new Set([...failed, cameraId]);
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const snapshot = () => failed;
const EMPTY: ReadonlySet<string> = new Set();

export const useFailedLiveCameras = (): ReadonlySet<string> =>
  useSyncExternalStore(subscribe, snapshot, () => EMPTY);

/**
 * YouTube の埋め込みプレーヤーが postMessage で送る出来事のうち、
 * 「このカメラは映らない」と分かるもの。
 * - onError: 動画が無い・非公開・埋め込みが許可されていない（2 / 5 / 100 / 101 / 150）
 * - 動画の情報が届き、配信中でない（isLive: false）: 配信が終わって録画が流れている
 */
export function isYoutubePlayerFailure(message: unknown): boolean {
  let data: unknown = message;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return false;
    }
  }
  if (!data || typeof data !== "object") return false;
  const { event, info } = data as { event?: unknown; info?: unknown };
  if (event === "onError") return true;
  if (event !== "infoDelivery" || !info || typeof info !== "object")
    return false;
  const videoData = (info as { videoData?: unknown }).videoData;
  if (!videoData || typeof videoData !== "object") return false;
  const { video_id: videoId, isLive } = videoData as {
    video_id?: unknown;
    isLive?: unknown;
  };
  return typeof videoId === "string" && videoId !== "" && isLive === false;
}
