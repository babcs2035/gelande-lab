import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { toClientLiftTicketData } from "@/lib/publicLiftTicketData";
import type {
  LiftTicketData,
  TicketDayDuration,
  TicketPartyGroup,
} from "../types";
import { calculateLiftTicketPlan, nextDateOf } from "./calculateLiftTicket";

/** 1日券・ナイター付き1日券・連続2日券が揃った検証データ */
const MULTI = path.join(
  process.cwd(),
  ".shared/skills/collect-ski-lift-ticket-pricing/tests/fixtures/valid/daypass-test-2025-2026.json",
);
/** 1日券もナイター券も無いスキー場（最長9時間券） */
const NO_DAY_PASS = path.join(
  process.cwd(),
  "src/private/data/lift-ticket-test-fixtures/ui/megahira-onsen-megahira/2025-2026.json",
);

/** 恐羅漢。「2日券(9時間券)」は時間で数えない連続2日券 */
const OSORAKAN = path.join(
  process.cwd(),
  "src/private/data/lift-ticket-test-fixtures/ui/osorakan-snow-park/2026-2027.json",
);

/** 青森スプリング。「1日券5枚セット」（selectable_days）が全日券と平日券の2種類ある */
const AOMORI = path.join(
  process.cwd(),
  "src/private/data/lift-ticket-test-fixtures/ui/aomori-spring-ski-resort/2026-2027.json",
);

const load = (file: string) =>
  JSON.parse(fs.readFileSync(file, "utf8")) as LiftTicketData;

const PARTY: TicketPartyGroup[] = [
  { id: "a", category: "adult", age: 30, count: 1 },
];

/** 25時間券（日をまたいで使う時間券）を外す。連続N日券の比較だけを見たいとき用 */
const withoutHoursPool = (data: LiftTicketData): LiftTicketData => ({
  ...data,
  products: data.products.filter(
    product => product.validity?.mode !== "hours_pool",
  ),
});

const PLAN_TODAY = "2026-11-01";

const plan = (
  file: string,
  days: Array<[string, TicketDayDuration]>,
  transform: (data: LiftTicketData) => LiftTicketData = data => data,
) =>
  calculateLiftTicketPlan(transform(load(file)), {
    // 販売期間のある券（早割など）が実行日で外れないよう、照会日を固定する
    today: PLAN_TODAY,
    visitDate: days[0][0],
    usePreference: "full_day",
    party: PARTY,
    days: days.map(([date, duration], index) => ({
      id: `day-${index + 1}`,
      date,
      duration,
    })),
  });

const DAY: TicketDayDuration = { kind: "day", withNight: false };
const DAY_NIGHT: TicketDayDuration = { kind: "day", withNight: true };

test("日を追加すると既定は翌日", () => {
  assert.equal(nextDateOf("2026-01-31"), "2026-02-01");
  assert.equal(nextDateOf("2026-02-28"), "2026-03-01");
  assert.equal(nextDateOf(""), "");
});

test("連続した2日なら連続2日券と1日券×2を比べて安いほうを採用する", () => {
  const result = plan(
    MULTI,
    [
      ["2026-01-14", DAY],
      ["2026-01-15", DAY],
    ],
    withoutHoursPool,
  );
  assert.equal(result.perDayTotal, 12000, "1日券×2の合計");
  assert.equal(result.multiDay?.days, 2);
  assert.equal(result.multiDay?.total, 11000);
  assert.equal(result.total, 11000, "安い連続2日券が採用されていない");
});

test("日付が飛んでいると連続2日券は使えない", () => {
  // 連続2日券は連続した日にしか使えない。1日券×2にする
  const result = plan(
    MULTI,
    [
      ["2026-01-14", DAY],
      ["2026-01-17", DAY],
    ],
    withoutHoursPool,
  );
  assert.equal(result.multiDay, null);
  assert.equal(result.total, 12000);
});

