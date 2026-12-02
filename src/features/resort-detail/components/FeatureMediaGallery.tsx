"use client";

import { useState } from "react";
import type { FeatureMedia } from "../utils/featureMedia";
import { FeatureSectionTitle } from "./FeatureHeadline";
import { FeatureImageLightbox } from "./FeatureImageLightbox";

function FeatureImage({
  url,
  name,
  onOpen,
}: {
  url: string;
  name: string;
  onOpen: () => void;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${name}の写真を拡大表示する`}
      className="relative block overflow-hidden rounded-md bg-slate-100"
    >
      {failed ? (
        <span className="flex aspect-[4/3] w-full items-center justify-center p-2 text-center text-xs text-slate-500">
          写真を拡大表示
        </span>
      ) : (
        // biome-ignore lint/performance/noImgElement: 外部画像は Next Image の対象外
        <img
          src={url}
          alt={`${name}の写真`}
          loading="lazy"
          className="aspect-[4/3] w-full object-cover"
          onError={() => setFailed(true)}
        />
      )}
    </button>
  );
}

/** 写真は2列の縮小表示、動画は横幅いっぱいで並べる。写真はクリックでモーダルに拡大表示する */
export function FeatureMediaGallery({
  media,
  name,
}: {
  media: FeatureMedia;
  name: string;
}) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  if (!media.images.length && !media.videos.length) return null;
  return (
    <section aria-label="写真・動画">
      <FeatureSectionTitle>写真・動画</FeatureSectionTitle>
      <div className="flex flex-col gap-2">
        {media.images.length > 0 && (
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {media.images.map((url, index) => (
              <FeatureImage
                key={url}
                url={url}
                name={name}
                onOpen={() => setLightboxIndex(index)}
              />
            ))}
          </div>
        )}
        {media.videos.map((url, index) => (
          <div key={url} className="overflow-hidden rounded-md">
            <iframe
              src={url}
              title={`${name}のYouTube動画 ${index + 1}`}
              loading="lazy"
              // 本番の same-origin ポリシーのままだと送り元が届かず、YouTube がエラー153を返す
              referrerPolicy="strict-origin-when-cross-origin"
              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              className="aspect-video w-full border-0"
            />
          </div>
        ))}
      </div>
      {lightboxIndex !== null && (
        <FeatureImageLightbox
          images={media.images}
          index={lightboxIndex}
          name={name}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </section>
  );
}
