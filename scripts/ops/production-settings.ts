import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const tokenKeys = ["API_BEARER_TOKEN", "CRAWLER_API_TOKEN"];
export const loginKeys = [
  "AUTH_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "ADMIN_EMAILS",
];
export const communityKeys = [
  "OPENAI_API_KEY",
  "COMMUNITY_MODERATION_URL",
  "COMMUNITY_MODERATION_TOKEN",
  "COMMUNITY_MODERATION_MODEL",
  "CONTRIBUTION_TRUST_PROXY",
];

/** 一言ニュースの見回りが公式SNS（Instagram・Facebook・Threads）の投稿を取るための設定（任意。無いSNSは取りに行かない） */
export const newsWatchKeys = [
  "INSTAGRAM_GRAPH_USER_ID",
  "INSTAGRAM_GRAPH_TOKEN",
  "INSTAGRAM_GRAPH_CALLS_PER_HOUR",
  "FACEBOOK_GRAPH_TOKEN",
  "FACEBOOK_GRAPH_CALLS_PER_HOUR",
  "THREADS_GRAPH_TOKEN",
  "THREADS_GRAPH_CALLS_PER_HOUR",
];

export type ProductionSettings = Record<string, string | undefined>;
const MAX_TCP_PORT = 65_535;

/** Validates deploy secrets and returns only supported production settings. */
export function validateSettings(
  settings: ProductionSettings,
): Record<string, string> {
  if (!/^[a-fA-F0-9]{64}$/.test(settings.API_BEARER_TOKEN ?? "")) {
    throw new Error(
      "GitHub Secret API_BEARER_TOKEN must contain 64 hexadecimal characters.",
    );
  }
  if (
    settings.CRAWLER_API_TOKEN &&
    !/^[a-fA-F0-9]{64}$/.test(settings.CRAWLER_API_TOKEN)
  ) {
    throw new Error(
      "GitHub Secret CRAWLER_API_TOKEN must contain 64 hexadecimal characters.",
    );
  }
  if (!settings.API_BASE_URL) {
    throw new Error("The deployment API base URL is required.");
  }
  return {
    ...Object.fromEntries(
      [...tokenKeys, ...loginKeys, ...communityKeys, ...newsWatchKeys].map(
        key => [key, settings[key] || ""],
      ),
    ),
    API_BASE_URL: publicUrl(settings.API_BASE_URL),
    APP_PORT: validateAppPort(settings.APP_PORT),
    // The crawler token is optional during the staged deployment cutover.
    CRAWLER_API_TOKEN: settings.CRAWLER_API_TOKEN || "",
  };
}

/** Compose に渡すアプリの公開ポートを検証する． */
function validateAppPort(value = ""): string {
  if (
    value &&
    (!/^[1-9]\d{0,4}$/.test(value) || Number(value) > MAX_TCP_PORT)
  ) {
    throw new Error("PRO_PORT or STA_PORT must be an integer from 1 to 65535.");
  }
  return value;
}

/** 本番の公開 URL を HTTPS に制限し，設定したパスを保つ． */
function publicUrl(value: string): string {
  let url: URL;
  const invalidUrl =
    "API_BASE_URL must be an HTTPS URL without credentials, a query, or a fragment.";
  try {
    url = new URL(value);
  } catch {
    throw new Error(invalidUrl);
  }
  if (
    url.protocol !== "https:" ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(invalidUrl);
  }
  return `${url.origin}${url.pathname.replace(/\/+$/u, "")}`;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    // Secrets enter through env, never through interpolation into shell code.
    const settings =
      process.argv[2] === "--keep-app-settings"
        ? {
            APP_PORT: validateAppPort(process.env.APP_PORT),
            API_BASE_URL: publicUrl(process.env.API_BASE_URL ?? ""),
            PRODUCTION_API_BASE_URL: publicUrl(
              process.env.PRODUCTION_API_BASE_URL ?? "",
            ),
          }
        : validateSettings(process.env);
    const encoded = Buffer.from(JSON.stringify(settings)).toString("base64");
    if (!process.env.GITHUB_ENV) throw new Error("GITHUB_ENV is required.");
    console.log(`::add-mask::${encoded}`);
    appendFileSync(process.env.GITHUB_ENV, `RUSUTSU_SETTINGS_B64=${encoded}\n`);
    console.log("Production settings validated; secret values are hidden.");
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Production settings failed.",
    );
    process.exitCode = 1;
  }
}