test("1日（ナイター無）×2日は、営業時間の合計が25時間以内なら25時間券でまかなう", () => {
  // 営業 8:30〜16:30（8時間）×2日 = 16時間。25時間券（5,000円）1枚で足りる
  const result = plan(MULTI, [
    ["2026-01-14", DAY],
    ["2026-01-17", DAY],
  ]);
  assert.equal(result.multiDay?.kind, "hours_pool");
  assert.equal(result.multiDay?.requiredHours, 16);
  assert.equal(result.total, 5000);
});

test("複数日券が無いスキー場では1日券×日数になる", () => {
  const result = plan(NO_DAY_PASS, [
    ["2026-02-25", DAY],
    ["2026-02-28", DAY],
  ]);
  assert.equal(result.multiDay, null);
  assert.equal(result.total, 6300 + 6800);
});

test("日ごとに滑る長さを変えられる", () => {
  const result = plan(NO_DAY_PASS, [
    ["2026-02-25", DAY],
    ["2026-02-27", { kind: "hours", hours: 3 }],
  ]);
  assert.equal(result.days[0].result.productName, "リフト9時間券");
  assert.equal(result.days[1].result.productName, "リフト3時間券");
  assert.equal(result.total, 6300 + 4900);
});

test("ナイター込みは営業日ならナイター付き1日券を出す", () => {
  const onNight = plan(MULTI, [["2026-01-31", DAY_NIGHT]]);
  assert.equal(onNight.days[0].result.productName, "1日券（ナイター付）");
  assert.equal(onNight.total, 7000);
});

test("ナイター込みでもナイター営業が無い日は1日（ナイター無）と同じ結果を出し、その旨を明示する", () => {
  // ★1/14はナイター営業日ではない。黙って1日券の料金だけ出すと
  // 「営業していないのか単に安いのか」利用者が区別できないので、理由を明示する
  const offNight = plan(MULTI, [["2026-01-14", DAY_NIGHT]]);
  assert.equal(offNight.days[0].result.productName, "1日券");
  assert.equal(offNight.total, 6000);
  assert.match(
    offNight.days[0].result.notes[0] ?? "",
    /ナイター営業がありません/,
  );
});

test("定休日を含む日程は、定休日を料金なしにして営業日だけで合計する", () => {
  // 営業していない日に料金を出すと誤案内になる。合計は営業日の分（仕様 PB27・M04）
  const result = plan(NO_DAY_PASS, [
    ["2026-01-27", DAY], // 火曜（定休日）
    ["2026-01-28", DAY],
  ]);
  assert.equal(result.days[0].result.status, "closed");
  assert.equal(result.days[0].result.payableTotal, null);
  assert.equal(result.total, result.days[1].result.payableTotal);
});

test("出典は日をまたいで重複を除いて番号順に並べる", () => {
  const result = plan(NO_DAY_PASS, [
    ["2026-02-25", DAY],
    ["2026-02-27", DAY],
  ]);
  const numbers = result.references.map(reference => reference.number);
  assert.deepEqual(
    numbers,
    [...new Set(numbers)].sort((a, b) => a - b),
  );
  assert.ok(numbers.length > 0);
});

/** 25時間券（日をまたいで1時間単位で使う）とWeb料金（12/19販売開始）があるスキー場 */
const RUSUTSU = path.join(
  process.cwd(),
  "src/private/data/lift-ticket-test-fixtures/ui/rusutsu-resort/2026-2027.json",
);

const rusutsuPlan = (dates: string[], hours: number, today: string) =>
  calculateLiftTicketPlan(load(RUSUTSU), {
    visitDate: dates[0],
    usePreference: "full_day",
    party: PARTY,
    today,
    days: dates.map((date, index) => ({
      id: `day-${index + 1}`,
      date,
      duration: { kind: "hours", hours },
    })),
  });

test("販売開始前のWeb券を使わず、窓口料金を出す", () => {
  // Web販売は12/19開始。販売開始前は窓口の5時間券を使う。
  const result = rusutsuPlan(["2026-12-24"], 5, "2026-09-25");
  assert.equal(result.total, 14500);
});

