import assert from "node:assert/strict";
import { test } from "node:test";
import {
  businessDay,
  businessDayStart,
  collectOpenedNames,
  hasScheduledRows,
  isAfterHoursWindow,
  projectAfterHoursStatus,
} from "./afterHours";

const jst = (text: string) => new Date(`${text}+09:00`);

test("the window runs from 15:00 to 9:00 the next morning in JST", () => {
  assert.equal(isAfterHoursWindow(jst("2026-12-10T14:59:00")), false);
  assert.equal(isAfterHoursWindow(jst("2026-12-10T15:00:00")), true);
  assert.equal(isAfterHoursWindow(jst("2026-12-10T23:30:00")), true);
  assert.equal(isAfterHoursWindow(jst("2026-12-11T06:14:00")), true);
  assert.equal(isAfterHoursWindow(jst("2026-12-11T08:59:00")), true);
  assert.equal(isAfterHoursWindow(jst("2026-12-11T09:00:00")), false);
  assert.equal(isAfterHoursWindow(jst("2026-12-11T12:34:00")), false);
});

test("a business day starts at 9:00 and lasts until the next 9:00", () => {
  assert.deepEqual(
    businessDayStart(jst("2026-12-10T18:34:00")),
    jst("2026-12-10T09:00:00"),
  );
  assert.deepEqual(
    businessDayStart(jst("2026-12-11T06:14:00")),
    jst("2026-12-10T09:00:00"),
  );
  assert.deepEqual(
    businessDayStart(jst("2026-12-11T09:13:00")),
    jst("2026-12-11T09:00:00"),
  );
  assert.equal(businessDay(jst("2026-12-10T18:34:00")), "2026-12-10");
  assert.equal(businessDay(jst("2026-12-11T00:35:00")), "2026-12-10");
  assert.equal(businessDay(jst("2026-12-11T09:13:00")), "2026-12-11");
});

test("names that were open in any crawl of the day are remembered", () => {
  const opened = collectOpenedNames(
    [
      [
        { name: "A", status: "○" },
        { name: "B", status: "×" },
        { name: "C", status: "△" },
      ],
      [
        { name: "A", status: "×" },
        { name: "B", status: "〇" },
      ],
      null,
      "broken",
    ],
    name => name.toLowerCase(),
  );
  assert.deepEqual([...opened].sort(), ["a", "b"]);
});

test("a scheduled open row is a plan, not something that ran", () => {
  // ルスツの朝: 運行待ち（○・scheduled）のまま、強風で1日動かなかったリフトは数えない。
  const opened = collectOpenedNames(
    [
      [
        { name: "A", status: "○", scheduled: true },
        { name: "B", status: "○" },
      ],
      [
        { name: "A", status: "△" },
        { name: "B", status: "○" },
      ],
    ],
    name => name.toLowerCase(),
  );
  assert.deepEqual([...opened], ["b"]);
});

test("a crawl that shows the next plan is recognized by its scheduled rows", () => {
  assert.equal(
    hasScheduledRows([
      { name: "A", status: "○", scheduled: true },
      { name: "B", status: "×" },
    ]),
    true,
  );
  // 運行中・待機・運休だけの取得は、予定が出ていない。
  assert.equal(
    hasScheduledRows([
      { name: "A", status: "○" },
      { name: "B", status: "△" },
      { name: "C", status: "×" },
    ]),
    false,
  );
  assert.equal(hasScheduledRows([]), false);
  assert.equal(hasScheduledRows(null), false);
  assert.equal(hasScheduledRows("broken"), false);
});

test("what ran that day stays open after hours", () => {
  const project = (
    kind: "course" | "lift",
    officialStatus: "○" | "△" | "×" | null,
    openedToday: boolean,
  ) => projectAfterHoursStatus({ kind, officialStatus, openedToday });
  // 運休・本日営業終了（×）、待機・準備中（△）、不明のどれでも、今日動いたリフトは ○。
  assert.deepEqual(project("lift", "×", true), { status: "○", basis: "day" });
  assert.deepEqual(project("lift", "△", true), { status: "○", basis: "day" });
  assert.deepEqual(project("lift", null, true), { status: "○", basis: "day" });
  // 今日動いていない行は公式のまま。
  assert.deepEqual(project("lift", "×", false), { status: "×", basis: null });
  assert.deepEqual(project("lift", "△", false), { status: "△", basis: null });
  assert.deepEqual(project("lift", null, false), {
    status: null,
    basis: null,
  });
  // いま動いている行は公式のまま。
  assert.deepEqual(project("lift", "○", true), { status: "○", basis: null });
});

test("a partly open course is left as it is", () => {
  const project = (officialStatus: "○" | "△" | "×" | null) =>
    projectAfterHoursStatus({
      kind: "course",
      officialStatus,
      openedToday: true,
    });
  assert.deepEqual(project("△"), { status: "△", basis: null });
  assert.deepEqual(project("×"), { status: "○", basis: "day" });
});
