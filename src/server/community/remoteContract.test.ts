import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_COMMAND_JSON_BYTES,
  MAX_MULTIPART_BYTES,
  requestSchema,
  successPayloadSchemas,
} from "./remoteContract";

const course = {
  clientKey: "00000000-0000-4000-8000-000000000001",
  kind: "COURSE",
  status: "オープン",
  courseId: "course-1",
  liftId: null,
  body: "整備されています",
  snowQualities: ["柔らかめ"],
  crowding: "普通",
  latitude: null,
  longitude: null,
  itemType: null,
  size: null,
  waitMinutes: null,
};
const mogul = {
  clientKey: "00000000-0000-4000-8000-000000000002",
  kind: "MOGUL",
  courseId: null,
  liftId: null,
  body: "コブあり",
  snowQualities: ["硬め"],
  latitude: 43.5,
  longitude: 142.8,
  depth: "深い",
};
const report = {
  observedOn: "2026-10-25",
  observedTime: "10:35",
  entries: [course],
};

const validRequest = {
  command: {
    operation: "publish",
    input: {
      resortId: "resort-1",
      report,
      idempotencyKey: "00000000-0000-4000-8000-000000000003",
    },
  },
  googleAccountId: "google-account-1",
};

test("request rejects caller supplied identity or role fields", () => {
  assert.equal(requestSchema.safeParse(validRequest).success, true);
  for (const extra of [
    { userId: "forged-user" },
    { role: "admin" },
    { authorId: "forged-author" },
  ]) {
    assert.equal(
      requestSchema.safeParse({ ...validRequest, ...extra }).success,
      false,
    );
  }
  assert.equal(
    requestSchema.safeParse({
      ...validRequest,
      command: { ...validRequest.command, userId: "forged-user" },
    }).success,
    false,
  );
});

test("request rejects unknown fields and accepts each report entry kind", () => {
  assert.equal(
    requestSchema.safeParse({
      ...validRequest,
      unexpected: true,
    }).success,
    false,
  );
  assert.equal(requestSchema.safeParse(validRequest).success, true);
  assert.equal(
    requestSchema.safeParse(withReport({ entries: [mogul] })).success,
    true,
  );
});

const withReport = (patch: Record<string, unknown>) => ({
  ...validRequest,
  command: {
    ...validRequest.command,
    input: {
      ...validRequest.command.input,
      report: { ...report, ...patch },
    },
  },
});

test("report carries one item and rejects old multi-item fields", () => {
  for (const patch of [
    { entries: [course, mogul] },
    { entries: [] },
    { entries: [{ ...mogul, latitude: null }] },
    { entries: [{ ...course, courseId: null }] },
    { observedTime: null },
    { body: "全体の感想" },
    { rating: 4 },
  ])
    assert.equal(
      requestSchema.safeParse(withReport(patch)).success,
      false,
      JSON.stringify(patch),
    );
});

test("command size limits allow the stated multipart envelope", () => {
  assert.equal(MAX_COMMAND_JSON_BYTES, 1024 * 1024);
  assert.equal(MAX_MULTIPART_BYTES, 9 * 1024 * 1024);
  assert.ok(MAX_MULTIPART_BYTES > 8 * 1024 * 1024);
});

test("feed and map entries response schemas require their wrapper shapes", () => {
  const feed = successPayloadSchemas.feed;
  const mapEntries = successPayloadSchemas.mapEntries;
  assert.equal(
    feed.safeParse({ posts: [], viewerId: null, nextCursor: null }).success,
    true,
  );
  assert.equal(feed.safeParse([]).success, false);
  assert.equal(
    feed.safeParse({
      posts: [{}],
      viewerId: null,
      nextCursor: null,
    }).success,
    false,
  );
  assert.equal(
    mapEntries.safeParse({ entries: [], nextCursor: null }).success,
    true,
  );
  assert.equal(mapEntries.safeParse([]).success, false);
  assert.equal(
    mapEntries.safeParse({ entries: [{ id: "incomplete" }], nextCursor: null })
      .success,
    false,
  );
});

test("public report entries require their attached photo list", () => {
  const post = {
    observedOn: "2026-10-25",
    observedTime: "10:35",
    entries: [
      {
        ...course,
        id: "entry-1",
        targetName: "Course",
        photos: [{ id: "photo-1", width: 10, height: 20 }],
      },
    ],
    id: "post-1",
    resortId: "resort-1",
    resortName: "Resort",
    version: 1,
    author: { id: "author-1", publicName: "Author" },
    createdAt: "2026-10-25T00:00:00.000Z",
    updatedAt: "2026-10-25T00:00:00.000Z",
    // 旧版の接続先が返す項目は読み捨て、reactions が無ければ空にする
    likeCount: 0,
    commentCount: 0,
    liked: false,
  };
  const feed = {
    posts: [post],
    viewerId: null,
    nextCursor: null,
  };
  const parsedFeed = successPayloadSchemas.feed.safeParse(feed);
  assert.equal(parsedFeed.success, true);
  if (parsedFeed.success) {
    const parsed = parsedFeed.data.posts[0] as Record<string, unknown>;
    assert.deepEqual(parsed.reactions, []);
    assert.equal("likeCount" in parsed, false);
  }
  const missingPhotos = structuredClone(feed);
  delete (missingPhotos.posts[0].entries[0] as { photos?: unknown }).photos;
  assert.equal(
    successPayloadSchemas.feed.safeParse(missingPhotos).success,
    false,
  );
});

