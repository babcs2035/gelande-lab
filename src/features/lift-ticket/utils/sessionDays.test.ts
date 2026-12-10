import assert from "node:assert/strict";
import test from "node:test";
import {
  computeSessionDays,
  isSessionDay,
  sessionDaysEnd,
} from "./sessionDays";

const SEASON = { start_date: "2026-12-19", end_date: "2027-03-22" };

test("曜日だけの決まりは、シーズンの中の日だけ実施日にする", () => {
  const days = computeSessionDays(
    {
      season: SEASON,
      operating_hours: [
        { id: "night", hours_type: "night", calendar_ids: ["sat"] },
      ],
      calendars: [
        { id: "sat", name_ja: "土曜", included_day_types: ["saturday"] },
      ],
    },
    "2026-2027",
  );
  const night = days.night;
  assert.ok(night);
  // 12/19（土）が最初、3/20（土）が最後
  assert.equal(night.from, "2026-12-19");
  assert.equal(isSessionDay(night, "2026-12-19"), true);
  assert.equal(isSessionDay(night, "2026-12-20"), false);
  assert.equal(isSessionDay(night, "2026-12-26"), true);
  assert.equal(isSessionDay(night, "2027-03-20"), true);
  // シーズンの前後の土曜は数えない
  assert.equal(isSessionDay(night, "2026-12-12"), false);
  assert.equal(isSessionDay(night, "2027-03-27"), false);
  assert.ok((sessionDaysEnd(night) ?? "") >= "2027-03-20");
  assert.equal(days.earlyMorning, undefined);
});

test("日付で書かれた日・範囲を数え、除外日と定休日を外す", () => {
  const days = computeSessionDays(
    {
      season: SEASON,
      operating_hours: [
        { id: "night", hours_type: "night", calendar_ids: ["night"] },
        { id: "closed", hours_type: "closed", calendar_ids: ["closed"] },
        {
          id: "early",
          hours_type: "early_morning",
          calendar_ids: ["early"],
        },
      ],
      calendars: [
        {
          id: "night",
          name_ja: "ナイター",
          included_date_ranges: [{ start: "2026-12-26", end: "2027-01-03" }],
          excluded_dates: ["2026-12-31"],
        },
        { id: "closed", name_ja: "休業日", included_dates: ["2027-01-01"] },
        {
          id: "early",
          name_ja: "早朝営業",
          included_dates: ["2027-01-10", "2027-02-11"],
        },
      ],
    },
    "2026-2027",
  );
  const night = days.night;
  const early = days.earlyMorning;
  assert.ok(night && early);
  assert.equal(isSessionDay(night, "2026-12-26"), true);
  assert.equal(isSessionDay(night, "2026-12-31"), false);
  assert.equal(isSessionDay(night, "2027-01-01"), false);
  assert.equal(isSessionDay(night, "2027-01-03"), true);
  assert.equal(isSessionDay(night, "2027-01-04"), false);
  assert.equal(sessionDaysEnd(night) !== null, true);
  assert.equal(isSessionDay(early, "2027-01-10"), true);
  assert.equal(isSessionDay(early, "2027-01-11"), false);
  assert.equal(isSessionDay(early, "2027-02-11"), true);
});

test("シーズンの日付が無いデータは、12/1〜3/31 で曜日を数える", () => {
  const days = computeSessionDays(
    {
      season: null,
      operating_hours: [
        { id: "night", hours_type: "night", calendar_ids: ["all"] },
      ],
      calendars: [{ id: "all", name_ja: "毎日", included_day_types: ["all"] }],
    },
    "2026-2027",
  );
  const night = days.night;
  assert.ok(night);
  assert.equal(night.from, "2026-12-01");
  assert.equal(isSessionDay(night, "2026-11-30"), false);
  assert.equal(isSessionDay(night, "2027-03-31"), true);
  assert.equal(isSessionDay(night, "2027-04-01"), false);
});

test("日が読めていないナイターは、あることだけを持つ", () => {
  const days = computeSessionDays(
    {
      season: SEASON,
      operating_hours: [
        { id: "night", hours_type: "night", calendar_ids: ["night"] },
      ],
      calendars: [{ id: "night", name_ja: "ナイター" }],
    },
    "2026-2027",
  );
  assert.deepEqual(days.night, { from: null, bits: "" });
  assert.equal(isSessionDay({ from: null, bits: "" }, "2026-12-26"), false);
  assert.equal(sessionDaysEnd({ from: null, bits: "" }), null);
});

test("ナイターも早朝営業も無ければ空で返す", () => {
  assert.deepEqual(
    computeSessionDays(
      {
        season: SEASON,
        operating_hours: [
          { id: "regular", hours_type: "regular", calendar_ids: ["all"] },
        ],
        calendars: [
          { id: "all", name_ja: "毎日", included_day_types: ["all"] },
        ],
      },
      "2026-2027",
    ),
    {},
  );
});
