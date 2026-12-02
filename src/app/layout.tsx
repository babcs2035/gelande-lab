import { GoogleAnalytics } from "@next/third-parties/google";
import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DayReportsModalProvider } from "@/features/community/DayReportsModal";
import { FeedModalProvider } from "@/features/community/FeedModal";
import { PhotosModalProvider } from "@/features/community/PhotosModal";
import { PostDetailModalProvider } from "@/features/community/PostDetailModal";
import { ProfileModalProvider } from "@/features/community/ProfileModal";
import { MAPLIBRE_WORKER_URL } from "@/features/map/maplibre/mapWorkerUrl";
import "./globals.css";
import { cn } from "@/lib/utils";
import { ExternalLinksInNewTab } from "@/shared/components/ExternalLinksInNewTab";
import { APP_ORIGIN } from "@/shared/utils/appOrigin";
import { BASE_PATH } from "@/shared/utils/basePath";
import { SITE_TITLE } from "@/shared/utils/resortPath";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#172554",
};

export const metadata: Metadata = {
  title: {
    default: SITE_TITLE,
    template: "%s | Rusutsu",
  },
  icons: {
    icon: `${BASE_PATH}/favicon.ico`,
    apple: `${BASE_PATH}/favicon.png`,
  },
  manifest: `${BASE_PATH}/manifest.json`,
  // Service Worker が HTML と同じ版の地図ワーカーを保存するために使う。
  other: { "rusutsu-map-worker": MAPLIBRE_WORKER_URL },
  description:
    "日本全国のスキー場情報を多元的なソースから集約・統合し，可視化するプラットフォーム．積雪・天気・コース情報を一目で見やすく．",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Rusutsu",
  },
  formatDetection: {
    telephone: false,
  },
  keywords: [
    "スキー",
    "スノーボード",
    "積雪情報",
    "天気予報",
    "スキー場",
    "日本のスキー場",
  ],
  openGraph: {
    title: "Rusutsu | 全国のスキー場情報・積雪予報・コース詳細を一元化",
    description:
      "日本全国のスキー場情報を多元的なソースから集約・統合し，可視化するプラットフォーム．積雪・天気・コース情報を一目で見やすく．",
    url: `${APP_ORIGIN}${BASE_PATH}`,
    siteName: "Rusutsu",
    images: [
      {
        url: `${APP_ORIGIN}${BASE_PATH}/ogp.webp`,
        width: 1200,
        height: 630,
        alt: "Rusutsu OGP Image",
      },
    ],
    locale: "ja_JP",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Rusutsu | 全国のスキー場情報・積雪予報・コース詳細を一元化",
    description:
      "日本全国のスキー場情報を多元的なソースから集約・統合し，可視化するプラットフォーム．積雪・天気・コース情報を一目で見やすく．",
    images: [`${APP_ORIGIN}${BASE_PATH}/ogp.webp`],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja" className="font-sans">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Barlow:wght@100..900&family=Murecho:wght@200..900&family=Zen+Kaku+Gothic+New:wght@300;400;500;700;900&display=swap"
        />
      </head>
      <body className={cn("font-body", "bg-[var(--bg-light)]")}>
        <TooltipProvider>
          <ProfileModalProvider>
            <DayReportsModalProvider>
              <PostDetailModalProvider>
                <FeedModalProvider>
                  <PhotosModalProvider>{children}</PhotosModalProvider>
                </FeedModalProvider>
              </PostDetailModalProvider>
            </DayReportsModalProvider>
          </ProfileModalProvider>
        </TooltipProvider>
        <ExternalLinksInNewTab />
        {/* ダイアログのオーバーレイ（z-999）より上に表示するため zIndex を上げる */}
        <Toaster position="bottom-center" style={{ zIndex: 1000 }} />
        <GoogleAnalytics gaId="G-YMEM5C2F4C" />
      </body>
    </html>
  );
}
