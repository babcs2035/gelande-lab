"use client";

import { MapPin } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { writeStorage } from "@/features/map/session/storage";
import { LoadingSpinner } from "@/shared/components/LoadingSpinner";
import { useFailedLiveCameras } from "./failedCameras";
import { LiveCameraLinkChip } from "./LiveCameraLinkChip";
import type { ResortLiveCameraView } from "./model";
import { openLiveCamera, takeLiveCameraTabReveal } from "./openCameraStore";
import { LiveCameraSlot } from "./playerPool";
import { useResortLiveCameras } from "./useResortLiveCameras";

/** リンクのボタン（LiveCameraLinkChip）と同じ形の、画面の中で動くボタン */
const CHIP_BUTTON_CLASS =
  "inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-semibold leading-4 text-primary transition-colors duration-150 hover:bg-muted";

/** 映らなかったことを示す印。地点名の行に置き、映像の枠は出さない */
export function LiveCameraFailedBadge() {
  return (
    <span className="shrink-0 whitespace-nowrap rounded-md bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-700">
      映らない
    </span>
  );
}

/**
 * カメラ1台。見出しの行（地点名・地点を表示・公式）の下に、映像をそのまま出す
 * （YouTube・配信プレーヤーも開いた時点で再生する）。
 * 映らなかったカメラと埋め込まないカメラは、見出しの行だけにして縦に場所を取らない。
 */
export function LiveCameraItem({
  resortId,
  camera,
  failed,
}: {
  /** 開いている詳細のスキー場。結合したスキー場では camera.resortId と違う */
  resortId: string;
  camera: ResortLiveCameraView;
  failed: boolean;
}) {
  const placed = camera.lat !== null && camera.lng !== null;
  return (
    <article
      aria-label={`${camera.name}のライブカメラ`}
      data-live-camera-item={camera.id}
      // 「1/6」から来たとき、貼り付いたタブの下に少し空けて出す
      className="flex min-w-0 scroll-mt-[calc(var(--detail-sticky-top,0px)+0.75rem)] flex-col gap-1.5"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <h3 className="line-clamp-2 min-w-0 flex-1 break-words text-sm font-semibold text-slate-900">
          {camera.name}
        </h3>
        {failed && <LiveCameraFailedBadge />}
        {placed && (
          <button
            type="button"
            // 地図の印を押したときと同じ画面で開き、地図をそのカメラの場所へ寄せる
            onClick={() => openLiveCamera(resortId, camera.id, "point")}
            className={CHIP_BUTTON_CLASS}
          >
            <MapPin className="size-3.5" aria-hidden="true" />
            地点を表示
          </button>
        )}
        <LiveCameraLinkChip camera={camera} failed={failed} />
      </div>
      {camera.embed && <LiveCameraSlot camera={camera} />}
    </article>
  );
}

/**
 * カメラのタブの並び。映るカメラ（開いてから映らなかったものも、その場で縮めるだけで並びは変えない）が先、
 * 埋め込まないカメラが後ろ。開いたカメラの「‹ 1/6 ›」もこの順に送る。
 */
export function splitLiveCameras(
  cameras: ResortLiveCameraView[],
  failed: ReadonlySet<string>,
) {
  return {
    shown: cameras.filter(camera => camera.embed || failed.has(camera.id)),
    linked: cameras.filter(camera => !camera.embed && !failed.has(camera.id)),
  };
}

/**
 * スキー場詳細の「カメラ」のタブ。
 * カメラは縦に1台ずつ並べ、PC で詳細パネルが広いときだけ2列にする。
 * 映るカメラが先、埋め込まないカメラ（規約で禁止・技術的に不可）は後ろに見出しの行だけで並べる。
 */
export function LiveCameraTab({ resortId }: { resortId: string }) {
  const cameras = useResortLiveCameras(resortId);
  const failed = useFailedLiveCameras();
  const { shown, linked } = splitLiveCameras(cameras, failed);
  const sectionRef = useRef<HTMLElement>(null);
  const loaded = cameras.length > 0;
  // 開いたカメラの「1/6」から来たときは、そのカメラの所まで進める。
  // シート（transform で動く）には触れず、詳細の中身を送る領域だけを動かす
  useLayoutEffect(() => {
    if (!loaded) return;
    const id = takeLiveCameraTabReveal(resortId);
    const item = id
      ? sectionRef.current?.querySelector<HTMLElement>(
          `[data-live-camera-item="${CSS.escape(id)}"]`,
        )
      : null;
    const container = item?.closest<HTMLElement>("[data-session-scroll]");
    if (!item || !container) return;
    const margin = Number.parseFloat(getComputedStyle(item).scrollMarginTop);
    container.scrollTop +=
      item.getBoundingClientRect().top -
      (container.getBoundingClientRect().top + (margin || 0));
    // タブを替えると、送る領域のスクロール位置を覚えておいた値へ戻す仕組み（useScrollSession）が
    // 後から上書きするので、進めた位置を覚えておく値にもする
    writeStorage(
      `rusutsu:scroll:v1:${container.dataset.sessionScroll}`,
      container.scrollTop,
    );
  }, [resortId, loaded]);
  // タブはカメラのあるスキー場にだけ出すので、空は読み込み中
  if (cameras.length === 0) return <LoadingSpinner className="h-40 bg-white" />;
  return (
    <section
      ref={sectionRef}
      aria-label="ライブカメラ"
      className="flex min-w-0 flex-col gap-4"
    >
      {shown.length > 0 && (
        <div className="grid grid-cols-1 gap-4 @min-[40rem]/resort-detail:grid-cols-2 @min-[40rem]/resort-detail:gap-x-3">
          {shown.map(camera => (
            <LiveCameraItem
              key={camera.id}
              resortId={resortId}
              camera={camera}
              failed={failed.has(camera.id)}
            />
          ))}
        </div>
      )}
      {linked.length > 0 && (
        <div className="flex flex-col gap-2">
          {linked.map(camera => (
            <LiveCameraItem
              key={camera.id}
              resortId={resortId}
              camera={camera}
              failed={false}
            />
          ))}
        </div>
      )}
    </section>
  );
}
