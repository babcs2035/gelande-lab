import assert from "node:assert/strict";
import { mock, test } from "node:test";

type Options = {
  id: string;
  onDismiss: () => void;
  onAutoClose: () => void;
};
const shown: Options[] = [];
const dismissed: string[] = [];
const record = (_content: unknown, options: Options) => {
  shown.push(options);
};
mock.module("sonner", {
  exports: {
    toast: Object.assign(record, {
      info: record,
      dismiss: (id: string) => {
        dismissed.push(id);
        shown.find(options => options.id === id)?.onDismiss();
      },
    }),
  },
});
mock.timers.enable({ apis: ["setTimeout"] });
Object.assign(globalThis, { window: globalThis });

const { dismissTopNotice, showTopNotice } = await import("./TopNotice");
const shownIds = () => shown.map(options => options.id);

test("上からのお知らせは重ねず、前が消えてから次を出す", () => {
  showTopNotice({ id: "a", content: "A" });
  showTopNotice({ id: "b", content: "B" });
  showTopNotice({ id: "c", content: "C" });
  assert.deepEqual(shownIds(), ["a"]);

  // 時間切れで消えたら、引っ込むのを待って次
  shown[0].onAutoClose();
  assert.deepEqual(shownIds(), ["a"]);
  mock.timers.tick(300);
  assert.deepEqual(shownIds(), ["a", "b"]);

  // 待っている分は取り下げられる
  dismissTopNotice("c");
  dismissTopNotice("b");
  assert.deepEqual(dismissed, ["b"]);
  mock.timers.tick(300);
  assert.deepEqual(shownIds(), ["a", "b"]);

  // 何も出ていなければすぐ出す。同じ id は差し替え
  showTopNotice({ id: "d", content: "D" });
  showTopNotice({ id: "d", content: "D2" });
  assert.deepEqual(shownIds(), ["a", "b", "d", "d"]);
});