test("利用日より後に販売が始まるWeb券は使わない", () => {
  // 初滑りシーズン（12/5）はWeb販売開始（12/19）より前。5時間券も無いので
  // 窓口の1日券（初滑りシーズン①）になる
  const result = rusutsuPlan(["2026-12-05"], 5, "2026-12-19");
  assert.equal(result.multiDay, null);
  assert.equal(result.total, 7900);
  assert.ok(
    !result.days[0].result.lines.some(line =>
      line.offerName?.includes("オンライン"),
    ),
    "販売開始前のWeb料金を使っている",
  );
});

test("ルスツの連続2日券は、連続した2日なら1日券×2より安いので採用する", () => {
  const result = calculateLiftTicketPlan(load(RUSUTSU), {
    visitDate: "2027-01-14",
    usePreference: "full_day",
    party: PARTY,
    today: "2026-12-19",
    days: ["2027-01-14", "2027-01-15"].map((date, index) => ({
      id: `day-${index + 1}`,
      date,
      duration: DAY,
    })),
  });
  assert.equal(result.perDayTotal, 26400, "1日券×2の合計");
  assert.equal(result.multiDay?.productId, "prod-2day");
  assert.equal(result.total, 26000, "安い2日券が採用されていない");
});

test("5時間×4日なら25時間券1枚で全日をまかなう", () => {
  const result = rusutsuPlan(
    ["2026-12-24", "2027-01-10", "2027-01-11", "2027-01-12"],
    5,
    "2026-12-19",
  );
  assert.equal(result.perDayTotal, 11600 * 4, "1日ずつ買うとWeb5時間券×4");
  assert.equal(result.multiDay?.kind, "hours_pool");
  assert.equal(result.multiDay?.ticketCount, 1);
  assert.equal(result.multiDay?.requiredHours, 20);
  assert.equal(result.total, 36000, "Web25時間券1枚が採用されていない");
});

test("時間の合計が25時間を超えるなら、足りない時間はトップアップ5時間で足す", () => {
  // 7時間×5日 = 35時間 → Web25時間券2枚 72,000円 や Web1日券×5 66,000円より、
  // Web25時間券1枚 36,000円 ＋ トップアップ5時間×2（レギュラー 7,300円）のほうが安い
  const result = rusutsuPlan(
    ["2027-01-10", "2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"],
    7,
    "2026-12-19",
  );
  assert.equal(result.perDayTotal, 13200 * 5);
  assert.equal(result.multiDay?.kind, "hours_pool");
  assert.equal(result.multiDay?.ticketCount, 1);
  assert.deepEqual(
    result.multiDay?.addOns.map(addOn => [addOn.date, addOn.ticketCount]),
    [["2027-01-10", 2]],
    "同じ料金ならトップアップは初日にまとめて買う",
  );
  assert.equal(result.total, 36000 + 7300 * 2);
});

test("トップアップ5時間は、それが要る日までの利用日のうち安い日の料金で買う", () => {
  // 8+8+8+6 = 30時間。25時間は3/17の1時間目で尽きるので、トップアップは
  // 3/17（春スキー 5,800円）に買える。1日券ずつ（50,100円）より安い
  const result = calculateLiftTicketPlan(load(RUSUTSU), {
    visitDate: "2027-03-08",
    usePreference: "full_day",
    party: PARTY,
    today: "2026-12-19",
    days: [
      ["2027-03-08", 8],
      ["2027-03-09", 8],
      ["2027-03-10", 8],
      ["2027-03-17", 6],
    ].map(([date, hours], index) => ({
      id: `day-${index + 1}`,
      date: String(date),
      duration: { kind: "hours", hours: Number(hours) },
    })),
  });
  assert.equal(result.perDayTotal, 13200 * 3 + 10500);
  assert.equal(result.multiDay?.productId, "prod-25hour");
  assert.equal(result.multiDay?.ticketCount, 1);
  assert.equal(result.multiDay?.requiredHours, 30);
  assert.deepEqual(
    result.multiDay?.addOns.map(addOn => [
      addOn.productId,
      addOn.date,
      addOn.ticketCount,
      addOn.total,
    ]),
    [["prod-topup5", "2027-03-17", 1, 5800]],
  );
  assert.equal(result.total, 36000 + 5800);
});

