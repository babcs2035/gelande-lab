import assert from "node:assert/strict";
import test from "node:test";
import type { ReportSubmission } from "./submitReport";
import { sendReportsInOrder, submitReport } from "./submitReport";

const command: ReportSubmission = {
  operation: "publish",
  input: {
    resortId: "resort-a",
    idempotencyKey: "00000000-0000-4000-8000-000000000001",
    report: {
      observedOn: "2026-01-10",
      observedTime: "10:00",
      entries: [
        {
          clientKey: "00000000-0000-4000-8000-000000000002",
          kind: "COURSE",
          courseId: "course-a",
          liftId: null,
          body: "",
          snowQualities: [],
          status: "オープン",
          crowding: null,
          latitude: null,
          longitude: null,
          itemType: null,
          size: null,
          waitMinutes: null,
          liftSpeed: null,
          liftSpeedLevel: null,
          depth: null,
        },
      ],
    },
  },
};

const photos = new FormData();
photos.append("photo-0", new Blob(["photo"]), "photo.jpg");

test("returns an HTTP rejection without waiting for its unfinished HTML body", async () => {
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("<html>blocked"));
      },
    }),
    { status: 403, headers: { "content-type": "text/html" } },
  );
  const result = await Promise.race([
    submitReport(command, photos, { fetch: async () => response }),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("waited for response body")), 100),
    ),
  ]);
  assert.deepEqual(result, {
    ok: false,
    error:
      "投稿が送信先で拒否されました。入力内容は残っています。時間を置いてもう一度お試しください。",
  });
});

test("maps an oversized response status to its actionable message", async () => {
  const result = await submitReport(command, photos, {
    fetch: async () => new Response("too large", { status: 413 }),
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /データが大きすぎます/u);
});

test("reports a short request timeout distinctly", async () => {
  const result = await submitReport(command, photos, {
    timeoutMs: 20,
    fetch: (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new Error("aborted")),
          {
            once: true,
          },
        );
      }),
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /時間がかかっています/u);
});

test("distinguishes network and unexpected JSON failures", async () => {
  const network = await submitReport(command, photos, {
    fetch: async () => {
      throw new Error("offline");
    },
  });
  const unexpected = await submitReport(command, photos, {
    fetch: async () => Response.json({ success: true }),
  });
  assert.equal(network.ok, false);
  assert.equal(unexpected.ok, false);
  if (!network.ok) assert.match(network.error, /受け取れませんでした/u);
  if (!unexpected.ok)
    assert.match(unexpected.error, /送信結果を確認できませんでした/u);
});

test("preserves business errors and returns a confirmed success id", async () => {
  const businessError = await submitReport(command, photos, {
    fetch: async () =>
      Response.json({ ok: false, error: "同時編集されています。" }),
  });
  const success = await submitReport(command, photos, {
    fetch: async () => Response.json({ ok: true, data: { id: "post-a" } }),
  });
  assert.deepEqual(businessError, {
    ok: false,
    error: "同時編集されています。",
  });
  assert.deepEqual(success, { ok: true, data: { id: "post-a" } });
});

test("reports go out one by one and stop at the first failure", async () => {
  const calls: string[] = [];
  const progress: number[] = [];
  const outcome = await sendReportsInOrder(
    ["a", "b", "c", "d"],
    async job => {
      calls.push(job);
      return job === "c"
        ? { ok: false, error: "投稿が集中しています。" }
        : { ok: true, data: { id: `post-${job}` } };
    },
    { onSent: (_job, _id, count) => progress.push(count) },
  );
  // 3件目で止まり、4件目は送らない。送れた2件はそのまま返す
  assert.deepEqual(calls, ["a", "b", "c"]);
  assert.deepEqual(progress, [1, 2]);
  assert.deepEqual(outcome, {
    sent: [
      { job: "a", id: "post-a" },
      { job: "b", id: "post-b" },
    ],
    failure: "投稿が集中しています。",
    cancelled: false,
  });
});

test("a thrown send keeps the rest unsent, and closing the screen stops the queue", async () => {
  const thrown = await sendReportsInOrder(["a", "b"], async () => {
    throw new Error("offline");
  });
  assert.equal(thrown.sent.length, 0);
  assert.match(thrown.failure, /送信結果を確認できませんでした/);

  let closed = false;
  const calls: string[] = [];
  const cancelled = await sendReportsInOrder(
    ["a", "b", "c"],
    async job => {
      calls.push(job);
      closed = job === "b";
      return { ok: true, data: { id: job } };
    },
    { cancelled: () => closed },
  );
  assert.deepEqual(calls, ["a", "b"]);
  assert.deepEqual(cancelled, {
    sent: [{ job: "a", id: "a" }],
    failure: "",
    cancelled: true,
  });
});
