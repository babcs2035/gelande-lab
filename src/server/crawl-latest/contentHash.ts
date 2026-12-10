import { createHash } from "node:crypto";
import type { CrawlLatestCategoryKind } from "./contract";

const canonicalJson = (value: unknown): string => {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("Non-finite numbers are not valid JSON");
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (typeof value === "object") {
    return `{${Object.entries(value)
      .filter(([, nested]) => nested !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, nested]) => `${JSON.stringify(key)}:${canonicalJson(nested)}`)
      .join(",")}}`;
  }
  throw new TypeError("Value is not JSON serializable");
};

export const hashCrawlLatestJson = (value: unknown): string =>
  createHash("sha256").update(canonicalJson(value)).digest("hex");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** 公式の更新時刻の欄。状態が同じでも回ごとに変わるので、比較には入れない。 */
const UPDATE_TIME_FIELDS = new Set(["update", "updateTime"]);

const withoutUpdateTime = (value: unknown): unknown =>
  isRecord(value)
    ? Object.fromEntries(
        Object.entries(value).filter(([key]) => !UPDATE_TIME_FIELDS.has(key)),
      )
    : value;

/**
 * 前回の取得と中身が同じかを比べるためのハッシュ。
 *
 * コース・リフトの各行と天気の各地点からは、更新時刻を除いて作る。
 * 名前・状態・備考・天気の値が同じなら、更新時刻だけが進んでも同じ値になる。
 */
export const hashCrawlLatestCategoryContent = (
  kind: CrawlLatestCategoryKind,
  data: unknown,
): string => {
  if ((kind === "COURSES" || kind === "LIFTS") && Array.isArray(data)) {
    return hashCrawlLatestJson(data.map(withoutUpdateTime));
  }
  if (kind === "WEATHER" && isRecord(data)) {
    return hashCrawlLatestJson(
      Object.fromEntries(
        Object.entries(data).map(([point, values]) => [
          point,
          withoutUpdateTime(values),
        ]),
      ),
    );
  }
  return hashCrawlLatestJson(data);
};
