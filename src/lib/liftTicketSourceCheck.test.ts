import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amountsInText,
  judgeOffers,
  offersToVerify,
} from "./liftTicketSourceCheck.mjs";

const SALES_PAGE = "https://example.com/ticket/1";
const PRICE_PAGE = "https://example.com/price";

/** ハンターマウンテン塩原で起きた形: Web料金と、販売を終えて公式から消えた早割 */
const data = {
  season: { end_date: "2027-05-05" },
  sources: [
    { id: "page-001", url: PRICE_PAGE },
    { id: "page-006", url: SALES_PAGE },
    { id: "pdf-001", url: "https://example.com/price.pdf" },
  ],
  offers: [
    {
      id: "web-holiday",
      name_ja: "1日券（WEB限定・大人）",
      discount_reasons: ["online_purchase"],
      price: { amount: 5800 },
      source_refs: ["page-006"],
    },
    {
      id: "early",
      name_ja: "1日券（早割・大人）",
      discount_reasons: ["online_purchase"],
      sales_period: null,
      price: { amount: 4200 },
      source_refs: ["page-006"],
    },
    {
      id: "window",
      name_ja: "1日券（大人）",
      discount_reasons: [],
      price: { amount: 6500 },
      source_refs: ["page-001", "pdf-001"],
    },
    {
      id: "ended",
      name_ja: "早割（販売終了）",
      discount_reasons: ["advance_purchase"],
      sales_period: { end: "2026-11-30" },
      price: { amount: 3000 },
      source_refs: ["page-006"],
    },
  ],
};

test("数字と円が別の要素に分かれた料金も拾う", () => {
  const amounts = amountsInText(
    "平日大人1日券\n税込\n5,000\n円\n大人 ４，２００円",
  );
  assert.ok(amounts.has(5000));
  assert.ok(amounts.has(4200));
});

test("販売を終えた券は確かめない。計算結果に使う割引の券を見分ける", () => {
  const offers = offersToVerify(data, "2026-12-05");
  assert.deepEqual(
    offers.map(o => [o.id, o.headline]),
    [
      ["web-holiday", true],
      ["early", true],
      ["window", false],
    ],
  );
});

test("出典から消えた早割は missing、載っている料金は found", () => {
  const pages = new Map([
    [
      SALES_PAGE,
      amountsInText("【休日利用】リフト1日券 大人\n税込\n5,800\n円"),
    ],
    [PRICE_PAGE, amountsInText("1日券 大人 7,500円 6,500円 6,000円")],
  ]);
  const result = judgeOffers(offersToVerify(data, "2026-12-05"), pages);
  assert.deepEqual(
    result.map(r => [r.id, r.status]),
    [
      ["web-holiday", "found"],
      ["early", "missing"],
      ["window", "found"],
    ],
  );
});

test("開けなかったページやPDFしか残らない券は、決めつけずに unverifiable", () => {
  const pages = new Map<string, Set<number> | null>([
    [SALES_PAGE, null],
    [PRICE_PAGE, amountsInText("料金は画像をご覧ください")],
  ]);
  const result = judgeOffers(offersToVerify(data, "2026-12-05"), pages);
  assert.deepEqual(
    result.map(r => [r.id, r.status]),
    [
      ["web-holiday", "unverifiable"],
      ["early", "unverifiable"],
      ["window", "unverifiable"],
    ],
  );
});

test("シーズンが終わったデータは確かめない", () => {
  assert.equal(offersToVerify(data, "2027-05-06").length, 0);
});

test("表示額に返金される保証金が含まれていれば、差し引いた実質の額も載っているとみなす", () => {
  const amounts = amountsInText(
    "リフト1日券 早割 大人 6,100円\n※ICカード保証金1,000円を含みます",
  );
  assert.ok(amounts.has(5100));
  assert.ok(amounts.has(5600));
  assert.ok(!amountsInText("大人 6,100円").has(5600));
});