test("トップアップ5時間は単独では選ばない（25時間券を買った人だけの券）", () => {
  const result = rusutsuPlan(["2027-01-10"], 5, "2026-12-19");
  assert.ok(
    !result.days[0].result.lines.some(line =>
      line.offerName?.includes("トップアップ"),
    ),
  );
});

test("時間の合計が25時間を超え、25時間券のほうが安ければ枚数分買う", () => {
  // 6時間×9日 = 54時間 → Web25時間券2枚＋トップアップ5時間1枚 79,300円。
  // 5時間券では足りないので1日ずつならWeb1日券×9 = 118,800円
  const result = rusutsuPlan(
    [
      "2027-01-10",
      "2027-01-11",
      "2027-01-12",
      "2027-01-13",
      "2027-01-14",
      "2027-01-15",
      "2027-01-16",
      "2027-01-17",
      "2027-01-18",
    ],
    6,
    "2026-12-19",
  );
  assert.equal(result.multiDay?.kind, "hours_pool");
  assert.equal(result.multiDay?.ticketCount, 2);
  assert.equal(result.multiDay?.addOns[0]?.ticketCount, 1);
  assert.equal(result.total, 36000 * 2 + 7300);
});

test("営業時間が未掲載でも、時間指定なら1日券を選び、営業時間の注意は出さない", () => {
  // 初滑りシーズン②（12/16）は5時間券が無く、1日券10,500円と25時間券だけ。
  // 照会日は利用日前の12/1。25時間WEB券（12/19販売開始）はまだ買えない。
  // 窓口25時間券は39,000円。
  // 営業時間が未掲載でも4時間なら1日券で足りる（25時間券39,000円にしない）。
  // 営業時間の話は料金の内訳に要らない（公式ページで見てもらう）
  const result = rusutsuPlan(["2026-12-16"], 4, "2026-12-01");
  assert.equal(result.multiDay, null);
  assert.equal(result.total, 10500);
  assert.ok(
    !result.days[0].result.lines[0].warnings?.some(warning =>
      warning.includes("営業時間"),
    ),
  );
});

/** 基準区分の名前が「大人」ではなく「一般」のスキー場 */
const SAPPORO = path.join(
  process.cwd(),
  "src/private/data/lift-ticket-test-fixtures/ui/sapporo-kokusai/2026-2027.json",
);

const sapporoDay = (group: Omit<TicketPartyGroup, "id" | "count">) =>
  calculateLiftTicketPlan(load(SAPPORO), {
    visitDate: "2027-01-15",
    usePreference: "full_day",
    party: [{ id: "a", count: 1, ...group }],
    today: "2026-12-19",
    days: [{ id: "day-1", date: "2027-01-15", duration: DAY }],
  });

test("どの区分にも当てはまらない人は、名前が「一般」の基準区分の料金になる", () => {
  // 一般1日券 7,000円 / WEB 6,700円
  for (const group of [
    { category: "adult", age: null },
    { category: "adult", age: 30 },
    { category: "university", age: 20 },
    { category: "other", age: 30 },
  ] as const) {
    assert.equal(
      sapporoDay(group).total,
      6700,
      `${group.category} ${group.age} に一般料金が出ていない`,
    );
  }
});

test("年齢で当てはまる区分があれば、基準区分には回さない", () => {
  // 62歳はシニア（60歳以上）、中高生は中高生の料金
  assert.equal(sapporoDay({ category: "adult", age: 62 }).total, 5700);
  assert.equal(sapporoDay({ category: "high_school", age: null }).total, 3700);
});

