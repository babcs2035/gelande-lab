import "server-only";

import {
  isResortNewsBriefTone,
  isResortNewsKind,
  type ResortNewsView,
  resortNewsHeadline,
  sortResortNews,
} from "@/features/resort-news/model";
import { findActiveResortNews } from "./client";

/**
 * 掲載中のニュースをスキー場ごとにまとめる。先頭が一覧のカードに出す1件。
 * 知らない種類（新しい版が入れたもの）は出さない。
 */
export async function readActiveResortNewsByResort(): Promise<
  Map<string, ResortNewsView[]>
> {
  const byResort = new Map<string, ResortNewsView[]>();
  for (const record of await findActiveResortNews()) {
    if (!isResortNewsKind(record.kind) || !record.publishedAt) continue;
    const items = byResort.get(record.resortId) ?? [];
    items.push({
      id: record.id,
      kind: record.kind,
      text: record.text,
      body: record.body,
      briefTone: isResortNewsBriefTone(record.tone) ? record.tone : null,
      sourceUrl: record.sourceUrl,
      publishedAt: record.publishedAt,
    });
    byResort.set(record.resortId, items);
  }
  return byResort;
}

/** 結合先のスキー場には、結合元のニュースもまとめて出す */
export const resortNewsOf = (
  byResort: ReadonlyMap<string, ResortNewsView[]>,
  resort: {
    id: string;
    sourceResortIds?: readonly string[] | null;
    nameJa?: string | null;
    shortName?: string | null;
  },
): ResortNewsView[] =>
  sortResortNews(
    [...new Set([resort.id, ...(resort.sourceResortIds ?? [])])].flatMap(
      id => byResort.get(id) ?? [],
    ),
  ).map(item =>
    item.briefTone
      ? {
          ...item,
          text: resortNewsHeadline(item.text, [
            resort.shortName,
            resort.nameJa,
          ]),
        }
      : item,
  );
