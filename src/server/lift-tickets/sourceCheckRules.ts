// 毎日の「料金がいまも公式の出典に載っているか」の点検で、券ごとの記録を進め、
// 公開時に販売終了として扱う（計算・料金表から外す）券を決める規則。DBやブラウザに触らない。
//
// 一時的にページを開けなかっただけで券を外さないよう、次をすべて満たしたときだけ外す:
//   1. 計算結果そのものになる Web・前売・早割の券（窓口の通常料金は外さず、報告だけ）
//   2. 前の点検では出典に金額が見えていた（もともと本文で確かめられない券は対象外）
//   3. 出典のページは開けたのに金額が無い、が20時間以上空けて2回続いた
//      （開けなかった・PDFや画像しかない回は「確かめられない」で、記録を進めない）
//   4. その回の点検全体で、前回は見えていた券が一斉に消えていない（5%以上なら点検側の異常とみなす）
//   5. そのスキー場で、前は見えていた券の半分以上が一度に消えていない（サイトの改装とみなし、人が見る）
// 外した券は、出典に再び金額が見えたら戻す。料金データを保存し直したら、そのシーズンの記録は消して数え直す。

/** 続けて見えなかったと数えるための、点検どうしの最小の間隔 */
export const MISSING_GAP_MS = 20 * 60 * 60 * 1000;
/** この回数続けて見えなかったら外す */
export const EXCLUDE_AFTER_MISSING = 2;
/** 点検全体で、前回は見えていた券のうちこの割合以上が一斉に消えたら、その回は何も外さない */
export const RUN_ABORT_RATIO = 0.05;
/** 一斉に消えた割合を判断するのに要る最低件数（少ないと1件で割合が跳ねる） */
export const RUN_ABORT_MIN_SAMPLE = 40;
/** 1スキー場で、前は見えていた券のうちこの割合を超えて消えたら、そのスキー場は外さない */
export const RESORT_ABORT_RATIO = 0.5;

export type OfferCheckStatus = "found" | "missing" | "unverifiable";

export type OfferCheckRecord = {
  skiResortId: string;
  seasonId: string;
  offerId: string;
  amount: number;
  status: OfferCheckStatus;
  lastFoundAt: Date | null;
  missingSince: Date | null;
  missingCount: number;
  lastMissingAt: Date | null;
  excludedAt: Date | null;
  checkedAt: Date;
  headline: boolean;
  name: string;
  urls: string[];
};

export type JudgedOffer = {
  id: string;
  name: string;
  amount: number;
  urls: string[];
  headline: boolean;
  status: OfferCheckStatus;
};

/** 前回の記録と今回の判定から、今回の記録を作る（外すかどうかは decideExclusions で決める） */
export function nextRecord(
  key: { skiResortId: string; seasonId: string },
  previous: OfferCheckRecord | null,
  judged: JudgedOffer,
  now: Date,
): OfferCheckRecord {
  // 金額が変わった（データを直した）なら、前の記録は別の料金のもの
  const prev = previous?.amount === judged.amount ? previous : null;
  const base = {
    ...key,
    offerId: judged.id,
    amount: judged.amount,
    checkedAt: now,
    headline: judged.headline,
    name: judged.name,
    urls: judged.urls,
  };
  if (judged.status === "found")
    return {
      ...base,
      status: "found",
      lastFoundAt: now,
      missingSince: null,
      missingCount: 0,
      lastMissingAt: null,
      excludedAt: null,
    };
  if (judged.status === "unverifiable")
    return {
      ...base,
      status: "unverifiable",
      lastFoundAt: prev?.lastFoundAt ?? null,
      missingSince: prev?.missingSince ?? null,
      missingCount: prev?.missingCount ?? 0,
      lastMissingAt: prev?.lastMissingAt ?? null,
      excludedAt: prev?.excludedAt ?? null,
    };
  const counted =
    prev?.lastMissingAt != null &&
    now.getTime() - prev.lastMissingAt.getTime() < MISSING_GAP_MS;
  return {
    ...base,
    status: "missing",
    lastFoundAt: prev?.lastFoundAt ?? null,
    missingSince: prev?.missingSince ?? now,
    missingCount: counted
      ? (prev?.missingCount ?? 0)
      : (prev?.missingCount ?? 0) + 1,
    lastMissingAt: counted ? (prev?.lastMissingAt ?? now) : now,
    excludedAt: prev?.excludedAt ?? null,
  };
}

