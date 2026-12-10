import {
  isYoutubeUrl,
  LIVE_CAMERA_EMBEDDABLE_KINDS,
  type LiveCameraRecord,
} from "@/server/live-cameras/contract";
import { withBasePath } from "@/shared/utils/basePath";

/**
 * 画面（スキー場詳細の天気タブ・地図）に渡すライブカメラ。
 * 埋め込みの可否はここで決め終えて、画面は embed の有無だけを見る。
 */
export type ResortLiveCameraView = {
  id: string;
  resortId: string;
  name: string;
  /** 埋め込んで見せる中身。null はリンクで開くだけ */
  embed: { type: "youtube" | "image" | "iframe"; src: string } | null;
  /** 外へ開くURL（カメラの載っている公式ページ。無ければ映像のURL） */
  linkUrl: string;
  lat: number | null;
  lng: number | null;
  /** 向き（度、北が0で時計回り）。地図にはまだ出していない */
  heading: number | null;
};

const YOUTUBE_VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/u;
const YOUTUBE_CHANNEL_ID = /^UC[a-zA-Z0-9_-]{22}$/u;

/**
 * YouTube のURLを、埋め込みプレーヤーのURLへ直す。
 * 配信のたびに動画IDが変わるチャンネルは、チャンネルのライブ（/channel/UC…/live）で登録すると
 * その時点の配信が出る。
 */
export function liveCameraYoutubeEmbedUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.)/u, "");
  const parts = url.pathname.split("/").filter(Boolean);
  let videoId: string | null = null;
  let channelId: string | null = null;
  if (host === "youtu.be") videoId = parts[0] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") videoId = url.searchParams.get("v");
    else if (parts[0] === "embed" && parts[1] === "live_stream")
      channelId = url.searchParams.get("channel");
    else if (parts[0] === "channel" && parts[2] === "live")
      channelId = parts[1] ?? null;
    else if (["embed", "live", "shorts"].includes(parts[0] ?? ""))
      videoId = parts[1] ?? null;
  }
  if (videoId && YOUTUBE_VIDEO_ID.test(videoId))
    return `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&mute=1&playsinline=1`;
  if (channelId && YOUTUBE_CHANNEL_ID.test(channelId))
    return `https://www.youtube-nocookie.com/embed/live_stream?channel=${channelId}&autoplay=1&mute=1&playsinline=1`;
  return null;
}

/**
 * 公式ページのURLに、カメラの名前を探して表示する指定（テキストフラグメント `#:~:text=`）を付ける。
 * 開くとページの中でそのカメラの所まで進む。名前がページに無いときはページの先頭が開くだけ。
 * 調査で `#id` などを付けて登録してあれば、それを優先して手を加えない。
 */
export function liveCameraPageHref(url: string, name: string): string {
  if (url.includes("#")) return url;
  // テキストフラグメントでは「-」「,」「&」に意味があるので、文字として送る
  const text = encodeURIComponent(name.trim()).replace(/-/gu, "%2D");
  return text ? `${url}#:~:text=${text}` : url;
}

/**
 * カメラの見出しの行に置く外へのリンク。
 * カメラの載っている公式ページがあれば「公式」（ページの中のそのカメラの所へ飛ぶ）。
 * YouTube を埋め込んで映っているカメラは、動画を押せば YouTube で開けるので、
 * 公式ページが無ければリンクを置かない。映らない・埋め込まないカメラは YouTube へリンクする。
 */
export function liveCameraLink(
  camera: ResortLiveCameraView,
  failed: boolean,
): { href: string; label: string } | null {
  if (!isYoutubeUrl(camera.linkUrl))
    return {
      href: liveCameraPageHref(camera.linkUrl, camera.name),
      label: "公式",
    };
  if (camera.embed?.type === "youtube" && !failed) return null;
  return { href: camera.linkUrl, label: "YouTube" };
}

const protocolOf = (value: string): string | null => {
  try {
    return new URL(value).protocol;
  } catch {
    return null;
  }
};

/**
 * 静止画の出し方。https なら見る人のブラウザが配信元のサーバーから直接読む。
 * https のページの中では http の画像を読めないので、http だけのカメラはこのアプリの中継を通す。
 */
function liveCameraImageSrc(camera: LiveCameraRecord): string | null {
  const protocol = protocolOf(camera.url);
  if (protocol === "https:") return camera.url;
  if (protocol === "http:")
    return withBasePath(
      `/api/live-cameras/image?resortId=${encodeURIComponent(camera.resortId)}&id=${encodeURIComponent(camera.id)}`,
    );
  return null;
}

/** 保存してある1行を、画面に渡す形へ直す。出さない行は null */
export function toLiveCameraView(
  camera: LiveCameraRecord,
): ResortLiveCameraView | null {
  // 人が「掲載」を外したカメラと、点検が見られないと確かめて外したカメラは出さない
  if (!camera.isPublished || camera.hiddenAt) return null;
  let embed: ResortLiveCameraView["embed"] = null;
  if (
    camera.embedPolicy === "allowed" &&
    LIVE_CAMERA_EMBEDDABLE_KINDS.includes(camera.kind)
  ) {
    if (camera.kind === "youtube") {
      const src = liveCameraYoutubeEmbedUrl(camera.url);
      if (src) embed = { type: "youtube", src };
    } else if (camera.kind === "iframe") {
      // 配信サービスのプレーヤーをそのまま埋め込む。https のページに http の枠は入れられない
      if (protocolOf(camera.url) === "https:")
        embed = { type: "iframe", src: camera.url };
    } else {
      const src = liveCameraImageSrc(camera);
      if (src) embed = { type: "image", src };
    }
  }
  return {
    id: camera.id,
    resortId: camera.resortId,
    name: camera.name,
    embed,
    linkUrl: camera.pageUrl ?? camera.url,
    lat: camera.lat,
    lng: camera.lng,
    heading: camera.heading,
  };
}