test("基準区分の年齢範囲外の人には基準区分の料金を当てはめない", () => {
  // ルスツの大人は19〜64歳。70歳はシニア料金（窓口12,500円 / Web 9,800円）
  const data = load(RUSUTSU);
  const result = calculateLiftTicketPlan(data, {
    visitDate: "2027-01-15",
    usePreference: "full_day",
    party: [{ id: "a", category: "other", age: 70, count: 1 }],
    today: "2026-12-19",
    days: [{ id: "day-1", date: "2027-01-15", duration: DAY }],
  });
  assert.equal(result.total, 9800);
});

test("ルスツの1日券はナイターも滑れるので、ナイター込みでもナイター券を足さない", () => {
  const result = calculateLiftTicketPlan(load(RUSUTSU), {
    visitDate: "2027-03-08",
    usePreference: "full_day",
    party: PARTY,
    today: "2026-12-19",
    days: [
      {
        id: "day-1",
        date: "2027-03-08",
        duration: { kind: "day", withNight: true },
      },
    ],
  });
  assert.equal(result.total, 13200, "Web1日券だけで足りる");
  assert.ok(
    !result.days[0].result.lines.some(line =>
      line.offerName?.includes("ナイター券"),
    ),
    "ナイター券を足している",
  );
});

test("年齢制の料金は小学生でも入力した年齢で判定する", () => {
  // ルスツの小人は「4〜12歳」。学校区分から年齢を推測しない。
  // 5時間WEB券は12/19販売開始のため、同日を照会日にして原典の4,700円を検証する。
  const result = calculateLiftTicketPlan(load(RUSUTSU), {
    visitDate: "2027-01-27",
    usePreference: "full_day",
    party: [{ id: "c", category: "elementary", age: 10, count: 1 }],
    today: "2026-12-19",
    days: [
      {
        id: "day-1",
        date: "2027-01-27",
        duration: { kind: "hours", hours: 5 },
      },
    ],
  });
  assert.equal(result.total, 4700);
});

test("営業時間が不明な「1日」の日は1日券にし、残りの日を25時間券でまかなう", () => {
  // 1日＋ナイター（時間不明）→1日券13,200円、5+10+6=21時間→25時間券36,000円。
  // 25時間WEB券は12/19販売開始。1月利用分を販売開始日に照会する。
  // 全日を1日ずつ買うより安い
  const result = calculateLiftTicketPlan(load(RUSUTSU), {
    visitDate: "2027-01-26",
    usePreference: "full_day",
    party: PARTY,
    today: "2026-12-19",
    days: [
      {
        id: "1",
        date: "2027-01-26",
        duration: { kind: "day", withNight: true },
      },
      { id: "2", date: "2027-01-27", duration: { kind: "hours", hours: 5 } },
      { id: "3", date: "2027-01-28", duration: { kind: "hours", hours: 10 } },
      { id: "4", date: "2027-01-29", duration: { kind: "hours", hours: 6 } },
    ],
  });
  assert.equal(result.multiDay?.productName, "25時間券");
  assert.deepEqual(result.multiDay?.dates, [
    "2027-01-27",
    "2027-01-28",
    "2027-01-29",
  ]);
  assert.equal(result.multiDay?.ticketTotal, 36000);
  assert.equal(result.total, 13200 + 36000);
});

test("営業時間を超える時間指定は、1日と同じ料金（25時間券との比較も同じ）と営業時間の注記を出す", () => {
  // 仕様S7: 以前は料金なしにしていた。この日はナイター営業が無く、通常営業は8時間
  const result = plan(MULTI, [["2026-01-14", { kind: "hours", hours: 9 }]]);
  const day = plan(MULTI, [["2026-01-14", DAY]]);
  assert.equal(result.total, day.total);
  assert.ok(
    result.days[0].options?.notes.includes(
      "この日の営業は8時間（8:30〜16:30）です",
    ),
  );
});

