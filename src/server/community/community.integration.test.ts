import assert from "node:assert/strict";
import type { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import sharp from "sharp";
import type {
  ActionResult,
  ReportDraft,
  ReportEntryDraft,
} from "@/features/community/contract";
import { testArtifactPath } from "../../../scripts/testArtifacts";
import { readTestDatabaseUrl } from "../../../scripts/testDatabase";
import { verifyRemoteCommunity } from "./remoteIntegration";

type TestApi = typeof import("@/features/community/actions") &
  typeof import("@/server/community/reportMutations") &
  typeof import("@/server/community/queries") &
  typeof import("@/server/community/moderation") &
  typeof import("@/server/community/admin") &
  typeof import("@/server/community/photos") &
  typeof import("@/lib/prisma") & {
    revalidations: unknown[];
    runtime: AsyncLocalStorage<{
      session: { user: { id: string } } | null;
      cookies: Map<string, string>;
    }>;
    photoGET: typeof import("@/app/api/community/photos/[photoId]/route").GET;
    avatarGET: typeof import("@/app/api/community/avatars/[avatarId]/route").GET;
    internalCommunityPOST: typeof import("@/app/api/admin/community/route").POST;
  };

const testDatabase = readTestDatabaseUrl();
test("community reports: atomic daily report lifecycle and privacy", {
  skip: !testDatabase,
}, async () => {
  process.env.DATABASE_URL = testDatabase;
  process.env.API_BASE_URL = "";
  delete process.env.OPENAI_API_KEY;
  const root = testArtifactPath("community");
  await fs.mkdir(root, { recursive: true });
  const outfile = path.join(root, "integration.mjs");
  await build({
    stdin: {
      contents: `export {revalidations} from 'next/cache'; export {runtime} from 'community-test-runtime'; export {prisma,disconnectPrisma} from '@/lib/prisma'; export * from '@/features/community/actions'; export * from '@/server/community/reportMutations'; export * from '@/server/community/queries'; export * from '@/server/community/moderation'; export {normalizePhoto} from '@/server/community/photos'; export {GET as photoGET} from '@/app/api/community/photos/[photoId]/route'; export {GET as avatarGET} from '@/app/api/community/avatars/[avatarId]/route'; export {POST as internalCommunityPOST} from '@/app/api/admin/community/route'; export * from '@/server/community/admin';`,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    outfile,
    platform: "node",
    format: "esm",
    bundle: true,
    packages: "external",
    plugins: [
      {
        name: "isolated-request-runtime",
        setup(builder) {
          builder.onResolve(
            {
              filter:
                /^(server-only|community-test-runtime|next\/headers|next\/cache|next\/server|@\/auth|@\/lib\/finalizedResortGeojson|@\/lib\/skiResortData)$/,
            },
            args => ({ path: args.path, namespace: "test" }),
          );
          builder.onLoad({ filter: /.*/, namespace: "test" }, args => ({
            loader: "js",
            resolveDir: process.cwd(),
            contents:
              args.path === "server-only"
                ? "export {}"
                : args.path === "@/lib/skiResortData"
                  ? `import {prisma} from '@/lib/prisma'; export async function readAdminSkiResorts(){return prisma.skiResort.findMany();} export async function readSkiResortById(id){const resort=await prisma.skiResort.findFirst({where:{id,isActive:true},select:{id:true,nameJa:true,longitude:true,latitude:true}});return resort;}`
                  : args.path === "community-test-runtime"
                    ? `import {AsyncLocalStorage} from 'node:async_hooks'; export const runtime=new AsyncLocalStorage();`
                    : args.path === "@/auth"
                      ? `import {runtime} from 'community-test-runtime'; export async function auth(){return runtime.getStore()?.session ?? null;} export async function signIn(){} export async function signOut(){runtime.getStore().session=null;}`
                      : args.path === "next/headers"
                        ? `import {runtime} from 'community-test-runtime'; export async function headers(){return new Headers();} export async function cookies(){const store=runtime.getStore().cookies;return {get:key=>store.has(key)?{value:store.get(key)}:undefined,set:(key,value)=>store.set(key,value)};}`
                        : args.path === "next/cache"
                          ? `export const revalidations=[]; export function revalidatePath(...args){revalidations.push(args);}`
                          : args.path === "next/server"
                            ? `export function after(){}`
                            : `export * from "${path.resolve("src/lib/finalizedResortGeojson.ts")}"; export async function getFinalizedResortMapData(){return {courses:{features:[{groupId:'test-course-a',displayName:'A',coordinates:[[140,43],[140.01,43.01]]},{groupId:'test-course-b',displayName:'B',coordinates:[[140,43],[140.02,43.02]]}]},lifts:{features:[{id:'test-lift-a',name:'第1リフト',properties:{distance:1200},coordinates:[[140,43],[140.005,43.005]]}]}};}`,
          }));
        },
      },
    ],
  });
  const api = (await import(pathToFileURL(outfile).href)) as TestApi;
  const db = api.prisma;
  const prefix = `ct-${randomUUID().slice(0, 8)}`;
  const owner = `${prefix}-owner`;
  const other = `${prefix}-other`;
  const admin = `${prefix}-admin`;
  const resortId = `${prefix}-resort`;
  const account = (id: string | null) => ({
    session: id ? { user: { id } } : null,
    cookies: new Map<string, string>(),
  });
  const a = account(owner),
    b = account(other),
    g = account(null),
    m = account(admin);
  const run = <T>(actor: ReturnType<typeof account>, fn: () => Promise<T>) =>
    api.runtime.run(actor, fn);
  const course = (key: string, courseId: string): ReportEntryDraft => ({
    clientKey: key,
    kind: "COURSE",
    courseId,
    liftId: null,
    body: `${courseId} の雪は良好`,
    snowQualities: ["パウダー（軽い）"],
    status: "積雪不足",
    crowding: "普通",
    latitude: 43.005,
    longitude: 140.005,
    itemType: null,
    size: null,
    waitMinutes: null,
    liftSpeed: null,
    liftSpeedLevel: null,
    depth: null,
  });
  const lift = (key: string): ReportEntryDraft => ({
    clientKey: key,
    kind: "LIFT",
    courseId: null,
    liftId: "test-lift-a",
    body: "待ち時間は短め",
    snowQualities: [],
    status: "減速中",
    crowding: null,
    latitude: null,
    longitude: null,
    itemType: null,
    size: null,
    waitMinutes: 5,
    liftSpeed: 2.3,
    liftSpeedLevel: "遅い",
    depth: null,
  });
  const mogul = (key: string): ReportEntryDraft => ({
    clientKey: key,
    kind: "MOGUL",
    courseId: "test-course-a",
    liftId: null,
    body: "コブは柔らかい",
    snowQualities: ["柔らかめ"],
    status: null,
    crowding: null,
    latitude: 43.001,
    longitude: 140.001,
    itemType: null,
    size: null,
    waitMinutes: null,
    liftSpeed: null,
    liftSpeedLevel: null,
    depth: "深い",
  });
  const item = (key: string): ReportEntryDraft => ({
    clientKey: key,
    kind: "ITEM",
    courseId: "test-course-b",
    liftId: null,
    body: "キッカーあり",
    snowQualities: [],
    status: null,
    crowding: null,
    latitude: 43.02,
    longitude: 140.02,
    itemType: "キッカー",
    size: "中",
    waitMinutes: null,
    liftSpeed: null,
    liftSpeedLevel: null,
    depth: null,
  });
  const draft = (entry: ReportEntryDraft): ReportDraft => ({
    observedOn: "2026-01-10",
    observedTime: "10:35",
    entries: [entry],
  });
  const photoForm = (entryKey: string, image: Buffer, name: string) => {
    const form = new FormData();
    form.append(
      `photos:${entryKey}`,
      new File([new Uint8Array(image)], name, { type: "image/jpeg" }),
    );
    return form;
  };
  const twoPhotoForm = (entryKey: string, image: Buffer) => {
    const form = photoForm(entryKey, image, "first.jpg");
    form.append(
      `photos:${entryKey}`,
      new File([new Uint8Array(image)], "second.jpg", { type: "image/jpeg" }),
    );
    return form;
  };
  const publish = (
    actor: ReturnType<typeof account>,
    report: ReportDraft,
    photos = new FormData(),
    idempotencyKey = randomUUID(),
  ) =>
    run(actor, async () => {
      const before = api.revalidations.length;
      const response = await api.publishReport(
        { resortId, report, idempotencyKey },
        photos,
      );
      assert.equal(
        api.revalidations.length,
        before,
        "publishing must preserve the composer instead of refreshing the app layout",
      );
      return response;
    });
  const assertSuccess = <T>(result: ActionResult<T>) => {
    assert.ok(result.ok, JSON.stringify(result));
    return result.data;
  };
  const assertFailure = (result: ActionResult<unknown>) =>
    assert.equal(result.ok, false);
  try {
    await db.user.createMany({
      data: [
        {
          id: owner,
          name: "Private Google Name",
          email: `${owner}@example.invalid`,
        },
        {
          id: other,
          name: "Other Private Name",
          publicName: "Other Private Name",
          nameMode: "GOOGLE",
        },
        { id: admin, role: "admin" },
      ],
    });
    await db.skiResort.create({
      data: {
        id: resortId,
        nameJa: "投稿検証",
        nameEn: "Test",
        prefecture: "北海道",
        town: "検証",
        latitude: 43,
        longitude: 140,
        topElevation: 1000,
        baseElevation: 500,
        verticalDrop: 500,
        numberOfCourses: 2,
        longestCourse: 1000,
        beginnersCoursesPercent: 30,
        intermediateCoursesPercent: 40,
        advancedCoursesPercent: 30,
        courseImages: [],
        numberOfLifts: 1,
        ropeways: 0,
        gondolas: 0,
        quadLifts: 0,
        tripleLifts: 0,
        pairLifts: 1,
        singleLifts: 0,
        otherLifts: 0,
        sources: [],
        outlineImages: [],
      },
    });
    assertFailure(
      await publish(g, draft(course(randomUUID(), "test-course-a"))),
    );
    for (const actor of [a, b]) {
      const account = assertSuccess(
        await run(actor, () => api.getCommunityAccount()),
      );
      assert.ok(account);
      assert.equal(account.publicName, "匿名");
      assert.equal(account.googleName, null);
    }
    assertFailure(
      await run(b, () => api.saveCommunityProfile("雪".repeat(33))),
    );
    assert.equal(
      assertSuccess(
        await run(b, () => api.saveCommunityProfile("雪".repeat(32))),
      ).publicName,
      "雪".repeat(32),
    );
    assert.equal(
      assertSuccess(await run(b, () => api.saveCommunityProfile("  ")))
        .publicName,
      "匿名",
    );
    assertSuccess(await run(b, () => api.saveCommunityProfile("雪だるま")));

    // 投稿者アイコン: 256px の正方形 WebP に作り直し、位置情報などは残さない
    const portrait = await sharp({
      create: { width: 300, height: 200, channels: 3, background: "blue" },
    })
      .jpeg()
      .withExif({ IFD0: { Artist: "Private artist" } })
      .toBuffer();
    const avatarForm = new FormData();
    avatarForm.set(
      "avatar",
      new File([new Uint8Array(portrait)], "me.jpg", { type: "image/jpeg" }),
    );
    const readAvatar = (avatarId: string) =>
      run(g, () =>
        api.avatarGET(new Request("http://localhost"), {
          params: Promise.resolve({ avatarId }),
        }),
      );
    assertFailure(await run(g, () => api.saveCommunityAvatar(avatarForm)));
    const firstAvatar = assertSuccess(
      await run(a, () => api.saveCommunityAvatar(avatarForm)),
    ).avatarId;
    assert.ok(firstAvatar);
    const avatarResponse = await readAvatar(firstAvatar);
    assert.equal(avatarResponse.status, 200);
    assert.equal(avatarResponse.headers.get("content-type"), "image/webp");
    const avatarMeta = await sharp(
      Buffer.from(await avatarResponse.arrayBuffer()),
    ).metadata();
    assert.equal(avatarMeta.format, "webp");
    assert.equal(avatarMeta.width, 256);
    assert.equal(avatarMeta.height, 256);
    assert.equal(avatarMeta.exif, undefined);
    // 変えるたびに id が変わり、前のアイコンは配信しない
    const avatarId = assertSuccess(
      await run(a, () => api.saveCommunityAvatar(avatarForm)),
    ).avatarId;
    assert.ok(avatarId && avatarId !== firstAvatar);
    assert.equal((await readAvatar(firstAvatar)).status, 404);
    assert.equal(await db.userAvatar.count({ where: { userId: owner } }), 1);
    assert.equal(
      assertSuccess(await run(a, () => api.getCommunityAccount()))?.avatarId,
      avatarId,
    );
    assert.equal(
      assertSuccess(await run(g, () => api.getPublicProfile(owner))).author
        .avatarId,
      avatarId,
    );
    assert.equal(
      assertSuccess(await run(g, () => api.getPublicProfile(other))).author
        .avatarId,
      null,
    );
    // 削除するとアイコンなし (名前の1文字目) に戻る
    assert.equal(
      assertSuccess(await run(a, () => api.deleteCommunityAvatar())).avatarId,
      null,
    );
    assert.equal((await readAvatar(avatarId)).status, 404);
    const keptAvatar = assertSuccess(
      await run(a, () => api.saveCommunityAvatar(avatarForm)),
    ).avatarId;
    assert.ok(keptAvatar);

    const heicFixture = process.env.COMMUNITY_HEIC_TEST_FILE;
    if (heicFixture) {
      const original = await fs.readFile(heicFixture);
      const heic = new File([original], "sample.heic", { type: "image/heic" });
      const normalized = await api.normalizePhoto(heic);
      const meta = await sharp(normalized.bytes).metadata();
      assert.equal(meta.format, "webp");
      assert.equal(meta.exif, undefined);
      assert.ok(normalized.width <= 2048 && normalized.height <= 2048);
      const form = new FormData();
      form.set("photo", heic);
      const prepared = assertSuccess(
        await run(a, () => api.prepareCommunityPhoto(form)),
      );
      assert.equal(prepared.mimeType, "image/webp");
      assert.equal(
        (await sharp(Buffer.from(prepared.base64, "base64")).metadata()).format,
        "webp",
      );
    }
    const image = await sharp({
      create: { width: 10, height: 10, channels: 3, background: "red" },
    })
      .jpeg()
      .withExif({ IFD0: { Artist: "Private artist" } })
      .toBuffer();
    // 1件の投稿は1項目。写真はその項目に付く。
    const courseKey = randomUUID();
    const report = draft(course(courseKey, "test-course-a"));
    const upload = photoForm(courseKey, image, "private.jpg");
    const key = randomUUID();
    const created = assertSuccess(await publish(a, report, upload, key));
    assert.equal(typeof created.id, "string");
    assert.equal(
      assertSuccess(await publish(a, report, upload, key)).id,
      created.id,
    );
    assert.equal(
      await db.communityPost.count({ where: { authorId: owner } }),
      1,
    );
    const twoPhotoKey = randomUUID();
    assertFailure(
      await publish(
        a,
        draft(course(twoPhotoKey, "test-course-a")),
        twoPhotoForm(twoPhotoKey, image),
      ),
    );
    assert.equal(
      await db.communityPost.count({ where: { authorId: owner } }),
      1,
    );
    assert.equal(
      await db.communityEntry.count({ where: { postId: created.id } }),
      1,
    );
    // コース・リフトの状況は、写真のない投稿では必須（写真を付けたときだけ省ける）
    const noStatusKey = randomUUID();
    assertFailure(
      await publish(
        a,
        draft({ ...course(noStatusKey, "test-course-a"), status: null }),
      ),
    );
    assert.equal(
      await db.communityPost.count({ where: { authorId: owner } }),
      1,
    );
    // 項目に紐づかない写真や、ほかの項目宛ての写真は受け付けない
    const loosePhoto = new FormData();
    loosePhoto.append(
      "photos",
      new File([new Uint8Array(image)], "loose.jpg", { type: "image/jpeg" }),
    );
    assertFailure(
      await publish(
        a,
        draft(course(randomUUID(), "test-course-a")),
        loosePhoto,
      ),
    );
    assertFailure(
      await publish(
        a,
        draft(course(randomUUID(), "test-course-a")),
        photoForm(randomUUID(), image, "other.jpg"),
      ),
    );

    const single = assertSuccess(await publish(a, draft(lift(randomUUID()))));
    const singleFeed = assertSuccess(
      await run(g, () => api.getCommunityFeed({ resortId, kind: "LIFT" })),
    );
    const singlePost = singleFeed.posts.find(post => post.id === single.id);
    assert.equal(singlePost?.observedTime, "10:35");
    assert.equal(singlePost?.entries.length, 1);
    assert.equal(singlePost?.entries[0].status, "減速中");
    assert.equal(singlePost?.entries[0].liftSpeed, 2.3);
    const liftMap = assertSuccess(
      await run(g, () =>
        api.getCommunityMapEntries({ resortId, kind: "LIFT" }),
      ),
    );
    assert.equal(liftMap.entries[0].postId, single.id);
    assert.equal(liftMap.entries[0].latitude, null);
    assert.equal(liftMap.entries[0].liftId, "test-lift-a");
    assert.equal(
      assertSuccess(
        await run(g, () =>
          api.getCommunityFeed({ resortId, liftId: "test-lift-a" }),
        ),
      ).posts[0].id,
      single.id,
    );
    assertSuccess(
      await run(a, async () => {
        const detail = assertSuccess(await api.getPostDetail(single.id));
        return api.deletePost(single.id, detail.post.version);
      }),
    );

    const feed = assertSuccess(
      await run(g, () =>
        api.getCommunityFeed({ resortId, courseId: "test-course-a" }),
      ),
    );
    assert.equal(feed.posts.length, 1);
    assert.equal(feed.posts[0].id, created.id);
    assert.equal(feed.posts[0].entries.length, 1);
    assert.equal(feed.posts[0].author.publicName, "匿名");
    assert.equal(feed.posts[0].author.avatarId, keptAvatar);
    assert.ok(!JSON.stringify(feed).includes("Private Google Name"));
    assert.ok(!JSON.stringify(feed).includes("@example.invalid"));
    const detail = assertSuccess(
      await run(g, () => api.getPostDetail(created.id)),
    );
    assert.equal(detail.post.entries.length, 1);
    assert.ok(!("history" in detail));
    const photoId = detail.post.entries[0].photos[0].id;
    const photo = await db.contributionPhoto.findUniqueOrThrow({
      where: { id: photoId },
    });
    const metadata = await sharp(Buffer.from(photo.bytes)).metadata();
    assert.equal(metadata.exif, undefined);
    assert.equal(metadata.format, "webp");
    assert.ok(photo.thumbBytes);
    assert.ok(photo.mapBytes);
    for (const size of ["thumb", "map"] as const) {
      const response = await run(g, () =>
        api.photoGET(new Request(`http://localhost?size=${size}`), {
          params: Promise.resolve({ photoId }),
        }),
      );
      assert.equal(response.status, 200);
      assert.equal(
        response.headers.get("cache-control"),
        "private, no-store, max-age=0",
      );
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.deepEqual(
        bytes,
        Buffer.from(size === "map" ? photo.mapBytes : photo.thumbBytes),
      );
      const preview = await sharp(bytes).metadata();
      assert.ok((preview.width ?? Infinity) <= (size === "map" ? 160 : 320));
      assert.equal(preview.exif, undefined);
    }
    for (const hiddenId of ["invalid", randomUUID().replaceAll("-", "")]) {
      const response = await run(g, () =>
        api.photoGET(new Request("http://localhost"), {
          params: Promise.resolve({ photoId: hiddenId }),
        }),
      );
      assert.equal(response.status, 404);
      assert.equal(
        response.headers.get("cache-control"),
        "private, no-store, max-age=0",
      );
    }
    // 変更前の写真も最初の配信時に派生画像を保存する。
    await db.contributionPhoto.update({
      where: { id: photoId },
      data: { mapBytes: null },
    });
    assert.equal(
      (
        await run(g, () =>
          api.photoGET(new Request("http://localhost?size=map"), {
            params: Promise.resolve({ photoId }),
          }),
        )
      ).status,
      200,
    );
    assert.ok(
      (
        await db.contributionPhoto.findUniqueOrThrow({
          where: { id: photoId },
          select: { mapBytes: true },
        })
      ).mapBytes,
    );
    const map = assertSuccess(
      await run(g, () => api.getCommunityMapEntries({ resortId })),
    );
    assert.equal(map.entries[0].kind, "COURSE");
    assert.equal(map.entries[0].photo?.id, photoId);
    assert.equal(map.entries[0].photoCount, 1);
    assert.equal("body" in map.entries[0], false);
    assert.equal("author" in map.entries[0], false);
    await db.communityEntry.update({
      where: { id: map.entries[0].id },
      data: { latitude: null, longitude: null },
    });
    assert.equal(
      assertSuccess(
        await run(g, () => api.getCommunityMapEntries({ resortId })),
      ).entries.length,
      1,
    );
    assert.deepEqual(
      assertSuccess(await run(g, () => api.getCommunityMapSummary(resortId))),
      { total: 1, latestObservedOn: report.observedOn },
    );
    assert.equal(
      assertSuccess(
        await run(g, () =>
          api.getCommunityMapEntries({ resortId, to: "2025-01-01" }),
        ),
      ).entries.length,
      0,
    );
    await db.communityEntry.update({
      where: { id: map.entries[0].id },
      data: { courseId: "removed-course" },
    });
    assert.equal(
      assertSuccess(
        await run(g, () => api.getCommunityMapEntries({ resortId })),
      ).entries.length,
      0,
    );
    assert.equal(
      assertSuccess(await run(g, () => api.getCommunityMapSummary(resortId)))
        .total,
      0,
    );
    await db.communityEntry.update({
      where: { id: map.entries[0].id },
      data: { courseId: "test-course-a" },
    });
    assert.equal(
      (
        await run(g, () =>
          api.photoGET(new Request("http://localhost"), {
            params: Promise.resolve({ photoId }),
          }),
        )
      ).status,
      200,
    );

    const beforeInvalid = await db.communityPost.count({
      where: { authorId: owner },
    });
    const invalid = draft(course(randomUUID(), "missing-course"));
    assertFailure(await publish(a, invalid));
    const distant = draft({
      ...course(randomUUID(), "test-course-a"),
      latitude: 35.68,
      longitude: 139.76,
    });
    assertFailure(await publish(a, distant));
    assertFailure(
      await run(a, () =>
        api.updateReport(created.id, 1, distant, new FormData(), []),
      ),
    );
    assert.equal(
      await db.communityPost.count({ where: { authorId: owner } }),
      beforeInvalid,
    );
    const invalidLift = draft({
      ...lift(randomUUID()),
      liftId: "missing-lift",
    });
    assertFailure(await publish(a, invalidLift));
    assert.equal(
      await db.communityPost.count({ where: { authorId: owner } }),
      beforeInvalid,
    );

    assertFailure(
      await run(b, () =>
        api.updateReport(created.id, 1, report, new FormData(), []),
      ),
    );
    assertFailure(await run(b, () => api.deletePost(created.id, 1)));
    assertSuccess(
      await run(g, () =>
        api.reportCommunityContent(
          created.id,
          "不適切な内容",
          "確認してください",
        ),
      ),
    );

    // 編集は項目をその場で書き換え、残した写真の紐づけを保つ
    const entryBefore = await db.communityEntry.findFirstOrThrow({
      where: { postId: created.id },
    });
    const revised = draft({
      ...course(courseKey, "test-course-b"),
      status: "クローズ",
      body: "部分編集後",
    });
    assertFailure(
      await run(a, () =>
        api.updateReport(
          created.id,
          1,
          revised,
          photoForm(courseKey, image, "extra.jpg"),
          [],
        ),
      ),
    );
    assertFailure(
      await run(a, () =>
        api.updateReport(
          created.id,
          1,
          revised,
          twoPhotoForm(courseKey, image),
          [photoId],
        ),
      ),
    );
    const revalidationsBeforeUpdate = api.revalidations.length;
    const updated = assertSuccess(
      await run(a, () =>
        api.updateReport(
          created.id,
          1,
          revised,
          photoForm(courseKey, image, "replacement.jpg"),
          [photoId],
        ),
      ),
    );
    assert.equal(api.revalidations.length, revalidationsBeforeUpdate);
    assert.equal(updated.id, created.id);
    assertFailure(
      await run(a, () =>
        api.updateReport(created.id, 1, revised, new FormData(), []),
      ),
    );
    const entryAfter = await db.communityEntry.findFirstOrThrow({
      where: { postId: created.id },
    });
    assert.equal(entryAfter.id, entryBefore.id);
    assert.equal(entryAfter.courseId, "test-course-b");
    assert.equal(entryAfter.status, "クローズ");
    assert.equal(
      await db.contributionPhoto.count({ where: { postId: created.id } }),
      1,
    );
    const replacementDetail = assertSuccess(
      await run(g, () => api.getPostDetail(created.id)),
    );
    const replacementPhotoId = replacementDetail.post.entries[0].photos[0].id;
    assert.notEqual(replacementPhotoId, photoId);
    assert.equal(
      (
        await run(g, () =>
          api.photoGET(new Request("http://localhost"), {
            params: Promise.resolve({ photoId }),
          }),
        )
      ).status,
      404,
    );

    const mapEntries = assertSuccess(
      await run(g, () =>
        api.getCommunityMapEntries({ resortId, kind: "MOGUL" }),
      ),
    );
    assert.equal(mapEntries.entries.length, 0);
    const withPoint = draft(mogul(randomUUID()));
    const pointPost = assertSuccess(await publish(a, withPoint));
    const points = assertSuccess(
      await run(g, () =>
        api.getCommunityMapEntries({ resortId, kind: "MOGUL" }),
      ),
    );
    assert.equal(points.entries.length, 1);
    assert.equal(points.entries[0].postId, pointPost.id);
    assert.equal(
      (
        await db.communityEntry.findFirstOrThrow({
          where: { postId: pointPost.id },
        })
      ).depth,
      "深い",
    );

    // AI receives the item text, then hides the whole report.
    const itemKey = randomUUID();
    const flagged = draft(item(itemKey));
    const flaggedPhotos = photoForm(itemKey, image, "flagged.jpg");
    const flaggedResult = assertSuccess(
      await publish(a, flagged, flaggedPhotos),
    );
    const flaggedDetail = assertSuccess(
      await run(g, () => api.getPostDetail(flaggedResult.id)),
    );
    const flaggedPhotoId = flaggedDetail.post.entries[0].photos[0].id;
    await db.communityModerationJob.updateMany({
      where: { targetKind: "POST", targetId: { not: flaggedResult.id } },
      data: { status: "REVIEWED" },
    });
    const originalFetch = globalThis.fetch;
    let moderationRequest = "";
    process.env.OPENAI_API_KEY = "test-only-not-a-real-key";
    globalThis.fetch = async (input, init) => {
      assert.equal(input, "https://api.openai.com/v1/moderations");
      moderationRequest = String(init?.body);
      return Response.json({
        results: [
          {
            flagged: true,
            categories: { harassment: true },
            category_scores: { harassment: 1 },
          },
        ],
      });
    };
    try {
      for (let pass = 0; pass < 10; pass++) await api.drainModerationJobs();
    } finally {
      globalThis.fetch = originalFetch;
      delete process.env.OPENAI_API_KEY;
    }
    const sent = await db.communityModerationJob.findFirst({
      where: { targetId: flaggedResult.id },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(sent);
    assert.equal(
      (
        await db.communityPost.findUniqueOrThrow({
          where: { id: flaggedResult.id },
        })
      ).status,
      "HIDDEN",
    );
    assertFailure(await run(g, () => api.getPostDetail(flaggedResult.id)));
    assert.ok(moderationRequest.includes("キッカーあり"));
    const hiddenPhoto = await run(g, () =>
      api.photoGET(new Request("http://localhost"), {
        params: Promise.resolve({ photoId: flaggedPhotoId }),
      }),
    );
    assert.equal(hiddenPhoto.status, 404);
    assert.equal(
      hiddenPhoto.headers.get("cache-control"),
      "private, no-store, max-age=0",
    );
    assert.equal(hiddenPhoto.headers.get("x-content-type-options"), "nosniff");
    assert.equal(
      hiddenPhoto.headers.get("cross-origin-resource-policy"),
      "same-origin",
    );
    assert.equal(await hiddenPhoto.text(), "");

    const hideForm = new FormData();
    for (const [k, v] of Object.entries({
      targetKind: "POST",
      targetId: created.id,
      version: "2",
      decision: "HIDE",
    }))
      hideForm.set(k, v);
    const demotionReady = Promise.withResolvers<number>();
    const finishDemotion = Promise.withResolvers<void>();
    const demotion = db.$transaction(async tx => {
      await tx.user.update({ where: { id: admin }, data: { role: "viewer" } });
      const [connection] = await tx.$queryRaw<
        { pid: number }[]
      >`SELECT pg_backend_pid() AS pid`;
      demotionReady.resolve(connection.pid);
      await finishDemotion.promise;
    });
    const pid = await demotionReady.promise;
    const review = assert.rejects(
      run(m, () => api.reviewCommunityContent(hideForm)),
      /管理者権限が必要です/u,
    );
    try {
      let blocked = false;
      for (let attempt = 0; attempt < 100 && !blocked; attempt++) {
        const [row] = await db.$queryRaw<{ blocked: boolean }[]>`
          SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))
          ) AS blocked
        `;
        blocked = row.blocked;
        if (!blocked) await delay(10);
      }
      assert.equal(
        blocked,
        true,
        "review must wait for the concurrent role change",
      );
    } finally {
      finishDemotion.resolve();
      await demotion;
      await review;
    }
    await db.user.update({ where: { id: admin }, data: { role: "admin" } });
    await run(m, () => api.reviewCommunityContent(hideForm));
    assertFailure(await run(g, () => api.getPostDetail(created.id)));
    await assert.rejects(run(b, () => api.reviewCommunityContent(hideForm)));
    hideForm.set("version", "3");
    hideForm.set("decision", "RESTORE");
    await run(m, () => api.reviewCommunityContent(hideForm));
    assert.equal(
      assertSuccess(await run(g, () => api.getPostDetail(created.id))).post.id,
      created.id,
    );

    // リアクション: ログインなしでも押せる。同じ人は1種類につき1件
    const reactionsOf = async (
      actor: ReturnType<typeof account>,
      postId: string,
    ) =>
      assertSuccess(await run(actor, () => api.getPostDetail(postId))).post
        .reactions;
    const likeOf = (rows: { kind: string; count: number; mine: boolean }[]) =>
      rows.find(row => row.kind === "LIKE");
    const react = (
      actor: ReturnType<typeof account>,
      postId: string,
      kind: string,
      active = true,
    ) => run(actor, () => api.setPostReaction(postId, kind, active));
    const notifications = (postId: string) =>
      db.communityNotification.count({
        where: { postId, dedupeKey: { startsWith: "reaction:" } },
      });
    assertSuccess(await react(b, created.id, "LIKE"));
    assertSuccess(await react(b, created.id, "LIKE"));
    assert.equal(
      await db.communityReaction.count({ where: { postId: created.id } }),
      1,
    );
    assert.deepEqual(
      [likeOf(await reactionsOf(b, created.id))].map(r => [r?.count, r?.mine]),
      [[1, true]],
    );
    assert.equal(likeOf(await reactionsOf(g, created.id))?.mine, false);
    const feedPost = assertSuccess(
      await run(b, () => api.getCommunityFeed({ resortId })),
    ).posts.find(post => post.id === created.id);
    assert.equal(likeOf(feedPost?.reactions ?? [])?.count, 1);
    assert.equal(likeOf(feedPost?.reactions ?? [])?.mine, true);
    assert.equal(
      feedPost?.reactions.some(row => row.kind === "STILL_THERE"),
      false,
    );
    assert.equal(await notifications(created.id), 1);
    assertSuccess(await react(b, created.id, "LIKE", false));
    assert.equal(
      await db.communityReaction.count({ where: { postId: created.id } }),
      0,
    );
    assert.equal(await notifications(created.id), 0);
    assertSuccess(await react(a, created.id, "LIKE"));
    assert.equal(await notifications(created.id), 0);
    assertSuccess(await react(a, created.id, "LIKE", false));

    // 未ログイン: Cookieが同じなら同じ人、別なら別の人
    const g2 = account(null);
    assertSuccess(await react(g, created.id, "LIKE"));
    assertSuccess(await react(g, created.id, "LIKE"));
    assert.equal(likeOf(await reactionsOf(g, created.id))?.count, 1);
    assertSuccess(await react(g2, created.id, "LIKE"));
    assert.equal(likeOf(await reactionsOf(g, created.id))?.count, 2);
    assert.equal(likeOf(await reactionsOf(g2, created.id))?.mine, true);
    assertSuccess(await react(g, created.id, "LIKE", false));
    assertSuccess(await react(g2, created.id, "LIKE", false));
    assert.equal(
      await db.communityReaction.count({ where: { postId: created.id } }),
      0,
    );

    // 「まだあった」「なかった」はコブ・パークだけで、どちらか片方だけ残る
    assertFailure(await react(b, created.id, "STILL_THERE"));
    const liftPost = assertSuccess(await publish(a, draft(lift(randomUUID()))));
    assertFailure(await react(b, liftPost.id, "STILL_THERE"));
    assertFailure(await react(b, liftPost.id, "GONE"));
    assertSuccess(await react(b, pointPost.id, "STILL_THERE"));
    assertSuccess(await react(b, pointPost.id, "GONE"));
    assert.deepEqual(
      (await reactionsOf(b, pointPost.id))
        .filter(row => row.mine)
        .map(row => row.kind),
      ["GONE"],
    );
    assert.equal(await notifications(pointPost.id), 1);
    assertSuccess(await react(b, pointPost.id, "GONE", false));
    assert.equal(await notifications(pointPost.id), 0);

    // 自分の投稿（非表示を含む）と、1日分の投稿
    const mine = assertSuccess(await run(a, () => api.getMyPosts()));
    assert.ok(mine.posts.every(post => post.author.id === owner));
    assert.equal(
      mine.posts.find(post => post.id === flaggedResult.id)?.status,
      "HIDDEN",
    );
    assert.equal(
      mine.posts.find(post => post.id === created.id)?.status,
      "VISIBLE",
    );
    assert.equal(
      assertSuccess(await run(b, () => api.getMyPosts())).posts.length,
      0,
    );
    assertFailure(await run(g, () => api.getMyPosts()));
    const dayOf = (observedTime: string) => ({
      ...draft(mogul(randomUUID())),
      observedOn: "2026-01-11",
      observedTime,
    });
    const late = assertSuccess(await publish(a, dayOf("15:00")));
    const early = assertSuccess(await publish(a, dayOf("08:30")));
    const secret = assertSuccess(await publish(a, dayOf("11:00")));
    await db.communityPost.update({
      where: { id: secret.id },
      data: { status: "HIDDEN" },
    });
    assert.deepEqual(
      assertSuccess(
        await run(g, () => api.getDayReports(owner, "2026-01-11")),
      ).posts.map(post => post.id),
      [early.id, late.id],
    );
    const otherDay = assertSuccess(
      await run(g, () => api.getDayReports(owner, "2026-01-10")),
    ).posts.map(post => post.id);
    assert.ok(otherDay.includes(created.id));
    assert.ok(
      ![early.id, late.id, secret.id].some(id => otherDay.includes(id)),
    );

    // まとまり（同じ人・同じ滑走日・同じスキー場）単位の一覧は、新しい滑走日の
    // まとまりから、その中を滑走した時刻の順に返す。非表示の投稿は入らない
    const groupedIds = assertSuccess(
      await run(g, () =>
        api.getCommunityFeed({ resortId, sort: "observed", group: true }),
      ),
    ).posts.map(post => post.id);
    assert.deepEqual(groupedIds.slice(0, 2), [early.id, late.id]);
    assert.ok(!groupedIds.includes(secret.id));
    assert.ok(groupedIds.includes(created.id));

    // 他の人の投稿へ付けたリアクションは、アカウント削除で消える
    const otherPost = assertSuccess(
      await publish(b, draft(course(randomUUID(), "test-course-a"))),
    );
    assertSuccess(await react(a, otherPost.id, "LIKE"));
    assert.equal(await notifications(otherPost.id), 1);
    assertFailure(
      await run(a, () => api.deleteCommunityAccount("wrong" as never)),
    );
    await verifyRemoteCommunity(api, root, testDatabase as string, {
      resortId,
      owner,
      other,
      admin,
    });
    assertSuccess(await run(a, () => api.deleteCommunityAccount("削除")));
    assert.equal(
      await db.communityPost.count({ where: { authorId: owner } }),
      0,
    );
    assert.equal(
      await db.contributionPhoto.count({ where: { ownerId: owner } }),
      0,
    );
    assert.equal(
      await db.communityReaction.count({ where: { userId: owner } }),
      0,
    );
    assert.equal(
      await db.communityNotification.count({
        where: { dedupeKey: { endsWith: `:u:${owner}` } },
      }),
      0,
    );
    assert.equal(
      await db.communityPost.count({ where: { id: otherPost.id } }),
      1,
    );
    assert.equal(await db.editRequest.count({ where: { resortId } }), 0);

    // まとまり単位の一覧は、まとまり10個で1ページ。1つのまとまりをページの
    // 途中で割らない
    const days = Array.from(
      { length: 11 },
      (_, index) => `2026-02-${String(index + 1).padStart(2, "0")}`,
    );
    const byDay = new Map<string, string[]>();
    for (const observedOn of days) {
      const times =
        observedOn === "2026-02-11" ? ["13:00", "09:00"] : ["10:00"];
      for (const observedTime of times) {
        const post = assertSuccess(
          await publish(b, {
            ...draft(mogul(randomUUID())),
            observedOn,
            observedTime,
          }),
        );
        byDay.set(observedOn, [post.id, ...(byDay.get(observedOn) ?? [])]);
      }
    }
    const groupedFeed = (cursor?: string) =>
      run(g, async () =>
        assertSuccess(
          await api.getCommunityFeed({
            resortId,
            sort: "observed",
            group: true,
            cursor,
          }),
        ),
      );
    const firstPage = await groupedFeed();
    assert.deepEqual(
      firstPage.posts.map(post => post.id),
      [...days]
        .reverse()
        .slice(0, 10)
        .flatMap(day => byDay.get(day) ?? []),
    );
    assert.equal(firstPage.posts.length, 11);
    assert.ok(firstPage.nextCursor);
    const secondPage = await groupedFeed(firstPage.nextCursor ?? undefined);
    assert.deepEqual(
      secondPage.posts.map(post => post.id),
      [...(byDay.get("2026-02-01") ?? []), otherPost.id],
    );
    assert.equal(secondPage.nextCursor, null);
  } finally {
    const postIds = (
      await db.communityPost.findMany({
        where: { resortId },
        select: { id: true },
      })
    ).map(row => row.id);
    await db.communityReport.deleteMany({
      where: { targetKind: "POST", targetId: { in: postIds } },
    });
    await db.skiResort.deleteMany({ where: { id: resortId } });
    await db.user.deleteMany({ where: { id: { in: [owner, other, admin] } } });
    await api.disconnectPrisma();
  }
});
