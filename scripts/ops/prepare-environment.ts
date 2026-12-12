import { chmodSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  communityKeys,
  loginKeys,
  newsWatchKeys,
  type ProductionSettings,
  tokenKeys,
  validateSettings,
} from "./production-settings.ts";

type Container = {
  Config?: {
    Env?: string[];
    Image?: string;
    Labels?: Record<string, string>;
  };
  Mounts?: Array<{ Destination?: string; Type?: string; Name?: string }>;
  HostConfig?: { PortBindings?: Record<string, Array<{ HostPort: string }>> };
};

/** Reads a container's environment array into a key-value map. */
function environment(container: Container): Record<string, string> {
  return Object.fromEntries(
    (container.Config?.Env ?? []).map(entry => {
      const index = entry.indexOf("=");
      return [entry.slice(0, index), entry.slice(index + 1)];
    }),
  );
}

/** Rebuilds deployment settings while preserving the existing DB identity. */
export function prepareEnvironment(
  containers: Container[],
  settings: ProductionSettings,
): Record<string, string> {
  const [db, app] = containers;
  if (!db || !app)
    throw new Error("Both existing DB and app containers are required.");
  const project = db.Config?.Labels?.["com.docker.compose.project"];
  const appService = settings.PRODUCTION_API_BASE_URL ? "app-sta" : "app";
  if (
    typeof project !== "string" ||
    !/^[a-z0-9][a-z0-9_-]*$/.test(project ?? "") ||
    app.Config?.Labels?.["com.docker.compose.project"] !== project ||
    db.Config?.Labels?.["com.docker.compose.service"] !== "db" ||
    app.Config?.Labels?.["com.docker.compose.service"] !== appService
  ) {
    throw new Error(
      "Existing DB/app Compose identities do not match; no new DB will be created.",
    );
  }
  const mounts = (db.Mounts ?? []).filter(
    mount => mount.Destination === "/var/lib/postgresql/data",
  );
  if (mounts.length !== 1 || mounts[0].Type !== "volume" || !mounts[0].Name) {
    throw new Error("Cannot identify the existing PostgreSQL named volume.");
  }
  const dbEnv = environment(db);
  const appEnv = environment(app);
  if (dbEnv.PGDATA && dbEnv.PGDATA !== "/var/lib/postgresql/data")
    throw new Error("Custom PGDATA needs a separate migration review.");
  if (!/^postgres:16(?:[.-]|$)/.test(db.Config.Image ?? "")) {
    throw new Error(
      "This deployment requires the existing PostgreSQL 16 container.",
    );
  }
  for (const key of ["POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB"]) {
    if (!dbEnv[key])
      throw new Error(
        `Cannot recover existing ${key}; no new credentials will be generated.`,
      );
  }
  let databaseUrl: URL;
  try {
    databaseUrl = new URL(appEnv.DATABASE_URL);
    if (
      !["postgresql:", "postgres:"].includes(databaseUrl.protocol) ||
      !["db", "gelande-lab-db", "rusutsu-db"].includes(databaseUrl.hostname) ||
      (databaseUrl.port && databaseUrl.port !== "5432") ||
      decodeURIComponent(databaseUrl.username) !== dbEnv.POSTGRES_USER ||
      decodeURIComponent(databaseUrl.password) !== dbEnv.POSTGRES_PASSWORD ||
      decodeURIComponent(databaseUrl.pathname.slice(1)) !== dbEnv.POSTGRES_DB
    )
      throw new Error();
  } catch {
    throw new Error(
      "Existing app/DB credentials do not match; review the connection without resetting the DB.",
    );
  }
  return applyDeploymentSettings(
    {
      COMPOSE_PROJECT_NAME: project,
      POSTGRES_VOLUME: mounts[0].Name,
      POSTGRES_USER: dbEnv.POSTGRES_USER,
      POSTGRES_PASSWORD: dbEnv.POSTGRES_PASSWORD,
      POSTGRES_DB: dbEnv.POSTGRES_DB,
      PRODUCTION_DATABASE_URL: appEnv.DATABASE_URL,
      APP_PORT: settings.APP_PORT || publishedPort(app, "3000/tcp"),
      DB_PORT: publishedPort(db, "5432/tcp"),
    },
    appEnv,
    settings,
  );
}

