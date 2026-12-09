import type { LatestStatusCapabilityFile } from "@/features/latest-status-mapping/types.capability";
import { findCapabilityGaps } from "@/features/latest-status-mapping/utils/capability";
import {
  CRAWL_LATEST_OPERATION_STATUSES,
  type CrawlLatestCategoryKind,
  type CrawlLatestRunInput,
} from "./contract";

type CrawlLatestCategory = CrawlLatestRunInput["categories"][number];
type CrawlLatestIssue = CrawlLatestRunInput["issues"][number];
type CrawlLatestIssueDetails = Exclude<CrawlLatestIssue["details"], undefined>;

type CategoryMetrics = {
  itemCount: number;
  usableItemCount: number;
  names: string[];
};

export type CrawlLatestCategoryValidation = CategoryMetrics & {
  kind: CrawlLatestCategoryKind;
  state: CrawlLatestCategory["state"];
  validationState: "VALID" | "WARNING" | "INVALID";
  eligibleForCurrent: boolean;
};

/**
 * サーバー側で足す検査結果。内容不正は昇格を止めるERROR、capability台帳との
 * 差分は人が見直すためのWARNINGで、後者は昇格を止めない。
 */
export type CrawlLatestServerValidationIssue = CrawlLatestIssue & {
  categoryKind: CrawlLatestCategoryKind;
  severity: "ERROR" | "WARNING";
  blocksPromotion: boolean;
};

export type CrawlLatestPersistenceValidation = {
  categories: CrawlLatestCategoryValidation[];
  serverIssues: CrawlLatestServerValidationIssue[];
  /** 保存する警告。全面休止の実行では天気・コメントの警告を含めない。 */
  issues: CrawlLatestIssue[];
  outcome: "SUCCESS" | "PARTIAL" | "FAILED";
};

type ContentInspection = CategoryMetrics & {
  state: CrawlLatestCategory["state"];
  issues: CrawlLatestServerValidationIssue[];
};

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const issue = (
  categoryKind: CrawlLatestCategoryKind,
  code: string,
  message: string,
  options: {
    occurrences?: number;
    details?: CrawlLatestIssueDetails;
    /** 表示は続けて、人が見直すためだけに残す警告。 */
    notice?: boolean;
  } = {},
): CrawlLatestServerValidationIssue => ({
  categoryKind,
  severity: options.notice ? "WARNING" : "ERROR",
  code,
  message,
  occurrences: options.occurrences ?? 1,
  blocksPromotion: !options.notice,
  ...(options.details === undefined ? {} : { details: options.details }),
});

/**
 * ページは開けたが掲載がない状態は失敗ではない。空の結果も現在値にして、
 * 前回の値を出し続けないようにする。
 */
const notPublished = (
  itemCount: number,
  names: string[] = [],
): ContentInspection => ({
  state: "EMPTY",
  itemCount,
  usableItemCount: 0,
  names,
  issues: [],
});

const inspectComment = (category: CrawlLatestCategory): ContentInspection => {
  if (!isRecord(category.data)) return notPublished(0);

  const value = category.data.value;
  if (typeof value !== "string" || value.trim() === "") {
    return notPublished(typeof value === "string" ? 1 : 0);
  }

  return {
    state: category.state,
    itemCount: 1,
    usableItemCount: 1,
    names: [],
    issues: [],
  };
};

const WEATHER_VALUE_KEYS = [
  "weather",
  "temperature",
  "snowDepth",
  "snowfall",
  "condition",
  "windSpeed",
] as const;

const isActualWeatherValue = (value: unknown): boolean =>
  (typeof value === "number" && Number.isFinite(value)) ||
  (typeof value === "string" && value.trim() !== "");

const inspectWeather = (category: CrawlLatestCategory): ContentInspection => {
  if (!isRecord(category.data)) return notPublished(0);

  const entries = Object.entries(category.data);
  const usablePointNames = entries.flatMap(([name, point]) => {
    if (!isRecord(point)) return [];
    return WEATHER_VALUE_KEYS.some(key => isActualWeatherValue(point[key]))
      ? [name]
      : [];
  });
  if (usablePointNames.length === 0) {
    return notPublished(
      entries.length,
      entries.map(([name]) => name),
    );
  }

  return {
    state: category.state,
    itemCount: entries.length,
    usableItemCount: usablePointNames.length,
    names: entries.map(([name]) => name),
    issues: [],
  };
};

