import assert from "node:assert/strict";
import { test } from "node:test";
import {
  composerDraftSchema,
  currentTokyoDateTime,
  geolocationMessage,
} from "./composerDraft";

const validIncompleteDraft = {
  report: {
    observedOn: "",
    observedTime: null,
    // Draft validation permits an unfinished course selection.
    entries: [
      {
        clientKey: "a6f51d0b-2c57-4e28-8e3d-e2c30e74dd65",
        kind: "COURSE",
        size: null,
      },
    ],
  },
  version: null,
  removedPhotoIds: [],
  idempotencyKey: "2f65a67e-28a0-4566-9ac2-77fcc938f6dd",
  timeEdited: false,
  locationEdited: false,
  targetEdited: false,
  liftSpeedText: "",
  kmhText: "",
  rideMinutesText: "",
  rideSecondsText: "",
};

test("currentTokyoDateTime uses Japan time across a UTC date rollover", () => {
  assert.deepEqual(currentTokyoDateTime(new Date("2026-12-31T15:30:00.000Z")), {
    observedOn: "2027-01-01",
    observedTime: "00:30",
  });
});

test("composer draft schema accepts incomplete inputs with valid structure", () => {
  const parsed = composerDraftSchema.safeParse(validIncompleteDraft);
  assert.equal(parsed.success, true);
  if (parsed.success) assert.equal(parsed.data.photosMissing, false);
});

test("composer draft schema reads a one-photo draft as a single item", () => {
  const parsed = composerDraftSchema.safeParse(validIncompleteDraft);
  assert.ok(parsed.success);
  const key = validIncompleteDraft.report.entries[0].clientKey;
  assert.equal(parsed.data.items.length, 1);
  assert.equal(parsed.data.items[0].entry.clientKey, key);
  assert.equal(
    parsed.data.items[0].idempotencyKey,
    validIncompleteDraft.idempotencyKey,
  );
  assert.equal(parsed.data.activeKey, key);
  assert.deepEqual(parsed.data.photoKeys, [key]);
});

test("composer draft schema keeps per-photo items and caps them at nine", () => {
  const {
    report,
    idempotencyKey,
    timeEdited,
    locationEdited,
    targetEdited,
    ...base
  } = validIncompleteDraft;
  const item = (index: number) => ({
    entry: {
      ...report.entries[0],
      clientKey: `a6f51d0b-2c57-4e28-8e3d-e2c30e74dd${String(index).padStart(2, "0")}`,
    },
    observedOn: "2026-12-06",
    observedTime: "09:12",
    timeEdited,
    locationEdited,
    targetEdited,
    idempotencyKey,
  });
  const draft = (count: number) => {
    const items = Array.from({ length: count }, (_, index) => item(index));
    return {
      ...base,
      items,
      activeKey: items[0].entry.clientKey,
      photoKeys: items.map(entry => entry.entry.clientKey),
    };
  };
  const parsed = composerDraftSchema.safeParse(draft(9));
  assert.ok(parsed.success);
  assert.equal(parsed.data.items.length, 9);
  assert.equal(parsed.data.items[8].pinOnly, false);
  assert.equal(composerDraftSchema.safeParse(draft(10)).success, false);
});

test("composer draft schema rejects forged or malformed persisted shapes", () => {
  const invalidId = structuredClone(validIncompleteDraft);
  invalidId.idempotencyKey = "forged-key";
  assert.equal(composerDraftSchema.safeParse(invalidId).success, false);

  const invalidEntry = structuredClone(validIncompleteDraft);
  const invalidEntryRow = invalidEntry.report.entries[0];
  assert.ok(invalidEntryRow);
  invalidEntryRow.kind = "ADMIN";
  assert.equal(composerDraftSchema.safeParse(invalidEntry).success, false);

  const invalidNumber = structuredClone(validIncompleteDraft);
  const invalidNumberRow = invalidNumber.report.entries[0];
  assert.ok(invalidNumberRow);
  Reflect.set(invalidNumberRow, "size", 99);
  assert.equal(composerDraftSchema.safeParse(invalidNumber).success, false);
});

test("geolocation errors map to permission, timeout, and fallback guidance", () => {
  assert.match(geolocationMessage(1), /許可されていません/);
  assert.match(geolocationMessage(3), /タイムアウト/);
  assert.match(geolocationMessage(2), /取得できませんでした/);
  assert.match(geolocationMessage(99), /取得できませんでした/);
});