/** Merge environment-specific settings into the existing database identity. */
function applyDeploymentSettings(
  baseline: Record<string, string>,
  appEnv: Record<string, string>,
  settings: ProductionSettings,
): Record<string, string> {
  const productionUrl = settings.PRODUCTION_API_BASE_URL;
  const updates = validateSettings(
    productionUrl
      ? {
          APP_PORT: settings.APP_PORT,
          API_BASE_URL: settings.API_BASE_URL,
          API_BEARER_TOKEN: appEnv.API_BEARER_TOKEN,
        }
      : settings,
  );
  const baseUrl = updates.API_BASE_URL;
  if (
    productionUrl &&
    new URL(baseUrl).origin === new URL(productionUrl).origin
  )
    throw new Error("The staging app must use a different public origin.");
  const result: Record<string, string> = {
    ...baseline,
    APP_PORT: updates.APP_PORT || baseline.APP_PORT,
    AUTH_URL: new URL(baseUrl).origin,
    AUTH_TRUST_HOST: appEnv.AUTH_TRUST_HOST || "true",
    API_BASE_URL: baseUrl,
  };
  for (const key of loginKeys) {
    if (!updates[key] && !appEnv[key])
      throw new Error(
        `Set GitHub Secret ${key}; the existing app does not have this login setting.`,
      );
    result[key] = updates[key] || appEnv[key];
  }
  for (const key of tokenKeys) {
    result[key] =
      updates[key] ||
      (key === "CRAWLER_API_TOKEN" ? appEnv.CRAWLER_API_TOKEN : "") ||
      "";
  }
  for (const key of [...communityKeys, ...newsWatchKeys])
    result[key] = updates[key] || appEnv[key] || "";
  for (const [key, fallback] of Object.entries({
    CRAWLER_ARTIFACT_RETENTION_DAYS: "30",
  }))
    result[key] = appEnv[key] || fallback;
  return result;
}

/** Restore settings saved by a previously successful deployment. */
function restoreSavedEnvironment(
  input: string,
  settings: ProductionSettings,
): Record<string, string> {
  const saved = Object.fromEntries(
    input
      .split("\0")
      .filter(Boolean)
      .map(entry => {
        const separator = entry.indexOf("=");
        if (separator < 1)
          throw new Error("Invalid saved deployment settings.");
        return [entry.slice(0, separator), entry.slice(separator + 1)];
      }),
  );
  const keys = [
    "COMPOSE_PROJECT_NAME",
    "POSTGRES_VOLUME",
    "POSTGRES_USER",
    "POSTGRES_PASSWORD",
    "POSTGRES_DB",
    "PRODUCTION_DATABASE_URL",
    "APP_PORT",
    "DB_PORT",
  ];
  if (keys.some(key => !saved[key]))
    throw new Error("Saved database or port settings are missing.");
  return applyDeploymentSettings(
    Object.fromEntries(keys.map(key => [key, saved[key]])),
    saved,
    settings,
  );
}

/** Finds the existing published host port for a container port. */
function publishedPort(container: Container, port: string): string {
  const bindings = container.HostConfig?.PortBindings?.[port];
  if (!bindings?.length || !/^\d+$/.test(bindings[0].HostPort)) {
    throw new Error(
      "Cannot recover the existing published application/database port.",
    );
  }
  return bindings[0].HostPort;
}

/** Serializes values as safely quoted shell exports. */
export function shellEnvironment(values: Record<string, string>): string {
  return Object.entries(values)
    .map(([key, value]) => {
      if (
        !/^[A-Z][A-Z0-9_]*$/.test(key) ||
        typeof value !== "string" ||
        /[\0\r\n]/.test(value)
      ) {
        throw new Error(
          "Invalid production environment value; values are hidden.",
        );
      }
      return `export ${key}='${value.replaceAll("'", "'\\''")}'\n`;
    })
    .join("");
}

/** Converts private Docker metadata and validated settings into a mode-0600 file. */
async function main() {
  try {
    let input = "";
    for await (const chunk of process.stdin) input += chunk;
    let settings: ProductionSettings;
    try {
      settings = JSON.parse(
        Buffer.from(
          process.env.RUSUTSU_SETTINGS_B64 || "",
          "base64",
        ).toString(),
      );
    } catch {
      throw new Error(
        "Cannot read private deployment settings or container metadata.",
      );
    }
    const values =
      process.argv[2] === "--saved-runtime"
        ? restoreSavedEnvironment(input, settings)
        : prepareEnvironment(JSON.parse(input), settings);
    const target = path.join(
      (process.argv[2] === "--saved-runtime"
        ? process.argv[3]
        : process.argv[2]) || "/operations",
      "pending.env.sh",
    );
    const temporary = `${target}.tmp`;
    writeFileSync(temporary, shellEnvironment(values), { mode: 0o600 });
    chmodSync(temporary, 0o600);
    renameSync(temporary, target);
    console.log(
      "Existing database, volume, ports and login settings preserved; API settings prepared.",
    );
  } catch (error) {
    console.error(
      error instanceof Error
        ? error.message
        : "Environment preparation failed.",
    );
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  void main();