export type ExclusionDecision = {
  /** 今回新しく外した券 */
  excluded: OfferCheckRecord[];
  /** 点検全体の異常で、外すのを見送ったか */
  runAborted: boolean;
  /** 改装などで一斉に消え、外すのを見送ったスキー場 */
  heldResorts: string[];
  newlyMissingRatio: number;
};

/**
 * 外す券を決め、records の excludedAt を書き込む。
 * previous は今回の点検前の記録（offerId ごと）
 */
export function decideExclusions(
  records: OfferCheckRecord[],
  previous: Map<string, OfferCheckRecord>,
  now: Date,
): ExclusionDecision {
  const keyOf = (r: OfferCheckRecord) =>
    `${r.skiResortId}\u0000${r.seasonId}\u0000${r.offerId}`;
  // 前回は見えていて、今回も確かめられた券のうち、今回消えたもの
  const comparable = records.filter(r => {
    const prev = previous.get(keyOf(r));
    return prev?.status === "found" && r.status !== "unverifiable";
  });
  const newlyMissing = comparable.filter(r => r.status === "missing");
  const newlyMissingRatio = comparable.length
    ? newlyMissing.length / comparable.length
    : 0;
  const runAborted =
    comparable.length >= RUN_ABORT_MIN_SAMPLE &&
    newlyMissingRatio >= RUN_ABORT_RATIO;

  const heldResorts = new Set<string>();
  for (const [resortId, list] of Map.groupBy(
    records.filter(r => r.lastFoundAt != null && r.status !== "unverifiable"),
    r => r.skiResortId,
  )) {
    const missing = list.filter(r => r.status === "missing").length;
    if (list.length >= 2 && missing / list.length > RESORT_ABORT_RATIO)
      heldResorts.add(resortId);
  }

  const excluded: OfferCheckRecord[] = [];
  if (!runAborted)
    for (const record of records) {
      if (
        record.excludedAt == null &&
        record.status === "missing" &&
        record.headline &&
        record.lastFoundAt != null &&
        record.missingCount >= EXCLUDE_AFTER_MISSING &&
        !heldResorts.has(record.skiResortId)
      ) {
        record.excludedAt = now;
        excluded.push(record);
      }
    }
  return {
    excluded,
    runAborted,
    heldResorts: [...heldResorts].sort(),
    newlyMissingRatio,
  };
}

/** 日本時間の日付（YYYY-MM-DD）の前日 */
const dayBeforeInJapan = (date: Date) =>
  new Date(date.getTime() + 9 * 3_600_000 - 86_400_000)
    .toISOString()
    .slice(0, 10);

/**
 * 公開する料金データで、外した券を「販売終了」として扱う（販売終了日を、外した日の前日にする）。
 * 券そのものは消さない（差額指定の base_offer_id など、他の券からの参照を壊さないため）。
 * 元の文書は書き換えず、写しを返す
 */
export function applyOfferExclusions<
  T extends { offers?: Array<Record<string, unknown>> },
>(data: T, excluded: ReadonlyMap<string, Date>): T {
  if (excluded.size === 0 || !Array.isArray(data.offers)) return data;
  return {
    ...data,
    offers: data.offers.map(offer => {
      const at = excluded.get(String(offer.id));
      if (!at) return offer;
      const period = (offer.sales_period ?? {}) as Record<string, unknown>;
      return {
        ...offer,
        sales_period: { ...period, end: dayBeforeInJapan(at) },
      };
    }),
  };
}