const twoDayPool = (data: LiftTicketData): LiftTicketData => ({
  ...data,
  products: data.products
    .filter(
      product =>
        product.validity?.mode !== "consecutive_days" &&
        (product.add_on_to_product_ids?.length ?? 0) === 0,
    )
    .map(product =>
      product.validity?.mode === "hours_pool"
        ? { ...product, validity: { ...product.validity, hours: 9, days: 2 } }
        : product,
    ),
});

test("合計9時間を2日まで分けて使う券を連続2日の日券として選ばない", () => {
  const result = plan(
    MULTI,
    [
      ["2026-01-14", DAY],
      ["2026-01-15", DAY],
    ],
    twoDayPool,
  );
  assert.equal(result.perDayTotal, 12000);
  assert.equal(result.total, 10000, "16時間には9時間券を2枚購入する");
  assert.equal(result.multiDay?.kind, "hours_pool");
  assert.equal(result.multiDay?.ticketCount, 2);
});

test("2日限定の時間券1枚で3日をまかなわず、2日分の券と残り1日を比べる", () => {
  const result = plan(
    MULTI,
    [
      ["2026-01-14", { kind: "hours", hours: 3 }],
      ["2026-01-17", { kind: "hours", hours: 3 }],
      ["2026-01-20", { kind: "hours", hours: 3 }],
    ],
    twoDayPool,
  );
  assert.equal(result.perDayTotal, 18000);
  assert.equal(result.total, 11000, "2日時間券5000円＋残り1日の6000円");
  assert.equal(result.multiDay?.kind, "hours_pool");
  assert.equal(result.multiDay?.ticketCount, 1);
  assert.equal(result.multiDay?.dates.length, 2);
  assert.equal(result.multiDay?.requiredHours, 6);
});

test("恐羅漢の「2日券(9時間券)」は時間で数えず、1日×連続2日に使う", () => {
  // 営業時間が未掲載でも、連続2日券として1日券×2と比べる
  const result = plan(OSORAKAN, [
    ["2027-01-16", DAY],
    ["2027-01-17", DAY],
  ]);
  assert.equal(result.perDayTotal, 12400, "土日の1日券×2");
  assert.equal(result.multiDay?.kind, "consecutive_days");
  assert.equal(result.multiDay?.productId, "two-day");
  assert.equal(result.total, 10500);
});

test("2日券の枠にも、会員の2日券と木曜レディースDAYを使って1日ずつ買う案を出す", () => {
  const result = plan(OSORAKAN, [
    ["2026-12-24", DAY],
    ["2026-12-25", DAY],
  ]);
  assert.equal(result.total, 10500, "平日の2日券");
  const offers = result.multiDay?.conditionalOffers ?? [];
  const member = offers.find(
    offer => offer.offerName === "メンバーズカード会員" && offer.days == null,
  );
  assert.equal(member?.subtotal, 10000, "会員は2日券から500円引き");
  const ladies = offers.find(offer => offer.offerName === "レディースDAY");
  assert.equal(ladies?.subtotal, 7500, "木曜2,000円＋金曜1日券5,500円");
  assert.deepEqual(
    ladies?.days?.map(day => [day.date, day.subtotal]),
    [
      ["2026-12-24", 2000],
      ["2026-12-25", 5500],
    ],
  );
});

const aomoriPlan = (
  dates: string[],
  party: Array<[TicketPartyGroup["category"], number]>,
) =>
  calculateLiftTicketPlan(load(AOMORI), {
    visitDate: dates[0],
    usePreference: "full_day",
    today: "2026-10-15",
    party: party.map(([category, count], index) => ({
      id: `g${index}`,
      category,
      age: null,
      count,
    })),
    days: dates.map((date, index) => ({
      id: `day-${index + 1}`,
      date,
      duration: DAY,
    })),
  });

