import { normalizeCrawledName } from "./resortMapMerge";

export type OperationResolutionReason =
  | "matched"
  | "unmapped"
  | "missing"
  | "ambiguous"
  | "status-missing"
  | "status-invalid";

export function operationStatusSymbol(value: unknown): "○" | "△" | "×" | null {
  if (typeof value !== "string") return null;
  const symbol = value.trim();
  if (["○", "〇", "◯"].includes(symbol)) return "○";
  if (symbol === "△") return "△";
  if (["×", "✕", "✖"].includes(symbol)) return "×";
  return null;
}

/** 別名はORで解決し、重複した取得行や複数候補は推測で選ばない。 */
export function createOperationStatusResolver(items: unknown) {
  const byName = new Map<string, Record<string, unknown>[]>();
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    if (typeof item.name !== "string" || !item.name.trim()) continue;
    const key = normalizeCrawledName(item.name);
    byName.set(key, [...(byName.get(key) ?? []), item]);
  }
  return (names: readonly string[] | undefined) => {
    const references = [
      ...new Set((names ?? []).map(normalizeCrawledName).filter(Boolean)),
    ].sort();
    const matches = [
      ...new Set(references.flatMap(name => byName.get(name) ?? [])),
    ];
    const item = matches.length === 1 ? matches[0] : null;
    const status = operationStatusSymbol(item?.status);
    const reason: OperationResolutionReason = !references.length
      ? "unmapped"
      : !matches.length
        ? "missing"
        : matches.length > 1
          ? "ambiguous"
          : item?.status == null || item.status === ""
            ? "status-missing"
            : status === null
              ? "status-invalid"
              : "matched";
    return { references, item, status, reason };
  };
}

/**
 * 取得した行の出典。行が採用中の出典の1つ（`sourceUrl`）を持てばそれだけ、
 * 持たなければカテゴリの出典を全部返す。
 */
export function operationItemSourceUrls(
  item: unknown,
  categoryUrls: readonly string[],
): string[] {
  const url =
    item && typeof item === "object" && !Array.isArray(item)
      ? (item as Record<string, unknown>).sourceUrl
      : undefined;
  return typeof url === "string" && categoryUrls.includes(url)
    ? [url]
    : [...categoryUrls];
}

/**
 * 地図に結び付いたコース・リフトが実際に使った出典だけを、元の並びで返す。
 * 結び付いたものが無ければ、カテゴリの出典を全部返す。
 */
export function usedSourceUrls(
  features: ReadonlyArray<{
    latestStatusName?: string | null;
    sourceUrls?: string[];
  }>,
  categoryUrls: readonly string[],
): string[] {
  const used = new Set(
    features
      .filter(feature => feature.latestStatusName)
      .flatMap(feature => feature.sourceUrls ?? categoryUrls),
  );
  const urls = categoryUrls.filter(url => used.has(url));
  return urls.length ? urls : [...categoryUrls];
}
