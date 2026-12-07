// 停止・再開を別プロセスから操作しても，cron の有効化状態を読み戻せることを確かめる．
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { testArtifactPath } from "../testArtifacts";

test("the crawler remembers its first activation after pausing again", async t => {
  const root = testArtifactPath("crawler-cli-tests");
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(path.join(root, "runtime-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const run = (command: string) =>
    spawnSync(
      process.execPath,
      ["--import", "tsx", "scripts/crawler/cli.ts", command],
      {
        env: { ...process.env, CRAWLER_RUNTIME_ROOT: directory },
        encoding: "utf8",
      },
    );
  assert.equal(run("activated").status, 1);
  assert.equal(run("resume").status, 0);
  assert.equal(run("pause").status, 0);
  const activated = run("activated");
  assert.equal(activated.status, 0, activated.stderr);
  assert.match(run("status").stdout, /scheduler=PAUSED/u);
});
