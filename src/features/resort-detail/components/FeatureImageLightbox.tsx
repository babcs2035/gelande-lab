"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { isCourseImageUrl } from "@/shared/utils/externalImage";

const LIGHTBOX_IMAGE_WIDTH = 1200;
const LIGHTBOX_IMAGE_HEIGHT = 900;

/**
 * 拡大表示する 1 枚の写真。読み込み失敗時は元のサイトへのリンクに切り替える。
 * 親で `key={url}` を付けて切り替え時にリマウントし、失敗状態をリセットする。
 */
function LightboxImage({ url, name }: { url: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const [aspectRatio, setAspectRatio] = useState(
    LIGHTBOX_IMAGE_WIDTH / LIGHTBOX_IMAGE_HEIGHT,
  );
  if (failed || !isCourseImageUrl(url)) {
    return (
      <div className="flex max-w-sm flex-col items-center gap-3 rounded-lg bg-white/10 p-8 text-center text-sm text-white">
        <p>写真を表示できませんでした。</p>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-white underline"
        >
          元のサイトで開く
        </a>
      </div>
    );
  }
  return (
    <Image
      src={url}
      alt={`${name}の写真`}
      width={LIGHTBOX_IMAGE_WIDTH}
      height={LIGHTBOX_IMAGE_HEIGHT}
      sizes="calc(100vw - 3rem)"
      className="block h-auto rounded-lg object-contain shadow-2xl"
      style={{
        aspectRatio,
        width: `min(calc(100vw - 3rem), calc((100dvh - 3rem) * ${aspectRatio}))`,
      }}
      onLoad={({ currentTarget }) => {
        if (currentTarget.naturalHeight > 0) {
          setAspectRatio(
            currentTarget.naturalWidth / currentTarget.naturalHeight,
          );
        }
      }}
      onError={() => setFailed(true)}
    />
  );
}

/**
 * 外部サイト等の写真を、別タブではなく画面全体のモーダルで拡大表示する。
 * 複数枚あるときは矢印キー・ボタンで前後に切り替えられる。
 */
export function FeatureImageLightbox({
  images,
  index,
  name,
  onIndexChange,
  onClose,
}: {
  images: string[];
  index: number;
  name: string;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const url = images[index];
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft" && index > 0) onIndexChange(index - 1);
      if (event.key === "ArrowRight" && index < images.length - 1)
        onIndexChange(index + 1);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [index, images.length, onClose, onIndexChange]);

  if (!url) return null;
  const navButton =
    "absolute top-1/2 size-8 -translate-y-1/2 rounded-full bg-white/90 p-0 text-gray-700 shadow-sm hover:bg-white hover:text-gray-900";
  return createPortal(
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escapeキーで閉じられる
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${name}の写真の拡大表示`}
      className="fixed inset-0 z-[950] flex cursor-pointer items-center justify-center bg-black/80 p-6"
      onClick={event => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="relative cursor-auto">
        <LightboxImage key={url} url={url} name={name} />
        <Button
          type="button"
          aria-label="拡大表示を閉じる"
          variant="ghost"
          className="absolute -top-3 -right-3 flex size-8 min-h-8 items-center justify-center rounded-full border border-gray-200 bg-white p-0 text-gray-500 shadow-md hover:bg-gray-50 hover:text-gray-900"
          onClick={onClose}
        >
          <X size={18} strokeWidth={2.5} />
        </Button>
        {images.length > 1 && (
          <>
            {index > 0 && (
              <Button
                type="button"
                aria-label="前の写真"
                variant="ghost"
                className={`${navButton} left-2`}
                onClick={() => onIndexChange(index - 1)}
              >
                <ChevronLeft className="size-5" />
              </Button>
            )}
            {index < images.length - 1 && (
              <Button
                type="button"
                aria-label="次の写真"
                variant="ghost"
                className={`${navButton} right-2`}
                onClick={() => onIndexChange(index + 1)}
              >
                <ChevronRight className="size-5" />
              </Button>
            )}
            <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-2 py-0.5 text-xs text-white tabular-nums">
              {index + 1} / {images.length}
            </span>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
