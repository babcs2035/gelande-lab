// 詳細の天気タブと地図に出すライブカメラを、スキー場ごとに取得する．
import { getResortLiveCameraLists } from "@/server/live-cameras/publicQueries";
import { respondToPublicQuery } from "@/server/publicQueryHttp";
import { resortLiveCamerasQuerySchema } from "@/server/ski-resorts/queryContract";

/** 渡したスキー場の順で、公開するカメラだけを返す． */
export function POST(request: Request): Promise<Response> {
  return respondToPublicQuery(
    request,
    resortLiveCamerasQuerySchema,
    ({ ids }) => getResortLiveCameraLists(ids),
  );
}