test("選べる5枚セットは、5日間でも1日5名でもまかなえる（のべ5人日）", () => {
  const fiveDays = aomoriPlan(
    ["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"],
    [["adult", 1]],
  );
  assert.equal(fiveDays.perDayTotal, 47000, "週末を含む5日は1日券×5");
  assert.equal(fiveDays.multiDay?.kind, "ticket_set");
  assert.equal(fiveDays.multiDay?.productId, "prod-5set-all");
  assert.equal(fiveDays.total, 30000);

  const weekdays = aomoriPlan(
    ["2027-01-18", "2027-01-19", "2027-01-20", "2027-01-21", "2027-01-22"],
    [["adult", 1]],
  );
  assert.equal(weekdays.multiDay?.productId, "prod-5set-weekday", "平日だけ");
  assert.equal(weekdays.total, 25000);

  const fiveAdults = aomoriPlan(["2026-12-19"], [["adult", 5]]);
  assert.equal(fiveAdults.multiDay?.productId, "prod-5set-all", "土曜は全日券");
  assert.equal(fiveAdults.total, 30000);
});

test("セットが得にならない・買えない場合は1日券のまま", () => {
  const twoAdults = aomoriPlan(["2026-12-17"], [["adult", 2]]);
  assert.equal(twoAdults.multiDay, null, "2人日ならセットは高い");
  assert.equal(twoAdults.total, 18800);

  const family = aomoriPlan(
    ["2026-12-17", "2026-12-18"],
    [
      ["adult", 2],
      ["elementary", 1],
    ],
  );
  assert.equal(family.multiDay, null, "子供が混ざる日はセット券で買えない");
});

/** 夏油高原。早割WEB券はレターパックの送料600円（1決済ごと）がかかる */
const GETO = path.join(
  process.cwd(),
  "src/private/data/lift-ticket-test-fixtures/ui/geto-kogen/2026-2027.json",
);

/** りんご今日話国。リフト券とは別に入園料500円/人がかかる */
const RINGO = path.join(
  process.cwd(),
  "src/private/data/lift-ticket-test-fixtures/ui/ringo-kyowakoku/2026-2027.json",
);

test("送料は券と別の行で出し、出典と窓口では不要なことが分かる", () => {
  const result = plan(GETO, [["2027-01-12", DAY]], toClientLiftTicketData);
  const day = result.days[0].result;
  assert.equal(result.total, 6400);
  assert.equal(day.lines[0].subtotal, 5800);
  assert.equal(day.fees.length, 1);
  assert.equal(day.fees[0].total, 600);
  assert.equal(day.fees[0].purchaseMethodOnly, true);
  assert.ok(day.fees[0].sourceNumbers.length > 0);
  // 金額の場所（source_quotes）は付けられない資料もある。付いていれば出典ページを指す
  for (const quote of Object.values(day.fees[0].sourceQuotes ?? {}))
    assert.ok(quote.source_id);
  assert.ok(
    day.fees[0].sourceNumbers.every(number =>
      result.references.some(reference => reference.number === number),
    ),
  );
});

test("1決済ごとの送料は、複数日をまとめて買えば1回だけ足す", () => {
  const result = plan(
    GETO,
    [
      ["2027-01-12", DAY],
      ["2027-01-13", DAY],
    ],
    toClientLiftTicketData,
  );
  assert.equal(result.total, 5800 * 2 + 600);
  assert.equal(
    result.days.flatMap(day => day.result.fees).length,
    1,
    "送料は最初の日だけに付く",
  );
});

test("入園料は1人ごとに券と別の行で足し、窓口の料金からも引かない", () => {
  const result = plan(RINGO, [["2027-01-16", DAY]], toClientLiftTicketData);
  const day = result.days[0].result;
  assert.equal(day.lines[0].subtotal, 3000);
  assert.equal(day.fees[0].name, "入園料");
  assert.equal(day.fees[0].total, 500);
  assert.equal(day.fees[0].purchaseMethodOnly, undefined);
  assert.equal(result.total, 3500);
});
