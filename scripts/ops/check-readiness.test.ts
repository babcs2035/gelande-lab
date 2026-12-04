/** 配備時の疎通確認が URL とビルド済みのパスを使うことを検証する． */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

test("readiness probes the public root and the built app under its own path", async () => {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url ?? "");
    response.end("ready");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const root = path.resolve("src/private/data/resorts-temporary/tmp");
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(path.join(root, "readiness-test-"));
  try {
    await mkdir(path.join(directory, ".next"));
    await writeFile(
      path.join(directory, ".next/routes-manifest.json"),
      JSON.stringify({ basePath: "/build-prefix" }),
    );
    const run = promisify(execFile);
    const script = path.resolve("scripts/ops/check-readiness.ts");
    const options = {
      cwd: directory,
      env: { ...process.env, PORT: String(address.port) },
    };
    await run(process.execPath, [script], options);
    await run(
      process.execPath,
      [script, `http://127.0.0.1:${address.port}/`],
      options,
    );
    assert.deepEqual(requests, [
      "/build-prefix/api/ready",
      "/build-prefix",
      "/api/ready",
      "/",
    ]);
  } finally {
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
});