test("map reads accept all four kinds and target-only photo entries without private payloads", () => {
  for (const kind of [undefined, "COURSE", "LIFT", "MOGUL", "ITEM"]) {
    assert.equal(
      requestSchema.safeParse({
        googleAccountId: null,
        command: {
          operation: "mapEntries",
          input: {
            resortId: "resort-1",
            ...(kind ? { kind } : {}),
            from: "2026-01-01",
            to: "2026-10-31",
          },
        },
      }).success,
      true,
    );
  }
  const entry = {
    id: "entry-1",
    postId: "post-1",
    kind: "COURSE",
    observedOn: "2026-10-25",
    latitude: null,
    longitude: null,
    courseId: "course-1",
    liftId: null,
    targetName: "Aコース",
    photo: { id: "photo-1", width: 120, height: 80 },
    photoCount: 2,
  };
  // 状況を返す前の版の応答は、状況なしとして読む
  assert.deepEqual(
    successPayloadSchemas.mapEntries.parse({
      entries: [entry],
      nextCursor: null,
    }).entries[0].status,
    null,
  );
  assert.equal(
    successPayloadSchemas.mapEntries.parse({
      entries: [{ ...entry, status: "積雪不足" }],
      nextCursor: null,
    }).entries[0].status,
    "積雪不足",
  );
  assert.equal(
    successPayloadSchemas.mapEntries.safeParse({
      entries: [{ ...entry, status: "知らない状況" }],
      nextCursor: null,
    }).success,
    false,
  );
  assert.equal(
    successPayloadSchemas.mapEntries.safeParse({
      entries: [{ ...entry, body: "unused full text" }],
      nextCursor: null,
    }).success,
    false,
  );
  assert.equal(
    successPayloadSchemas.mapSummary.safeParse({
      total: 1,
      latestObservedOn: "2026-10-25",
    }).success,
    true,
  );
  for (const size of ["thumb", "map"])
    assert.equal(
      requestSchema.safeParse({
        googleAccountId: null,
        command: { operation: "photo", photoId: "photo-1", size },
      }).success,
      true,
    );
});

test("reaction, my posts and day reports commands are accepted", () => {
  const parse = (command: unknown, extra: Record<string, unknown> = {}) =>
    requestSchema.safeParse({ googleAccountId: null, command, ...extra });
  const hex = "a".repeat(64);
  for (const kind of ["LIKE", "HELPFUL", "STILL_THERE", "GONE"])
    assert.equal(
      parse(
        { operation: "react", postId: "post-1", kind, active: true },
        { anonymousIdentity: hex, reactionIdentity: hex },
      ).success,
      true,
      kind,
    );
  assert.equal(
    parse({ operation: "react", postId: "p", kind: "WOW", active: true })
      .success,
    false,
  );
  assert.equal(
    parse(
      { operation: "react", postId: "p", kind: "LIKE", active: true },
      { reactionIdentity: "short" },
    ).success,
    false,
  );
  assert.equal(parse({ operation: "myPosts" }).success, true);
  assert.equal(parse({ operation: "myPosts", cursor: "post-1" }).success, true);
  assert.equal(
    parse({
      operation: "dayReports",
      authorId: "user-1",
      observedOn: "2026-01-10",
    }).success,
    true,
  );
  assert.equal(
    parse({ operation: "dayReports", authorId: "user-1", observedOn: "x" })
      .success,
    false,
  );
});

test("removed comment and like commands are rejected", () => {
  const parse = (command: unknown) =>
    requestSchema.safeParse({ googleAccountId: "g", command }).success;
  assert.equal(parse({ operation: "like", postId: "p", liked: true }), false);
  assert.equal(
    parse({ operation: "comment", postId: "p", body: "x", operationKey: "k" }),
    false,
  );
  assert.equal(
    parse({ operation: "deleteComment", commentId: "c", version: 1 }),
    false,
  );
  const report = {
    operation: "report",
    targetId: "p",
    reason: "迷惑行為",
    body: "",
  };
  assert.equal(parse({ ...report, targetKind: "POST" }), true);
  assert.equal(parse({ ...report, targetKind: "COMMENT" }), false);
});
