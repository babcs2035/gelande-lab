"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import { LoadingSpinner } from "@/shared/components/LoadingSpinner";
import type { TrailMapLinks } from "../utils/trailMapLinks";
import {
  fetchTrailMapBody,
  isTrailMapPdf,
  trailMapDisplayUrl,
  trailMapProxyUrl,
} from "../utils/trailMapUrl";

/**
 * 概要タブの先頭に置くので、縦長の図でも下の営業状況を押し出しすぎない高さで止める。
 * 横長の図（幅375pxで高さ約250px）はそのままの大きさで出る。
 * 上限で止めた図は枠の中に縮めて全体を見せ、細部は「マップ画像を開く」で見る。
 */
const TRAIL_MAP_HEIGHT = "max-h-[280px] md:max-h-[360px]";
const TRAIL_MAP_FRAME = "h-[280px] w-full md:h-[360px]";

type TrailMapView =
  | { kind: "image"; src: string }
  | { kind: "loading" }
  | { kind: "pdf"; src: string }
  | { kind: "failed" };

/**
 * https の画像は公式サイトから直接表示する（http の画像は中継）．
 * PDF と，画像として読めなかったもの（拡張子のない PDF・直接読めない画像）は，
 * 中継の応答を確かめてから表示する．失敗時に CDN のエラーページを枠に出さない．
 */
function TrailMapItem({ url }: { url: string }) {
  const direct = trailMapDisplayUrl(url);
  const src = trailMapProxyUrl(url);
  const [view, setView] = useState<TrailMapView>(() =>
    isTrailMapPdf(url) ? { kind: "loading" } : { kind: "image", src: direct },
  );
  const loading = view.kind === "loading";

  useEffect(() => {
    if (!loading) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void fetchTrailMapBody(src, controller.signal).then(body => {
      if (controller.signal.aborted) return;
      if (!body) {
        setView({ kind: "failed" });
        return;
      }
      objectUrl = URL.createObjectURL(body.blob);
      setView({ kind: body.kind, src: objectUrl });
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [loading, src]);

  if (view.kind === "loading")
    return <LoadingSpinner className={TRAIL_MAP_FRAME} />;
  if (view.kind === "failed")
    return (
      <p className="flex h-[120px] items-center justify-center text-sm text-slate-600">
        マップを表示できませんでした
      </p>
    );
  if (view.kind === "pdf")
    return (
      <iframe
        src={`${view.src}#toolbar=0&navpanes=0&view=Fit`}
        title="ゲレンデマップ"
        className={`${TRAIL_MAP_FRAME} border-0 bg-white`}
      />
    );
  return (
    // 文字を読める原寸のまま出し，同じ URL をオフライン保存に使う．
    <Image
      src={view.src}
      alt="ゲレンデマップ"
      width={0}
      height={0}
      unoptimized
      onError={() =>
        // 確かめ直した後の画像でも読めなければ，もう一度は取りに行かない．
        setView(current =>
          current.kind === "image" && current.src === direct
            ? { kind: "loading" }
            : { kind: "failed" },
        )
      }
      className={`h-auto w-full object-contain ${TRAIL_MAP_HEIGHT}`}
    />
  );
}

/**
 * 公式のゲレンデマップ画像（またはPDF）と、その出典をそのまま見せるパネル。
 * 詳細の「概要」タブの先頭に置く。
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
