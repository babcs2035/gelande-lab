import assert from "node:assert/strict";
import { test } from "node:test";
import { getDisplayFormerNames } from "./displayFormerNames";

const shown = (
  nameJa: string,
  former: { name: string; reading?: string },
  nameRuby?: { text: string; ruby?: string }[],
) => getDisplayFormerNames({ nameJa, nameRuby }, [former]).length > 0;

test("former names that the current name already shows are hidden", () => {
  const cases: [string, string, string][] = [
    ["White Resort 白馬さのさかスキー場", "白馬さのさかスキー場", ""],
    ["グランデコ・スノーリゾート", "グランデコスキーリゾート", ""],
    ["菅平高原スノーリゾート", "菅平高原スキー場", ""],
    ["白馬コルチナスキー場", "白馬コルチナ国際スキー場", ""],
    ["オニコウベスキー場", "鬼首スキー場", "おにこうべすきーじょう"],
    ["アライスノーリゾート", "ロッテアライリゾート", ""],
  ];
  for (const [current, former, reading] of cases) {
    assert.equal(
      shown(current, { name: former, reading: reading || undefined }),
      false,
      `${current} / ${former}`,
    );
  }
});

test("readings are compared too", () => {
  assert.equal(
    shown(
      "たざわ湖スキー場",
      { name: "田沢湖スキー場", reading: "たざわこすきーじょう" },
      [
        { text: "たざわ" },
        { text: "湖", ruby: "こ" },
        { text: "スキー" },
        { text: "場", ruby: "じょう" },
      ],
    ),
    false,
  );
});

test("former names of renamed resorts are still shown", () => {
  const cases: [string, string][] = [
    ["びわ湖バレイスキー場", "サンケイバレイ"],
    ["スノーリゾート ロマンスの神様", "木島平スキー場"],
    ["リンクステーションヒルズ雲谷", "モヤヒルズ"],
    ["星野リゾート トマムスキー場", "アルファリゾート・トマム"],
    ["鹿島槍スキー場 ファミリーパーク", "サンアルピナ鹿島槍スキー場"],
  ];
  for (const [current, former] of cases) {
    assert.equal(shown(current, { name: former }), true, `${current}`);
  }
});
