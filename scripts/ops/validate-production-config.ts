import { validateSettings } from "./production-settings.ts";

try {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const config = JSON.parse(input);
  const app = config.services.app.environment;
  const settings = validateSettings({
    ...app,
    API_BASE_URL: app.PUBLIC_READINESS_URL,
  });
  if (
    app.API_BASE_URL ||
    app.AUTH_URL !== new URL(settings.API_BASE_URL).origin
  ) {
    throw new Error(
      "Canonical app must use the local DB and AUTH_URL must be the public HTTPS origin.",
    );
  }
  if (
    !config.volumes.postgres_data.external ||
    !config.volumes.postgres_data.name
  ) {
    throw new Error(
      "Production must reuse an explicitly identified external PostgreSQL volume.",
    );
  }
} catch {
  console.error(
    "Invalid production Compose configuration; credential values are hidden.",
  );
  process.exitCode = 1;
}
