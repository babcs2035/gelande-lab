"use client";

import { useEffect, useMemo, useState } from "react";
import { getResortLiveCameraLists } from "@/shared/queries/resorts";
import { useFailedLiveCameras } from "./failedCameras";
import type { ResortLiveCameraView } from "./model";

// 天気タブと地図が同じ結果を使い、開き直すたびに読み直さない
const loaded = new Map<string, ResortLiveCameraView[]>();
const pending = new Map<string, Promise<ResortLiveCameraView[]>>();
const MAX_REMEMBERED_RESORTS = 30;
const NO_CAMERAS: ResortLiveCameraView[] = [];

const load = (resortId: string): Promise<ResortLiveCameraView[]> => {
  const cached = loaded.get(resortId);
  if (cached) return Promise.resolve(cached);
  let request = pending.get(resortId);
  if (!request) {
    request = getResortLiveCameraLists([resortId])
      .then(lists => {
        const cameras = lists[0] ?? NO_CAMERAS;
        if (loaded.size >= MAX_REMEMBERED_RESORTS)
          loaded.delete(loaded.keys().next().value ?? "");
        loaded.set(resortId, cameras);
        return cameras;
      })
      .finally(() => pending.delete(resortId));
    pending.set(resortId, request);
  }
  return request;
};

/**
 * 1スキー場のライブカメラ。読み込み中と、読めなかったときは空を返す
 * （カメラは補助の情報なので、失敗を画面に出さない）。
 * 開いている間に映らなかったカメラは、埋め込みを外して公式ページへのリンクだけにする。
 */
export const useResortLiveCameras = (
  resortId: string | null | undefined,
): ResortLiveCameraView[] => {
  const [state, setState] = useState<{
    resortId: string;
    cameras: ResortLiveCameraView[];
  } | null>(null);
  useEffect(() => {
    if (!resortId) return;
    let cancelled = false;
    load(resortId).then(
      cameras => {
        if (!cancelled) setState({ resortId, cameras });
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [resortId]);
  const failed = useFailedLiveCameras();
  const cameras = !resortId
    ? NO_CAMERAS
    : (loaded.get(resortId) ??
      (state?.resortId === resortId ? state.cameras : NO_CAMERAS));
  return useMemo(
    () =>
      cameras.some(camera => camera.embed && failed.has(camera.id))
        ? cameras.map(camera =>
            camera.embed && failed.has(camera.id)
              ? { ...camera, embed: null }
              : camera,
          )
        : cameras,
    [cameras, failed],
  );
};
