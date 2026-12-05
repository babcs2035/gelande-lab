import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const available = spawnSync("docker", ["compose", "version"]).status === 0;
const required = {
  AUTH_SECRET: "test-auth-secret",
  AUTH_URL: "https://example.test",
  GOOGLE_CLIENT_ID: "test-client",
  GOOGLE_CLIENT_SECRET: "test-client-secret",
  ADMIN_EMAILS: "admin@example.test",
  POSTGRES_PASSWORD: "test-db-password",
  PRODUCTION_DATABASE_URL: "postgresql://test:test-db-password@db:5432/test",
  POSTGRES_VOLUME: "already-existing-data",
  RUSUTSU_MAP_SW_OVERRIDE: "/private/state/map-sw.js",
  API_BASE_URL: "https://example.test/rusutsu",
  API_BEARER_TOKEN: "a".repeat(64),
};

function config(env: Partial<NodeJS.ProcessEnv>, json = false) {
  return spawnSync(
    "docker",
    [
      "compose",
      "--env-file",
      "/dev/null",
      "-f",
      "docker-compose.production.yml",
      "--profile",
      "crawlers",
      "config",
      ...(json ? ["--format", "json"] : ["--quiet"]),
    ],
    { env: { ...process.env, ...required, ...env }, encoding: "utf8" },
  );
}

test("production Compose isolates tokens and waits for DB/API health", {
  skip: !available && process.env.CI !== "true",
}, () => {
  const result = config({ CRAWL_LATEST_CRON: "" }, true);
  assert.equal(result.status, 0, result.stderr);
  const compose = JSON.parse(result.stdout);
  const { app, "crawl-latest-scheduler": worker } = compose.services;
  assert.equal(app.environment.API_BASE_URL, undefined);
  assert.equal(compose.volumes.postgres_data.external, true);
  assert.equal(compose.volumes.postgres_data.name, "already-existing-data");
  assert.equal(worker.environment.DATABASE_URL, undefined);
  assert.equal(worker.environment.API_BEARER_TOKEN, required.API_BEARER_TOKEN);
  assert.equal(worker.depends_on.app.condition, "service_healthy");
  assert.equal(worker.environment.CRAWL_LATEST_CRON, "0 */3 * * *");
  assert.equal(worker.environment.TZ, "Asia/Tokyo");
  assert.equal(worker.restart, "unless-stopped");
  assert.equal(app.depends_on.db.condition, "service_healthy");
  assert.deepEqual(worker.profiles, ["crawlers"]);
  assert.deepEqual(Object.keys(compose.volumes).sort(), [
    "crawler_artifacts",
    "crawler_worker_artifacts",
    "postgres_data",
    "share_images",
  ]);
  assert.equal(app.environment.SHARE_IMAGE_CACHE_ROOT, "/app/var/share-images");
  assert.ok(
    app.volumes.some(
      (volume: {
        source: string;
        target: string;
        read_only: boolean;
        bind?: { create_host_path: boolean };
      }) =>
        volume.source === "/private/state/map-sw.js" &&
        volume.target === "/app/public/map-sw.js" &&
        volume.read_only &&
        volume.bind?.create_host_path === false,
    ),
  );
  assert.ok(
    app.volumes.some(
      (volume: { source: string; target: string }) =>
        volume.source === "share_images" &&
        volume.target === "/app/var/share-images",
    ),
  );
});

test("production Compose uses the new image and container names with the existing DB alias", {
  skip: !available && process.env.CI !== "true",
}, () => {
  const result = config({ APP_IMAGE: "" }, true);
  assert.equal(result.status, 0, result.stderr);
  const {
    services: { app, db, "crawl-latest-scheduler": worker },
  } = JSON.parse(result.stdout);
  assert.equal(app.image, "ghcr.io/babcs2035/gelande-lab:latest");
  assert.equal(worker.image, app.image);
  assert.equal(app.container_name, "gelande-lab-app");
  assert.equal(db.container_name, "gelande-lab-db");
  assert.equal(worker.container_name, "gelande-lab-crawl-latest-scheduler");
  assert.ok(db.networks.default.aliases.includes("rusutsu-db"));
});

for (const key of Object.keys(required)) {
  test(`production Compose rejects missing ${key}`, {
    skip: !available && process.env.CI !== "true",
  }, () => {
    assert.notEqual(config({ [key]: "" }).status, 0);
  });
}

test("Compose serializes literal dollars without substituting their contents", {
  skip: !available && process.env.CI !== "true",
}, () => {
  // biome-ignore lint/suspicious/noTemplateCurlyInString: Verify literal Compose interpolation characters in credentials.
  const secret = "literal-$UNSET-${UNSET}-$$-quotes'\"-backslash\\";
  const result = config(
    { AUTH_SECRET: secret, POSTGRES_PASSWORD: secret },
    true,
  );
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  // `config` emits a reusable Compose document and therefore doubles dollars.
  // The disposable Docker integration test checks the actual container value.
  const serialized = secret.replaceAll("$", () => "$$");
  assert.equal(parsed.services.app.environment.AUTH_SECRET, serialized);
  assert.equal(parsed.services.db.environment.POSTGRES_PASSWORD, serialized);
});
