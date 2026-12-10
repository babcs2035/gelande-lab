import "server-only";

import {
  fetchInternalDataApi,
  InternalDataApiError,
  usesRemoteDataApi,
} from "@/lib/internalDataApiClient";
import {
  type OperatingPeriodRecord,
  type OperatingPeriodsWrite,
  type OperatingPeriodsWriteResult,
  operatingPeriodListResponseSchema,
  operatingPeriodsWriteResultSchema,
  operatingPeriodsWriteSchema,
} from "./contract";
import {
  findOperatingPeriodsDirect,
  replaceOperatingPeriodsDirect,
} from "./repository";

export const OPERATING_PERIODS_API_PATH = "/api/admin/operating-periods";

const parseRemote = async <T>(
  response: Response,
  schema: {
    safeParse(value: unknown): { success: true; data: T } | { success: false };
  },
): Promise<T> => {
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success)
    throw new InternalDataApiError(
      "営業期間APIの応答形式が不正です。",
      response.status,
    );
  return parsed.data;
};

/**
 * 管理画面が使う窓口。API_BASE_URL を設定したローカルサーバーは本番APIを、
 * 本番サーバーは同じDBを直接読む。
 * 一覧の判定に使う今季の期間は、スキー場の一覧（view=map）に載せて返すので、ここでは読まない。
 */
export const findOperatingPeriods = async (): Promise<
  OperatingPeriodRecord[]
> => {
  if (!usesRemoteDataApi()) return findOperatingPeriodsDirect();
  const response = await fetchInternalDataApi(OPERATING_PERIODS_API_PATH);
  return (await parseRemote(response, operatingPeriodListResponseSchema))
    .periods;
};

export const replaceOperatingPeriods = async (
  rawWrite: OperatingPeriodsWrite,
): Promise<OperatingPeriodsWriteResult> => {
  const write = operatingPeriodsWriteSchema.parse(rawWrite);
  if (!usesRemoteDataApi()) return replaceOperatingPeriodsDirect(write);
  const response = await fetchInternalDataApi(OPERATING_PERIODS_API_PATH, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(write),
  });
  return parseRemote(response, operatingPeriodsWriteResultSchema);
};
