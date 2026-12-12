import assert from "node:assert/strict";
import { test } from "node:test";
import { resortNewsHeadline } from "./model";

test("題名の先頭の呼び名は、そのスキー場の名前の一部なら外す", () => {
  const names = ["八方", "白馬八方尾根スキー場"];
  assert.equal(
    resortNewsHeadline("八方 19日から営業再開", names),
    "19日から営業再開",
  );
  assert.equal(
    resortNewsHeadline("白馬八方尾根 19日から営業再開", [null, names[1]]),
    "19日から営業再開",
  );
  assert.equal(
    resortNewsHeadline("Mt.乗鞍　19日オープン", ["Mt.乗鞍スノーリゾート"]),
    "19日オープン",
  );
});

test("先頭の語が名前でなければ、題名をそのまま出す", () => {
  const names = ["八方", "白馬八方尾根スキー場"];
  assert.equal(
    resortNewsHeadline("19日から 営業再開", names),
    "19日から 営業再開",
  );
  assert.equal(resortNewsHeadline("営業再開", names), "営業再開");
  assert.equal(
    resortNewsHeadline("八方 19日から営業再開", []),
    "八方 19日から営業再開",
  );
});
