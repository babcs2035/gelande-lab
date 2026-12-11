import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

for (const shell of ["bash", "zsh"]) {
  const available = spawnSync(shell, ["-c", "exit 0"]).status === 0;
  for (const workflow of ["ci-cd"]) {
    test(`${workflow}: deployment paths work in ${shell}`, {
      skip: !available && (shell !== "bash" || process.env.CI !== "true"),
    }, () => {
      const root = mkdtempSync(path.join(os.tmpdir(), "rusutsu-target-"));
      try {
        const target = path.join(root, "deployment files");
        mkdirSync(path.join(target, "scripts/ops"), { recursive: true });
        for (const file of [
          "docker-compose.production.yml",
          "scripts/ops/deploy.sh",
        ])
          writeFileSync(path.join(target, file), "fixture\n");

        const yaml = readFileSync(`.github/workflows/${workflow}.yml`, "utf8");
        const script = yaml
          .split("- name: Deploy via SSH")[1]
          ?.split("- name:")[0]
          ?.split("          script: |\n")[1];
        assert.ok(script);
        // Execute the actual workflow preflight, stopping before Docker or DB work.
        const preflight = script
          .split(/ {12}(?:printf '%s'|if \[ "\$TEST_RESTORE" = true \])/)[0]
          .replace(/^ {12}/gm, "");
        const run = (value: string, code = preflight) =>
          spawnSync(shell, ["-c", `${code}\npwd -P`], {
            cwd: root,
            env: { ...process.env, DEPLOY_TARGET: value },
            encoding: "utf8",
          });
        const relativeToHome = path.relative(os.homedir(), target);
        for (const value of [
          target,
          "./deployment files",
          `~/${relativeToHome}`,
          `$HOME/${relativeToHome}`,
          `\${HOME}/${relativeToHome}`,
        ]) {
          const result = run(value);
          assert.equal(result.status, 0, result.stderr);
          assert.equal(result.stdout.trim(), realpathSync(target));
        }

        // Reproduce the failure in the previous workflow using the same directory.
        assert.notEqual(
          run(`~/${relativeToHome}`, 'set -eu\ncd "$DEPLOY_TARGET"').status,
          0,
        );
        for (const value of ["", `${root}/missing`, "$(touch injected)"]) {
          const result = run(value);
          assert.notEqual(result.status, 0);
          assert.match(result.stderr, /DEPLOY_TARGET/);
          assert.equal(result.stdout, "");
        }
        assert.equal(existsSync(path.join(root, "injected")), false);
        const incomplete = run(root);
        assert.notEqual(incomplete.status, 0);
        assert.match(incomplete.stderr, /missing/);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }
}

for (const shell of ["bash", "zsh"]) {
  const crawlerShellAvailable = spawnSync(shell, ["-c", "exit 0"]).status === 0;
  test(`the crawler host preflight works in ${shell}`, {
    skip:
      !crawlerShellAvailable && (shell !== "bash" || process.env.CI !== "true"),
  }, () => {
    const workflow = readFileSync(".github/workflows/ci-cd.yml", "utf8");
    const script = workflow
      .split("- name: Deploy crawler image via SSH")[1]
      ?.split("          script: |\n")[1];
    assert.ok(script);
    // Execute the preflight up to the first Docker call under the deploy
    // host's login shell (zsh on the crawler host), so zsh-specific
    // variables and constructs are caught here.
    const preflight = script
      .split("            printf '%s' \"$GHCR_DEPLOY_TOKEN\" | docker login")[0]
      .replace(/^ {12}/gm, "");
    const run = (target: string) =>
      spawnSync(shell, ["-c", preflight], {
        env: { ...process.env, CRAWLER_DEPLOY_TARGET: target },
        encoding: "utf8",
      });
    assert.equal(run(process.cwd()).status, 0);
    assert.notEqual(run("scripts").status, 0);
    assert.notEqual(
      run(path.join(process.cwd(), "missing-deployment-directory")).status,
      0,
    );
  });
}

test("CI/CD sends app deployments and readiness checks to the branch's environment", () => {
  const workflow = readFileSync(".github/workflows/ci-cd.yml", "utf8");
  assert.match(
    workflow,
    /APP_DEPLOY_HOST: \$\{\{ secrets\[github\.ref_name == 'staging' && 'DEPLOY_STA_HOST' \|\| 'DEPLOY_HOST'\] \}\}/u,
  );
  assert.match(
    workflow,
    /API_BASE_URL: \$\{\{ vars\[github\.ref_name == 'staging' && 'DEPLOY_STA_API_BASE_URL' \|\| 'API_BASE_URL'\] \}\}/u,
  );
  assert.match(
    workflow,
    /DEPLOY_TARGET: .*'DEPLOY_STA_TARGET' \|\| 'DEPLOY_TARGET'/u,
  );
  assert.match(workflow, /APP_PORT: .*'STA_PORT' \|\| 'PORT'/u);
  const deploy = workflow.split("  deploy:")[1];
  assert.equal(
    deploy.match(/host: \$\{\{ env\.APP_DEPLOY_HOST \}\}/gu)?.length,
    3,
  );
  const crawlerDeploy = deploy.split(
    "- name: Derive crawler-scoped API token",
  )[1];
  assert.equal(
    crawlerDeploy.match(
      /if: github\.ref == 'refs\/heads\/main' && inputs\.rollback_image_sha == ''/gu,
    )?.length,
    3,
  );
});

test("CI/CD prunes all unused Docker images after a successful deployment", () => {
  const workflow = readFileSync(".github/workflows/ci-cd.yml", "utf8");
  const deploy = workflow.split("  deploy:")[1];
  assert.ok(deploy);
  const deployIdx = deploy.search("- name: Deploy via SSH");
  const pruneIdx = deploy.search("- name: Prune Docker images");
  // The prune step must run after the deploy step in the deploy job.
  assert.ok(deployIdx >= 0 && pruneIdx > deployIdx);
  const prune = deploy.slice(pruneIdx);
  assert.match(
    prune,
    /script: \|\n {12}set -eu\n {12}docker image prune -a -f\n/u,
  );
  // The earlier elaborate cleanup (image-cleanup-notification job,
  // image-cleanup-outcome output, continue-on-error) was intentionally
  // removed: deploy.sh re-pulls the target image from GHCR before a
  // rollback, so pruning all unreferenced images is safe.
  assert.doesNotMatch(workflow, /image-cleanup-notification:/u);
  assert.doesNotMatch(workflow, /image-cleanup-outcome/u);
});

test("CI/CD rollback deploys a recorded SHA without a build and ships the current worker override", () => {
  const workflow = readFileSync(".github/workflows/ci-cd.yml", "utf8");
  assert.match(
    workflow,
    /rollback_image_sha:[\s\S]*?type: string[\s\S]*?required: false/u,
  );
  assert.match(
    workflow,
    /needs\.build-and-push\.result == 'skipped'[\s\S]*?github\.ref == 'refs\/heads\/main'/u,
  );
  assert.match(
    workflow,
    /DEPLOY_IMAGE_TAG: \$\{\{ inputs\.rollback_image_sha \|\| github\.sha \}\}/u,
  );
  assert.match(workflow, /ROLLBACK_IMAGE_SHA/);
  assert.match(
    workflow,
    /source: "docker-compose\.production\.yml,scripts\/ops,public\/map-sw\.js"/u,
  );
});
