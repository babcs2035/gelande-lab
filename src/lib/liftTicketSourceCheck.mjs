// リフト券データの料金が、いまも出典の公式ページに載っているかを確かめる判定。
// 手元の見張り（watch-ski-official-pages の page-watch.mjs）と、本番の日次の点検で同じ判定を使う。
//
// 料金ページの「前回との差分」だけでは、見張りを始めた時点ですでに消えていた料金や、
// 料金を読み取れないページの変化を見逃す（ハンターマウンテン塩原の早割 4,200円が販売終了後も
// 計算に使われ続けた）。そこで、データの各券の金額が、出典のページの本文にいま書かれているかを毎回確かめる。

/** 計算結果そのものに使われる割引の理由（Web・前売・早割）。計算側の isPurchaseMethodOffer と同じ */
const PURCHASE_METHOD_REASONS = ["online_purchase", "advance_purchase"];
const AUTOMATIC_REASONS = [
  ...PURCHASE_METHOD_REASONS,
  "special_day",
  "kids_day",
];

/**
 * 誰でも買えるので、通常料金より安ければ計算結果そのものになる割引の券か。
 * この券の料金が公式から消えると、画面にそのまま誤った最安値が出る
 * @param {{ discount_reasons?: string[] | null, target_genders?: unknown, target_qualification?: unknown }} offer
 */
export function isHeadlineDiscount(offer) {
  const reasons = offer.discount_reasons ?? [];
  return (
    reasons.some(r => PURCHASE_METHOD_REASONS.includes(r)) &&
    reasons.every(r => AUTOMATIC_REASONS.includes(r)) &&
    offer.target_genders == null &&
    offer.target_qualification == null
  );
}

/**
 * 本文に書かれた金額（「4,200」「4200」「４，２００」）の集合。
 * 「税込 / 5,800 / 円」のように数字と円が別の要素に分かれていても拾えるよう、円の有無は見ない。
 * 料金データは返金される保証金（ICカードのデポジット）を除いた実質の負担で記録する決まりなので、
 * 本文に保証金の案内があれば、表示額から保証金を引いた額も載っているとみなす（6,100円（保証金500円込）→ 5,600円）
 * @param {string} text
 * @returns {Set<number>}
 */
export function amountsInText(text) {
  const normalized = text.normalize("NFKC");
  const found = new Set();
  for (const m of normalized.matchAll(/\d{1,3}(?:,\d{3})+|\d+/gu))
    found.add(Number(m[0].replaceAll(",", "")));
  if (/保証金|デポジット|deposit/iu.test(normalized)) {
    const deposits = new Set([500]);
    for (const m of normalized.matchAll(
      /(?:保証金|デポジット|deposit)[^\d]{0,12}(\d[\d,]{2,4})\s*円/giu,
    )) {
      const amount = Number(m[1].replaceAll(",", ""));
      if (amount >= 100 && amount <= 3000) deposits.add(amount);
    }
    for (const amount of [...found])
      for (const deposit of deposits)
        if (amount > deposit) found.add(amount - deposit);
  }
  return found;
}

/** 料金を本文の文字として確かめられない出典（PDF・画像）。中身のハッシュでしか比べられない */
export const isFileUrl = url =>
  /\.(?:pdf|png|jpe?g|gif|webp|svg|avif)(?:[?#]|$)/iu.test(url);

/**
 * 確かめる券: 販売・利用が終わっておらず、金額があり、出典にWebページを持つもの
 * @param {any} data リフト券JSON（1スキー場×1シーズン）
 * @param {string} today YYYY-MM-DD（日本時間）
 * @param {(url: string) => boolean} [watched] 見張るURLか（天気サイト・雪マジ等を除く）
 * @returns {Array<{ id: string, name: string, amount: number, urls: string[], headline: boolean }>}
 */
export function offersToVerify(data, today, watched = () => true) {
  if (data?.season?.end_date && data.season.end_date < today) return [];
  const urlOf = new Map(
    (data?.sources ?? [])
      .filter(s => s.capture_success !== false)
      .map(s => [s.id, s.url]),
  );
  const out = [];
  for (const offer of data?.offers ?? []) {
    const amount = offer.price?.amount;
    if (typeof amount !== "number" || !(amount > 0)) continue;
    const ended = [
      offer.sales_period?.end,
      offer.purchase_deadline?.deadline_date,
      offer.use_period?.end,
    ].some(d => d && d < today);
    if (ended) continue;
    const urls = [
      ...new Set(
        (offer.source_refs ?? [])
          .map(id => urlOf.get(id))
          .filter(u => u && watched(u)),
      ),
    ];
    if (!urls.length) continue;
    out.push({
      id: offer.id,
      name: offer.name_ja ?? offer.id,
      amount,
      urls,
      headline: isHeadlineDiscount(offer),
    });
  }
  return out;
}

/**
 * 券ごとの判定。
 * - found: 出典のどれかのページに金額が書かれている
 * - missing: 出典がすべてWebページで、どれも開けたのに、どこにも金額が無い
 * - unverifiable: 出典にPDF・画像がある、または開けなかったページがある（文字では確かめられない）
 * @param {ReturnType<typeof offersToVerify>} offers
 * @param {Map<string, Set<number> | null>} pages URL → 本文の金額（開けなかったページは null）
 * @returns {Array<ReturnType<typeof offersToVerify>[number] & { status: "found" | "missing" | "unverifiable" }>}
 */
export function judgeOffers(offers, pages) {
  return offers.map(offer => {
    const seen = offer.urls.map(url =>
      isFileUrl(url) ? null : (pages.get(url) ?? null),
    );
    if (seen.some(amounts => amounts?.has(offer.amount)))
      return { ...offer, status: "found" };
    if (seen.some(amounts => amounts === null))
      return { ...offer, status: "unverifiable" };
    return { ...offer, status: "missing" };
  });
}

/** 料金の出典でも見張らないサイト（天気は毎日変わり、雪マジは別の点検が見て、Webアーカイブは変わらない） */
const NOT_WATCHED_HOSTS =
  /(?:^|\.)(?:tenki\.jp|weathernews\.jp|snow-forecast\.com|jalan\.net|majibu\.jp|archive\.org)$/u;

/** 点検する出典URLか（http(s) で、見張らないサイトではない） */
export function isWatchedSourceUrl(url) {
  try {
    const u = new URL(url);
    return /^https?:$/u.test(u.protocol) && !NOT_WATCHED_HOSTS.test(u.hostname);
  } catch {
    return false;
  }
}
