import type { NextConfig } from "next";
import { APP_ORIGIN } from "./src/shared/utils/appOrigin";
import { BASE_PATH } from "./src/shared/utils/basePath";
import { COURSE_IMAGE_HOSTS } from "./src/shared/utils/externalImage";

// 共有URL・サーバーアクションの許可オリジンに使うホスト名（例: ktak.dev）。
const APP_ORIGIN_HOST = new URL(APP_ORIGIN).hostname;

// Report-Only CSP: 地図タイル・天気 iframe・写真・OAuth・Google Fonts を許可し、
// 違反を /api/csp-report に集めてから強制（enforce）へ切り替える。
// 'unsafe-inline' は Next.js の RSC インラインスクリプト／スタイルのため必須。
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  // googletagmanager.com は GA4 のスクリプト(script-src)・データ収集(connect-src)と
  // 併せて、sendBeacon 非対応環境のフォールバック画像ピクセル(img)も許可する。
  "img-src 'self' data: blob: https://www.googletagmanager.com https://tile.openstreetmap.org https://tile.googleapis.com https://cyberjapandata.gsi.go.jp https://cyberjapandata2.gsi.go.jp",
  "font-src 'self' https://fonts.gstatic.com",
  "connect-src 'self' https://tile.openstreetmap.org https://tile.googleapis.com https://cyberjapandata.gsi.go.jp https://cyberjapandata2.gsi.go.jp https://www.google-analytics.com https://*.google-analytics.com",
  "frame-src 'self' https://www.youtube-nocookie.com https://ja.snow-forecast.com",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  `report-uri ${BASE_PATH}/api/csp-report`,
].join("; ");

const distDir = process.env.RUSUTSU_DIST_DIR || ".next";
const nextConfig: NextConfig = {
  // Allows an isolated QA server alongside the developer's existing server.
  distDir,
  typescript: {
    // next-env.d.ts is shared, so each check reads only its own route types.
    tsconfigPath: distDir === ".next-qa" ? "tsconfig.qa.json" : "tsconfig.json",
  },
  // 空（ルート）の場合は basePath を設定しない。
  basePath: BASE_PATH || undefined,
  async headers() {
    return [
      {
        // 全ルートに適用するセキュリティヘッダー。位置取得（geolocation）は
        // 本人の現在地表示に必要なので self 許可を維持する。
        source: "/:path*",
        headers: [
          {
            key:
              process.env.NODE_ENV === "production" &&
              process.env.RUSUTSU_CSP_ENFORCE === "true"
                ? "Content-Security-Policy"
                : "Content-Security-Policy-Report-Only",
            value: CSP,
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Permissions-Policy",
            value: "geolocation=(self)",
          },
        ],
      },
      {
        source: "/admin/:path*",
        headers: [{ key: "X-Frame-Options", value: "DENY" }],
      },
      {
        source: "/admin/crawl/artifacts/:artifactId/preview",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
      {
        source: "/map-sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          { key: "Service-Worker-Allowed", value: BASE_PATH || "/" },
        ],
      },
    ];
  },
  devIndicators: {
    position: "bottom-right",
  },
  allowedDevOrigins: ["10.100.160.132", "*.trycloudflare.com", "192.168.10.25"],
  output: "standalone",
  adapterPath: require.resolve("./scripts/standaloneTraceAdapter.ts"),
  outputFileTracingIncludes: {
    "/api/share-image": [
      // Playwright resolves its browser metadata dynamically at runtime.
      "node_modules/playwright-core/browsers.json",
      "node_modules/.pnpm/playwright-core@*/node_modules/playwright-core/browsers.json",
    ],
  },
  outputFileTracingExcludes: {
    // Cover named trace entries such as next-server as well as URL routes.
    "**": [
      "**/.env*",
      "**/backups/**/*",
      "**/resorts-temporary/tmp/**/*",
      "**/resorts-temporary/logs/**/*",
      "**/resorts-temporary/crawl_latest_dom/**/*",
    ],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "64mb",
      allowedOrigins:
        process.env.NODE_ENV === "development"
          ? [APP_ORIGIN_HOST, "*.trycloudflare.com"]
          : [APP_ORIGIN_HOST],
    },
  },
  serverExternalPackages: [
    "heic-decode",
    "@prisma/client",
    "@prisma/config",
    "playwright",
    "pg",
    "node-cron",
    "@prisma/adapter-pg",
    "dotenv",
  ],
  images: {
    // 認可が必要な画像 API の応答を公開の最適化キャッシュへ入れない．
    localPatterns: [
      { pathname: `${BASE_PATH}/social/**`, search: "" },
      { pathname: `${BASE_PATH}/_next/static/media/**`, search: "" },
    ],
    // 許可済み外部サイトの SVG も最適化エンドポイントを経由させる．
    dangerouslyAllowSVG: true,
    contentSecurityPolicy: "default-src 'none'; sandbox",
    contentDispositionType: "attachment",
    remotePatterns: [
      ...COURSE_IMAGE_HOSTS.map(origin => {
        const url = new URL(origin);
        return {
          protocol:
            url.protocol === "http:" ? ("http" as const) : ("https" as const),
          hostname: url.hostname,
          port: "",
        };
      }),
      {
        protocol: "https",
        hostname: "*.googleusercontent.com",
        port: "",
      },
    ],
  },
};

export default nextConfig;
