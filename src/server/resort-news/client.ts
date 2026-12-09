import "server-only";

import {
  fetchInternalDataApi,
  InternalDataApiError,
  usesRemoteDataApi,
} from "@/lib/internalDataApiClient";
import {
  type ResortNewsCreate,
  type ResortNewsRecord,
  type ResortNewsStatusChange,
  type ResortNewsWriteResult,
  resortNewsCreateSchema,
  resortNewsListResponseSchema,
  resortNewsStatusChangeSchema,
  resortNewsWriteResultSchema,
} from "./contract";
import {
  createResortNewsDirect,
  findActiveResortNewsDirect,
  findAdminResortNewsDirect,
  setResortNewsStatusDirect,
} from "./repository";

export const RESORT_NEWS_API_PATH = "/api/admin/resort-news";

const parseRemote = async <T>(
  response: Response,
  schema: {
    safeParse(value: unknown): { success: true; data: T } | { success: false };
  },
): Promise<T> => {
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success)
    throw new InternalDataApiError(
      "ニュースAPIの応答形式が不正です。",
      response.status,
    );
  return parsed.data;
};

/**
 * 画面が使う窓口。API_BASE_URL を設定したローカルサーバーは本番APIを、
 * 本番サーバーは同じDBを直接読む。
 */
export const findActiveResortNews = async (): Promise<ResortNewsRecord[]> => {
  if (!usesRemoteDataApi()) return findActiveResortNewsDirect();
  let response: Response;
  try {
    response = await fetchInternalDataApi(
      `${RESORT_NEWS_API_PATH}?view=active`,
    );
  } catch (error) {
    // ニュースの入口を持たない古いデータAPIでは、ニュースなしで画面を出す
    if (error instanceof InternalDataApiError && error.status === 404)
      return [];
    throw error;
  }
  return (await parseRemote(response, resortNewsListResponseSchema)).news;
};

export const findAdminResortNews = async (): Promise<ResortNewsRecord[]> => {
  if (!usesRemoteDataApi()) return findAdminResortNewsDirect();
  const response = await fetchInternalDataApi(RESORT_NEWS_API_PATH);
  return (await parseRemote(response, resortNewsListResponseSchema)).news;
};

export const createResortNews = async (
  rawWrite: ResortNewsCreate,
): Promise<ResortNewsWriteResult> => {
  const write = resortNewsCreateSchema.parse(rawWrite);
  if (!usesRemoteDataApi()) return createResortNewsDirect(write);
  const response = await fetchInternalDataApi(RESORT_NEWS_API_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(write),
  });
  return parseRemote(response, resortNewsWriteResultSchema);
};

export const setResortNewsStatus = async (
  rawChange: ResortNewsStatusChange,
): Promise<ResortNewsWriteResult> => {
  const change = resortNewsStatusChangeSchema.parse(rawChange);
  if (!usesRemoteDataApi()) return setResortNewsStatusDirect(change);
  const response = await fetchInternalDataApi(RESORT_NEWS_API_PATH, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
  return parseRemote(response, resortNewsWriteResultSchema);
};
