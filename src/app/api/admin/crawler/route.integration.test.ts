// 専用クローラーの権限と，遅延した保存要求に対する保護を検証する．
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { deriveCrawlerApiToken } from "@/lib/internalDataApiToken";
import { testArtifactPath } from "../../../../../scripts/testArtifacts";
import { readTestDatabaseUrl } from "../../../../../scripts/testDatabase";

const databaseUrl = readTestDatabaseUrl();
const HEADER = { "Content-Type": "application/json" };
const API_URL = "https://example.test/api/admin/crawler";
const TEST_API_TOKEN = "ephemeral-crawler-route-test";
const CRAWLER_HEADER = {
  ...HEADER,
  Authorization: `Bearer ${deriveCrawlerApiToken(TEST_API_TOKEN)}`,
};

test("crawler route authenticates the scoped token and keeps newer observations", {
  skip: !databaseUrl,
}, async t => {
  process.env.DATABASE_URL = databaseUrl;
  const previousToken = process.env.API_BEARER_TOKEN;
  const previousCrawlerToken = process.env.CRAWLER_API_TOKEN;
  process.env.API_BEARER_TOKEN = TEST_API_TOKEN;
  delete process.env.CRAWLER_API_TOKEN;
  t.after(() => {
    if (previousToken === undefined) delete process.env.API_BEARER_TOKEN;
    else process.env.API_BEARER_TOKEN = previousToken;
    if (previousCrawlerToken === undefined)
      delete process.env.CRAWLER_API_TOKEN;
    else process.env.CRAWLER_API_TOKEN = previousCrawlerToken;
  });

  const directory = testArtifactPath("crawler-route-integration");
  await mkdir(directory, { recursive: true });
  const output = path.join(directory, "crawler-route.mjs");
  await build({
    stdin: {
      contents: `
        export { GET, POST } from '@/app/api/admin/crawler/route';
        export { prisma, disconnectPrisma } from '@/lib/prisma';
        export { requireInternalApiRequest } from '@/server/internalApiHttp';
      `,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    outfile: output,
    platform: "node",
    format: "esm",
    bundle: true,
    packages: "external",
    plugins: [
      {
        name: "server-only-test",
        setup(builder) {
          builder.onResolve({ filter: /^server-only$/ }, () => ({
            path: "server-only",
            namespace: "server-only-test",
          }));
          builder.onLoad(
            { filter: /.*/, namespace: "server-only-test" },
            () => ({ contents: "export {};" }),
          );
        },
      },
    ],
  });
  const { GET, POST, prisma, disconnectPrisma, requireInternalApiRequest } =
    await import(pathToFileURL(output).href);
  const readiness = `${API_URL}?dataset=readiness`;
  const firstSlot = "2026-01-01T00:00:00.000Z";
  const newerSlot = "2026-01-02T00:00:00.000Z";
  const amedasType = "amds_snowd";
  const marker = "crawler-write/legacy-result/amedas";
  t.after(async () => {
    await prisma.amedasData.deleteMany({ where: { type: amedasType } });
    await prisma.crawlLog.deleteMany({ where: { crawlerName: marker } });
    await disconnectPrisma();
  });

  await t.test(
    "the token is valid for crawler readiness only where the scope is enabled",
    async () => {
      const request = new Request(readiness, { headers: CRAWLER_HEADER });
      assert.equal((await GET(new Request(readiness))).status, 401);
      assert.equal(requireInternalApiRequest(request)?.status, 401);
      const response = await GET(request);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { ready: true });
    },
  );

  await t.test(
    "a delayed request does not replace observations from a newer slot",
    async () => {
      const postSnapshot = (slot: string, value: number) =>
        POST(
          new Request(API_URL, {
            method: "POST",
            headers: CRAWLER_HEADER,
            body: JSON.stringify({
              operation: "legacy-result",
              job: "amedas",
              slot,
              startedAt: slot,
              part: 0,
              totalParts: 1,
              verifiedTypes: [amedasType],
              results: [
                {
                  code: 12345,
                  latitude: 43,
                  longitude: 141,
                  type: amedasType,
                  value,
                  fetchedAt: slot,
                },
              ],
            }),
          }),
        );
      assert.equal((await postSnapshot(newerSlot, 50)).status, 200);
      const older = await postSnapshot(firstSlot, 10);
      assert.equal(older.status, 200);
      assert.equal((await older.json()).skipped, true);
      assert.equal(
        (
          await prisma.amedasData.findFirstOrThrow({
            where: { type: amedasType },
          })
        ).value,
        50,
      );
    },
  );
});
