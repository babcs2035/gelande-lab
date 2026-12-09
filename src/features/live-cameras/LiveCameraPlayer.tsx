"use client";

import { Camera } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { isYoutubePlayerFailure } from "./failedCameras";
import type { ResortLiveCameraView } from "./model";

/** 静止画を取り直す間隔 */
const IMAGE_REFRESH_MS = 60_000;
const YOUTUBE_ORIGIN = "https://www.youtube-nocookie.com";
/** プレーヤーへ「出来事を知らせて」と頼み続ける時間。返事が無ければ何もしない */
const YOUTUBE_LISTEN_MS = 15_000;

/**
 * 取り直すときだけ、ブラウザの保存済みの1枚を使わないように印を付ける。
 * 最初の1枚は配信元のURLのまま読む。
 */
const imageSrc = (src: string, tick: number | null) => {
  if (tick === null) return src;
  // 中継のURL（http のカメラ）はこのサイトの中の住所なので、今のページを基準に読む
  const url = new URL(src, window.location.href);
  url.searchParams.set("_t", String(tick));
  return url.toString();
};
const currentTick = () => Math.floor(Date.now() / IMAGE_REFRESH_MS);

/** 画像を読めなかったときの枠（管理画面の確認用。公開側はリンクに切り替える） */
const Placeholder = ({ className }: { className?: string }) => (
  <div
    className={cn(
      "flex aspect-video w-full items-center justify-center bg-slate-800 text-slate-300",
      className,
    )}
  >
    <Camera className="size-6" aria-hidden="true" />
  </div>
);

/**
 * ライブカメラの静止画。開いている間は1分ごとに取り直す。
 * `refresh` を切ると、表示したときの1枚だけ（一覧の小さい画像）。
 * 新しい1枚は裏で読み込んでから差し替えるので、取り直しに失敗しても前の1枚が残る。
 * 最初の1枚が読めなければ `onFailed` を呼ぶ。
 */
export function LiveCameraImage({
  camera,
  refresh = true,
  className,
  onFailed,
}: {
  camera: ResortLiveCameraView;
  refresh?: boolean;
  className?: string;
  onFailed?: () => void;
}) {
  const src = camera.embed?.type === "image" ? camera.embed.src : null;
  // null は表示したときの1枚。取り直すたびに時刻の番号になる
  const [tick, setTick] = useState<number | null>(null);
  const [shown, setShown] = useState<{
    src: string;
    tick: number | null;
  } | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const onFailedRef = useRef(onFailed);
  onFailedRef.current = onFailed;
  const shownSrcRef = useRef<string | null>(null);

  useEffect(() => {
    if (!refresh) return;
    const update = () => {
      if (document.visibilityState === "visible") setTick(currentTick());
    };
    const timer = window.setInterval(update, IMAGE_REFRESH_MS);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh]);

  useEffect(() => {
    if (!src) return;
    let active = true;
    const loader = new window.Image();
    // 見ていたページのURLを配信元へ送らない
    loader.referrerPolicy = "no-referrer";
    loader.onload = () => {
      if (!active) return;
      shownSrcRef.current = src;
      setShown({ src, tick });
    };
    loader.onerror = () => {
      if (!active || shownSrcRef.current === src) return;
      setFailedSrc(src);
      onFailedRef.current?.();
    };
    loader.src = imageSrc(src, tick);
    return () => {
      active = false;
      loader.onload = null;
      loader.onerror = null;
    };
  }, [src, tick]);

  if (!src || failedSrc === src) return <Placeholder className={className} />;
  return (
    <div className={cn("relative aspect-video w-full bg-slate-900", className)}>
      {shown?.src === src && (
        <Image
          // 配信元の画像をそのまま出す（このアプリで取り込まない）。裏で読み込み済みの1枚を出す
          unoptimized
          referrerPolicy="no-referrer"
          fill
          sizes="(min-width: 768px) 480px, 100vw"
          src={imageSrc(shown.src, shown.tick)}
          alt={`${camera.name}のライブカメラ`}
          // 切り抜かずに全体を見せる（隅の撮影者の表示を消さない）
          className="object-contain"
        />
      )}
    </div>
  );
}

