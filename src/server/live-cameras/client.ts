import "server-only";

import {
  fetchInternalDataApi,
  InternalDataApiError,
  usesRemoteDataApi,
} from "@/lib/internalDataApiClient";
import {
  type LiveCameraAdminSave,
  type LiveCameraAdminSaveResult,
  type LiveCameraRecord,
  liveCameraAdminSaveResultSchema,
  liveCameraAdminSaveSchema,
  liveCameraListResponseSchema,
} from "./contract";
import {
  findAllLiveCamerasDirect,
  findLiveCamerasDirect,
  saveLiveCamerasByAdminDirect,
} from "./repository";

export const LIVE_CAMERAS_API_PATH = "/api/admin/live-cameras";

const parseRemote = async <T>(
  response: Response,
  schema: {
    safeParse(value: unknown): { success: true; data: T } | { success: false };
  },
): Promise<T> => {
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success)
    throw new InternalDataApiError(
      "ライブカメラAPIの応答形式が不正です。",
      response.status,
    );
  return parsed.data;
};

/**
 * 画面が使う窓口。API_BASE_URL を設定したローカルサーバーは本番APIを、
 * 本番サーバーは同じDBを直接読む。
 */
export const findLiveCameras = async (
  resortIds: readonly string[],
): Promise<LiveCameraRecord[]> => {
  if (resortIds.length === 0) return [];
  if (!usesRemoteDataApi()) return findLiveCamerasDirect(resortIds);
  const query = new URLSearchParams({ resortIds: resortIds.join(",") });
  const response = await fetchInternalDataApi(
    `${LIVE_CAMERAS_API_PATH}?${query}`,
  );
  return (await parseRemote(response, liveCameraListResponseSchema)).cameras;
};

export const findAllLiveCameras = async (): Promise<LiveCameraRecord[]> => {
  if (!usesRemoteDataApi()) return findAllLiveCamerasDirect();
  const response = await fetchInternalDataApi(LIVE_CAMERAS_API_PATH);
  return (await parseRemote(response, liveCameraListResponseSchema)).cameras;
};

export const saveLiveCamerasByAdmin = async (
  rawWrite: LiveCameraAdminSave,
): Promise<LiveCameraAdminSaveResult> => {
  const write = liveCameraAdminSaveSchema.parse(rawWrite);
  if (!usesRemoteDataApi()) return saveLiveCamerasByAdminDirect(write);
  const response = await fetchInternalDataApi(LIVE_CAMERAS_API_PATH, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(write),
  });
  return parseRemote(response, liveCameraAdminSaveResultSchema);
};
