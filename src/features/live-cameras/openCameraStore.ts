"use client";

import { useSyncExternalStore } from "react";

/**
 * 地図・カメラのタブで開いたライブカメラ。地図（印の色・寄せ方）とスキー場詳細
 * （パネル・下シートの中身）が同じ記録を見る。
 * 地図の印・「地点を表示」・見出しの「‹ ›」で1台ずつ開く
 * （地図で重なってまとめた印は、開かずに拡大するだけ）。
 */
export type LiveCameraFocus =
  /** 地図は動かさない（印が右パネル・下シートに隠れるときだけずらす） */
  | "none"
  /** そのカメラの場所へ寄せて、少し拡大する（「地点を表示」） */
  | "point";

export type OpenLiveCameras = {
  resortId: string;
  cameraIds: string[];
  focus: LiveCameraFocus;
  /** 開くたびに増やす。同じカメラを開き直しても寄せ直す */
  seq: number;
};

let opened: OpenLiveCameras | null = null;
let seq = 0;
const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) listener();
};

export function openLiveCameras(
  resortId: string,
  cameraIds: string[] | null,
  focus: LiveCameraFocus = "none",
) {
  if (!cameraIds || cameraIds.length === 0) {
    if (opened?.resortId !== resortId) return;
    opened = null;
  } else {
    seq += 1;
    opened = { resortId, cameraIds, focus, seq };
  }
  notify();
}

export function openLiveCamera(
  resortId: string,
  cameraId: string | null,
  focus: LiveCameraFocus = "none",
) {
  openLiveCameras(resortId, cameraId ? [cameraId] : null, focus);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** そのスキー場で開いているカメラ */
export function useOpenLiveCameras(
  resortId: string | null | undefined,
): OpenLiveCameras | null {
  return useSyncExternalStore(
    subscribe,
    () => (resortId && opened?.resortId === resortId ? opened : null),
    () => null,
  );
}

/** 開いているカメラを表す文字列（開いていなければ null）。開いているかどうかだけを見る画面用 */
export function useOpenLiveCameraId(
  resortId: string | null | undefined,
): string | null {
  return useOpenLiveCameras(resortId)?.cameraIds.join(",") ?? null;
}

let reveal: { resortId: string; cameraId: string } | null = null;

/** 「カメラ」のタブを開いたとき、そのカメラの所まで進めるよう覚えておく */
export function revealLiveCameraInTab(resortId: string, cameraId: string) {
  reveal = { resortId, cameraId };
}

/** 覚えておいたカメラを1度だけ受け取る（タブを開いたとき） */
export function takeLiveCameraTabReveal(resortId: string): string | null {
  if (reveal?.resortId !== resortId) return null;
  const { cameraId } = reveal;
  reveal = null;
  return cameraId;
}