/**
 * YouTube のプレーヤー。プレーヤーが postMessage で知らせる出来事を聞き、
 * 動画が無い・埋め込めない・配信中でない（録画が流れている）と分かったら `onFailed` を呼ぶ。
 * 返事が無いとき（通信の失敗など）は何もしない。
 */
function LiveCameraYoutube({
  camera,
  src,
  className,
  onFailed,
}: {
  camera: ResortLiveCameraView;
  src: string;
  className?: string;
  onFailed?: () => void;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const onFailedRef = useRef(onFailed);
  onFailedRef.current = onFailed;
  const [origin] = useState(() =>
    typeof window === "undefined" ? "" : window.location.origin,
  );

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let heard = false;
    let reported = false;
    const onMessage = (event: MessageEvent) => {
      if (
        event.origin !== YOUTUBE_ORIGIN ||
        event.source !== frame.contentWindow
      )
        return;
      heard = true;
      if (!reported && isYoutubePlayerFailure(event.data)) {
        reported = true;
        onFailedRef.current?.();
      }
    };
    window.addEventListener("message", onMessage);
    // プレーヤーは "listening" を受け取ってから出来事を送り始める
    const timer = window.setInterval(() => {
      if (heard) window.clearInterval(timer);
      else
        frame.contentWindow?.postMessage(
          JSON.stringify({
            event: "listening",
            id: camera.id,
            channel: "widget",
          }),
          YOUTUBE_ORIGIN,
        );
    }, 250);
    const stop = window.setTimeout(
      () => window.clearInterval(timer),
      YOUTUBE_LISTEN_MS,
    );
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(timer);
      window.clearTimeout(stop);
    };
  }, [camera.id]);

  return (
    <iframe
      ref={frameRef}
      src={`${src}&enablejsapi=1&origin=${encodeURIComponent(origin)}`}
      title={`${camera.name}のライブカメラ`}
      // YouTube のプレーヤーは埋め込み元のオリジンを必要とする．
      referrerPolicy="strict-origin-when-cross-origin"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
      allowFullScreen
      className={cn("aspect-video w-full border-0 bg-slate-900", className)}
    />
  );
}

/**
 * 配信サービスのプレーヤー（SKIDAY・Panomax など）。URLのまま枠に入れる。
 * 中が映っているかは外から分からないので、映らないときのリンクへの切り替えはしない。
 * 枠の中からこの画面を別のページへ移させない。
 */
function LiveCameraFrame({
  camera,
  src,
  className,
}: {
  camera: ResortLiveCameraView;
  src: string;
  className?: string;
}) {
  // SKIDAY は 4:3 の画像の上に日時、下に再生バーが付く。16:9 では下が切れるので正方形の枠にする
  // （幅が広いときは中の画像が 510px で止まるので、高さも止める）
  const tall = new URL(src).hostname === "skiday.app";
  return (
    <iframe
      src={src}
      title={`${camera.name}のライブカメラ`}
      referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation"
      allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
      allowFullScreen
      className={cn(
        "w-full border-0",
        tall
          ? "aspect-square max-h-[30rem] bg-white"
          : "aspect-video bg-slate-900",
        className,
      )}
    />
  );
}

/** 開いたカメラの映像（YouTube・配信サービスのプレーヤーか、取り直し続ける静止画） */
export function LiveCameraPlayer({
  camera,
  className,
  onFailed,
}: {
  camera: ResortLiveCameraView;
  className?: string;
  /** 映らないと分かったとき。呼び出し側でリンクだけの表示に切り替える */
  onFailed?: () => void;
}) {
  if (camera.embed?.type === "youtube")
    return (
      <LiveCameraYoutube
        camera={camera}
        src={camera.embed.src}
        className={className}
        onFailed={onFailed}
      />
    );
  if (camera.embed?.type === "iframe")
    return (
      <LiveCameraFrame
        camera={camera}
        src={camera.embed.src}
        className={className}
      />
    );
  return (
    <LiveCameraImage
      camera={camera}
      className={className}
      onFailed={onFailed}
    />
  );
}