const KNOWN_OPERATION_STATUSES = new Set<string>(
  CRAWL_LATEST_OPERATION_STATUSES,
);

const inspectOperations = (
  category: CrawlLatestCategory,
): ContentInspection => {
  const kind = category.kind;
  if (kind !== "COURSES" && kind !== "LIFTS") {
    throw new TypeError(`Unexpected operation category: ${kind}`);
  }
  if (!Array.isArray(category.data) || category.data.length === 0) {
    return notPublished(0);
  }

  const emptyNameIndexes: number[] = [];
  const missingStatusIndexes: number[] = [];
  const unknownStatuses: Array<{ index: number; status: string }> = [];
  const invalidShapeIndexes: number[] = [];
  const normalizedNames: Array<string | null> = [];
  const individuallyValidIndexes = new Set<number>();

  for (const [index, item] of category.data.entries()) {
    if (!isRecord(item)) {
      invalidShapeIndexes.push(index);
      normalizedNames.push(null);
      continue;
    }

    const name = typeof item.name === "string" ? item.name.trim() : "";
    normalizedNames.push(name === "" ? null : name);
    if (name === "") emptyNameIndexes.push(index);

    const status = item.status;
    if (status === null || status === undefined) {
      missingStatusIndexes.push(index);
    } else if (
      typeof status !== "string" ||
      !KNOWN_OPERATION_STATUSES.has(status)
    ) {
      unknownStatuses.push({ index, status: String(status) });
    }

    // 状態が読めない項目は「不明」として表示するので、名前があれば使える。
    if (
      name !== "" &&
      (status === null ||
        status === undefined ||
        (typeof status === "string" && KNOWN_OPERATION_STATUSES.has(status)))
    ) {
      individuallyValidIndexes.add(index);
    }
  }

  const nameCounts = new Map<string, number>();
  for (const name of normalizedNames) {
    if (name === null) continue;
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  const duplicateNames = [...nameCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([name]) => name)
    .sort();
  const duplicateNameSet = new Set(duplicateNames);
  const usableItemCount = normalizedNames.reduce(
    (count, name, index) =>
      count +
      (name !== null &&
      !duplicateNameSet.has(name) &&
      individuallyValidIndexes.has(index)
        ? 1
        : 0),
    0,
  );

  const issues: CrawlLatestServerValidationIssue[] = [];
  if (invalidShapeIndexes.length > 0) {
    issues.push(
      issue(
        kind,
        "SERVER_VALIDATION.OPERATION_INVALID_ITEM",
        `Every ${kind.toLowerCase()} item must be an object.`,
        {
          occurrences: invalidShapeIndexes.length,
          details: { indexes: invalidShapeIndexes },
        },
      ),
    );
  }
  if (emptyNameIndexes.length > 0) {
    issues.push(
      issue(
        kind,
        "SERVER_VALIDATION.OPERATION_NAME_EMPTY",
        `Every ${kind.toLowerCase()} item must have a non-empty name.`,
        {
          occurrences: emptyNameIndexes.length,
          details: { indexes: emptyNameIndexes },
        },
      ),
    );
  }
  if (missingStatusIndexes.length > 0) {
    issues.push(
      issue(
        kind,
        "SERVER_VALIDATION.OPERATION_STATUS_MISSING",
        `Some ${kind.toLowerCase()} items have no readable status and are shown as unknown.`,
        {
          occurrences: missingStatusIndexes.length,
          details: { indexes: missingStatusIndexes },
          notice: true,
        },
      ),
    );
  }
  if (unknownStatuses.length > 0) {
    issues.push(
      issue(
        kind,
        "SERVER_VALIDATION.OPERATION_STATUS_UNKNOWN",
        `Every ${kind.toLowerCase()} item must use a known status.`,
        {
          occurrences: unknownStatuses.length,
          details: { items: unknownStatuses },
        },
      ),
    );
  }
  if (duplicateNames.length > 0) {
    issues.push(
      issue(
        kind,
        "SERVER_VALIDATION.OPERATION_DUPLICATE_NAME",
        `Duplicate ${kind.toLowerCase()} names are ambiguous; affected mappings are shown as unknown.`,
        {
          occurrences: duplicateNames.length,
          details: { names: duplicateNames },
          notice: true,
        },
      ),
    );
  }

  return {
    state: category.state,
    itemCount: category.data.length,
    usableItemCount,
    names: normalizedNames.filter((name): name is string => name !== null),
    issues,
  };
};

/**
 * NEWS は一覧のURL（sourceUrls）が本体。項目を読むクローラーは data に項目も入れる。
 * 件数は、項目があれば項目の数、無ければ一覧のURLの数。
 */
const newsItemCount = (category: CrawlLatestCategory): number =>
  Array.isArray(category.data)
    ? category.data.length
    : category.sourceUrls.length;

const inspectNews = (category: CrawlLatestCategory): ContentInspection => ({
  state: category.sourceUrls.length > 0 ? "SUCCESS" : "EMPTY",
  itemCount: newsItemCount(category),
  usableItemCount: newsItemCount(category),
  names: [],
  issues: [],
});

const inspectSuccessfulCategory = (
  category: CrawlLatestCategory,
): ContentInspection => {
  if (category.kind === "NEWS") return inspectNews(category);
  if (category.kind === "COMMENT") return inspectComment(category);
  if (category.kind === "WEATHER") return inspectWeather(category);
  return inspectOperations(category);
};

const metricsWithoutPromotionValidation = (
  category: CrawlLatestCategory,
): CategoryMetrics => {
  if (category.kind === "NEWS") {
    return {
      itemCount: newsItemCount(category),
      usableItemCount: newsItemCount(category),
      names: [],
    };
  }
  const data = category.data;
  if (data === undefined || data === null) {
    return { itemCount: 0, usableItemCount: 0, names: [] };
  }
  if (category.kind === "COMMENT") {
    const value = isRecord(data) ? data.value : undefined;
    const usable = typeof value === "string" && value.trim() !== "";
    return {
      itemCount: value === null || value === undefined ? 0 : 1,
      usableItemCount: usable ? 1 : 0,
      names: [],
    };
  }
  if (category.kind === "WEATHER" && isRecord(data)) {
    const entries = Object.entries(data);
    return {
      itemCount: entries.length,
      usableItemCount: entries.filter(([, point]) => {
        if (!isRecord(point)) return false;
        return WEATHER_VALUE_KEYS.some(key => isActualWeatherValue(point[key]));
      }).length,
      names: entries.map(([name]) => name),
    };
  }
  if (Array.isArray(data)) {
    const names = data.flatMap(item => {
      if (!isRecord(item) || typeof item.name !== "string") return [];
      const name = item.name.trim();
      return name === "" ? [] : [name];
    });
    return {
      itemCount: data.length,
      usableItemCount: 0,
      names,
    };
  }
  return { itemCount: 1, usableItemCount: 0, names: [] };
};

const getRunOutcome = (
  categories: CrawlLatestCategoryValidation[],
): CrawlLatestPersistenceValidation["outcome"] => {
  if (categories.every(category => category.validationState === "INVALID")) {
    return "FAILED";
  }
  if (categories.some(category => category.validationState !== "VALID")) {
    return "PARTIAL";
  }
  return "SUCCESS";
};

const NOT_POSTED_KEYS = {
  comment: "COMMENT",
  weather: "WEATHER",
} as const;

/**
 * クローラーが公式ページで「今日はこの欄が載っていない」と確かめた欄。
 * `rawPayload.notPosted` に欄ごとの理由（開業前の告知・空の欄など）が入る。
 * 理由が空のものは数えない。
 */
const notPostedCategories = (rawPayload: unknown): Set<string> => {
  const notPosted =
    isRecord(rawPayload) && isRecord(rawPayload.notPosted)
      ? rawPayload.notPosted
      : {};
  const categories = new Set<string>();
  for (const [key, category] of Object.entries(NOT_POSTED_KEYS)) {
    const reason = notPosted[key];
    if (typeof reason === "string" && reason.trim() !== "") {
      categories.add(category);
    }
  }
  return categories;
};

/**
 * 冬季に取得できると台帳が記録している項目が、今回の結果に無い場合の警告。
 * クローラーが「公式に載っていない」と理由つきで示した欄は対象にしない。
 *
 * オフシーズンには掲載自体が消えるので、営業期間の実行だけを対象にする。台帳が
 * ないスキー場では何も出ないため、警告がないことを正常と読み替えてはいけない。
 * 現在値の昇格は止めない。人が台帳を見直すための手がかりとして残す。
 */
export const buildCapabilityGapIssues = (
  input: CrawlLatestRunInput,
  capability: LatestStatusCapabilityFile | null,
): CrawlLatestServerValidationIssue[] => {
  if (!capability || input.sourceMode !== "LIVE") return [];
  const month = new Date(input.observedAt).getUTCMonth() + 1;
  // JSTの12〜3月。春営業だけのスキー場は台帳側が false になるので対象外になる。
  if (month > 3 && month < 12) return [];
  const notPosted = notPostedCategories(input.rawPayload);
  // 営業状況の欠損は、現在使っている対応表を基準に保存時に検証する。
  // 冬季の固定件数・名称一覧は、公式の掲載変更を障害と誤認するため使わない。
  return findCapabilityGaps(capability, input.rawPayload)
    .filter(gap => gap.category !== "COURSES" && gap.category !== "LIFTS")
    .filter(gap => !notPosted.has(gap.category))
    .map(gap => ({
      categoryKind: gap.category,
      severity: "WARNING" as const,
      code: gap.code,
      message: gap.message,
      occurrences: 1,
      blocksPromotion: false,
    }));
};

const CLOSED_STATUSES = new Set(["×", "✕"]);

/**
 * コースかリフトが1件以上あり、すべて休止の実行。シーズン外や全面休業の日は
 * 天気・コメントが空や仮の値になりやすいので、その警告は出さない。
 */
export const isFullyClosedRun = (input: CrawlLatestRunInput): boolean =>
  input.categories.some(
    category =>
      (category.kind === "COURSES" || category.kind === "LIFTS") &&
      category.state === "SUCCESS" &&
      Array.isArray(category.data) &&
      category.data.length > 0 &&
      category.data.every(
        item =>
          isRecord(item) &&
          typeof item.status === "string" &&
          CLOSED_STATUSES.has(item.status),
      ),
  );

const SUPPRESSED_WHEN_CLOSED = new Set<CrawlLatestCategoryKind>([
  "WEATHER",
  "COMMENT",
]);

export const buildCrawlLatestPersistenceValidation = (
  input: CrawlLatestRunInput,
  capability: LatestStatusCapabilityFile | null = null,
): CrawlLatestPersistenceValidation => {
  const inspections = new Map<CrawlLatestCategoryKind, ContentInspection>();
  const serverIssues: CrawlLatestServerValidationIssue[] = [
    ...buildCapabilityGapIssues(input, capability),
  ];

  for (const category of input.categories) {
    const inspection =
      category.state === "SUCCESS"
        ? inspectSuccessfulCategory(category)
        : {
            ...metricsWithoutPromotionValidation(category),
            state: category.state,
            issues: [],
          };
    inspections.set(category.kind, inspection);
    serverIssues.push(...inspection.issues);
  }

  const closed = isFullyClosedRun(input);
  const keep = (candidate: CrawlLatestIssue) =>
    !(
      closed &&
      candidate.categoryKind !== undefined &&
      SUPPRESSED_WHEN_CLOSED.has(candidate.categoryKind)
    );
  const keptServerIssues = serverIssues.filter(keep);
  const allIssues: CrawlLatestIssue[] = [
    ...input.issues,
    ...keptServerIssues,
  ].filter(keep);
  const categories = input.categories.map(category => {
    const inspection = inspections.get(category.kind);
    if (!inspection) {
      throw new TypeError(`Missing category inspection: ${category.kind}`);
    }
    const applicableIssues = allIssues.filter(
      candidate =>
        candidate.categoryKind === undefined ||
        candidate.categoryKind === category.kind,
    );
    const blocksPromotion = applicableIssues.some(
      candidate => candidate.blocksPromotion,
    );
    const hasError = applicableIssues.some(
      candidate => candidate.severity === "ERROR" && candidate.blocksPromotion,
    );
    const validationState =
      inspection.state === "FAILED" || hasError || blocksPromotion
        ? "INVALID"
        : applicableIssues.length > 0
          ? "WARNING"
          : "VALID";
    // 掲載なし（EMPTY）や非対応も現在値にして、前回の値を残さない。
    const eligibleForCurrent =
      input.sourceMode === "LIVE" &&
      inspection.state !== "FAILED" &&
      validationState !== "INVALID";

    return {
      kind: category.kind,
      state: inspection.state,
      validationState,
      eligibleForCurrent,
      itemCount: inspection.itemCount,
      usableItemCount: inspection.usableItemCount,
      names: inspection.names,
    } satisfies CrawlLatestCategoryValidation;
  });

  return {
    categories,
    serverIssues: keptServerIssues,
    issues: allIssues,
    outcome: getRunOutcome(categories),
  };
};
