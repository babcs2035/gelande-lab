import { readFileSync } from "node:fs";

/** ローカルの確認には，実際にビルドされたアプリのベースパスを使う． */
function localReadinessUrl(): string {
  const routes: { basePath: string } = JSON.parse(
    readFileSync(".next/routes-manifest.json", "utf8"),
  );
  return `http://127.0.0.1:${process.env.PORT ?? "3000"}${routes.basePath}`;
}

try {
  const url = new URL(process.argv[2] ?? localReadinessUrl());
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ))
  )
    throw new Error("Invalid readiness destination.");
  const base = `${url.origin}${url.pathname.replace(/\/+$/u, "")}`;
  for (const suffix of ["/api/ready", ""]) {
    const response = await fetch(`${base}${suffix}`, {
      signal: AbortSignal.timeout(8_000),
      redirect: "error",
      cache: "no-store",
    });
    if (response.status !== 200) throw new Error("not ready");
    // Consume the streaming page as well: an early 200 alone is insufficient.
    await response.arrayBuffer();
  }
} catch {
  console.error("Rusutsu readiness check failed.");
  process.exit(1);
}
