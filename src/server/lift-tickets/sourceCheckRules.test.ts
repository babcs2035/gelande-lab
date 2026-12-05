import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyOfferExclusions,
  decideExclusions,
  type JudgedOffer,
  nextRecord,
  type OfferCheckRecord,
  type OfferCheckStatus,
} from "./sourceCheckRules";

const KEY = { skiResortId: "hunter", seasonId: "2026-2027" };
const day = (n: number) => new Date(Date.UTC(2026, 11, 1, 20) + n * 86_400_000);
const hours = (base: Date, h: number) =>
  new Date(base.getTime() + h * 3_600_000);

const judged = (
  id: string,
  status: OfferCheckStatus,
  headline = true,
  amount = 4200,
): JudgedOffer => ({
  id,
  name: id,
  amount,
  urls: ["https://example.com"],
  headline,
  status,
});

/** 同じ券を順に点検して、毎回の記録と外すかの判定を返す */
const run = (
  steps: Array<{ at: Date; status: OfferCheckStatus }>,
  options: { headline?: boolean } = {},
) => {
  let prev: OfferCheckRecord | null = null;
  const history: OfferCheckRecord[] = [];
  for (const step of steps) {
    const record = nextRecord(
      KEY,
      prev,
      judged("early", step.status, options.headline ?? true),
      step.at,
    );
    const previous = new Map<string, OfferCheckRecord>();
    if (prev)
      previous.set(`${KEY.skiResortId}\u0000${KEY.seasonId}\u0000early`, prev);
    // スキー場の他の券は今回も見えている（改装ではない）
    const others = ["a", "b", "c"].map(id =>
      nextRecord(KEY, null, judged(id, "found", false, 5000), step.at),
    );
    decideExclusions([record, ...others], previous, step.at);
    history.push(record);
    prev = record;
  }
  return history;
};

test("前は見えていた早割が、日を空けて2回続けて消えたら外す", () => {
  const h = run([
    { at: day(0), status: "found" },
    { at: day(1), status: "missing" },
    { at: day(2), status: "missing" },
  ]);
  assert.equal(h[1].excludedAt, null);
  assert.deepEqual(h[2].excludedAt, day(2));
});

test("開けなかった回は数えない。間に挟まっても記録は進まない", () => {
  const h = run([
    { at: day(0), status: "found" },
    { at: day(1), status: "missing" },
    { at: day(2), status: "unverifiable" },
    { at: day(3), status: "unverifiable" },
  ]);
  assert.equal(h[3].missingCount, 1);
  assert.equal(h[3].excludedAt, null);
});

test("同じ日に何度点検しても、続けて消えた回数は1回と数える", () => {
  const h = run([
    { at: day(0), status: "found" },
    { at: day(1), status: "missing" },
    { at: hours(day(1), 3), status: "missing" },
    { at: hours(day(1), 10), status: "missing" },
  ]);
  assert.equal(h[3].missingCount, 1);
  assert.equal(h[3].excludedAt, null);
});

test("一度も出典に見えなかった券は、消えたと分からないので外さない", () => {
  const h = run([
    { at: day(0), status: "missing" },
    { at: day(1), status: "missing" },
    { at: day(2), status: "missing" },
  ]);
  assert.equal(h[2].excludedAt, null);
});

test("窓口の通常料金は外さない（報告だけ）", () => {
  const h = run(
    [
      { at: day(0), status: "found" },
      { at: day(1), status: "missing" },
      { at: day(2), status: "missing" },
    ],
    { headline: false },
  );
  assert.equal(h[2].excludedAt, null);
});

test("外した券も、出典に再び見えたら戻す", () => {
  const h = run([
    { at: day(0), status: "found" },
    { at: day(1), status: "missing" },
    { at: day(2), status: "missing" },
    { at: day(3), status: "found" },
  ]);
  assert.deepEqual(h[2].excludedAt, day(2));
  assert.equal(h[3].excludedAt, null);
});

test("点検全体で前回見えていた券が一斉に消えた回は、何も外さない", () => {
  const now = day(2);
  const previous = new Map<string, OfferCheckRecord>();
  const records: OfferCheckRecord[] = [];
  for (let i = 0; i < 100; i++) {
    const key = { skiResortId: `r${i}`, seasonId: "2026-2027" };
    const before = {
      ...nextRecord(key, null, judged("o", "found"), day(0)),
      status: "missing" as const,
      missingCount: 1,
      lastMissingAt: day(1),
    };
    previous.set(`r${i}\u00002026-2027\u0000o`, {
      ...before,
      status: "found",
    });
    // 10件だけ今回消えた（10%）
    records.push(
      nextRecord(key, before, judged("o", i < 10 ? "missing" : "found"), now),
    );
    records.push(nextRecord(key, null, judged("x", "found", false, 1), now));
  }
  const decision = decideExclusions(records, previous, now);
  assert.equal(decision.runAborted, true);
  assert.equal(decision.excluded.length, 0);
});

test("1スキー場で前は見えていた券の半分以上が消えたら、改装とみなし外さない", () => {
  const prev = (id: string) => ({
    ...nextRecord(KEY, null, judged(id, "found"), day(0)),
    status: "missing" as const,
    missingCount: 1,
    lastMissingAt: day(1),
  });
  const records = ["a", "b", "c"].map(id =>
    nextRecord(KEY, prev(id), judged(id, "missing"), day(2)),
  );
  const decision = decideExclusions(records, new Map(), day(2));
  assert.deepEqual(decision.heldResorts, ["hunter"]);
  assert.equal(decision.excluded.length, 0);
});

test("外した券は、公開データで外した日の前日に販売終了として扱う", () => {
  const data = {
    offers: [
      { id: "early", sales_period: null, price: { amount: 4200 } },
      { id: "web", sales_period: null, price: { amount: 5800 } },
    ],
  };
  const result = applyOfferExclusions(
    data,
    new Map([["early", new Date("2026-12-05T20:00:00Z")]]),
  );
  // 2026-12-06 05:00 JST に外した → 12/5 で販売終了
  assert.deepEqual(result.offers[0].sales_period, { end: "2026-12-05" });
  assert.equal(result.offers[1].sales_period, null);
  assert.equal(data.offers[0].sales_period, null);
});
