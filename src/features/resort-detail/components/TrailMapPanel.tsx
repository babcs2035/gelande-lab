"use client";

import Image from "next/image";
import { useState } from "react";
import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import type { TrailMapLinks } from "../utils/trailMapLinks";
import { isTrailMapPdf, trailMapProxyUrl } from "../utils/trailMapUrl";

/** 画像の取得に失敗した場合は，拡張子なしの PDF や中継 API のエラーを表示する． */
function TrailMapItem({ url }: { url: string }) {
  const [showDocument, setShowDocument] = useState(() => isTrailMapPdf(url));
  const src = trailMapProxyUrl(url);
  if (showDocument) {
    return (
      <iframe
        src={`${src}#toolbar=0&navpanes=0&view=Fit`}
        title="ゲレンデマップ"
        className="h-[400px] w-full border-0 bg-white"
      />
    );
  }
  return (
    // 文字を読める原寸のまま配信し，同じレスポンスをオフライン保存に使う．
    <Image
      src={src}
      alt="ゲレンデマップ"
      width={0}
      height={0}
      unoptimized
      onError={() => setShowDocument(true)}
      className="h-auto w-full"
    />
  );
}

/**
 * 公式のゲレンデマップ画像（またはPDF）と、その出典をそのまま見せるパネル。
 * スマホは地図の「ゲレンデマップ」タブの中身、PCは「ゲレンデ」タブの先頭に置く。
 */
export function TrailMapPanel({
  links,
  className,
}: {
  links: TrailMapLinks;
  className?: string;
}) {
  return (
    <div className={`flex flex-col ${className ?? ""}`}>
      <div className="bg-slate-100">
        {links.mapUrls.map(link => (
          <TrailMapItem key={link.url} url={link.url} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-slate-200 bg-white px-3 py-2 text-sm">
        {links.mapUrls[0] && (
          <ExternalLinkComponent href={links.mapUrls[0].url}>
            {isTrailMapPdf(links.mapUrls[0].url)
              ? "マップPDFを開く"
              : "マップ画像を開く"}
          </ExternalLinkComponent>
        )}
        {links.mapPageUrls[0] && (
          <ExternalLinkComponent href={links.mapPageUrls[0].url}>
            掲載元を見る
          </ExternalLinkComponent>
        )}
      </div>
    </div>
  );
}
