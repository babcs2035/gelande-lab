import "server-only";

import {
  type ResortLiveCameraView,
  toLiveCameraView,
} from "@/features/live-cameras/model";
import { readPublicResortAccess } from "@/server/ski-resorts/publicAccess";
import { findLiveCameras } from "./client";

/**
 * 公開中のスキー場のライブカメラを、渡した順にスキー場ごとに返す。
 * 結合先のスキー場には、結合元のカメラもまとめて出す。
 */
export async function getResortLiveCameraLists(
  resortIds: string[],
): Promise<ResortLiveCameraView[][]> {
  const { sourceIdsByResort } = await readPublicResortAccess();
  const idsByResort = resortIds.map(id =>
    sourceIdsByResort.has(id)
      ? [...new Set([id, ...(sourceIdsByResort.get(id) ?? [])])]
      : [],
  );
  const cameras = await findLiveCameras([...new Set(idsByResort.flat())]);
  return idsByResort.map(ids =>
    ids.flatMap(id =>
      cameras
        .filter(camera => camera.resortId === id)
        .flatMap(camera => toLiveCameraView(camera) ?? []),
    ),
  );
}
