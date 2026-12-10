"use client";

import { ChevronLeft, ChevronRight, LayoutGrid, Video } from "lucide-react";
import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import { PanelCloseButton } from "@/shared/components/PanelCloseButton";
import { useFailedLiveCameras } from "./failedCameras";
import { LiveCameraLinkChip } from "./LiveCameraLinkChip";
import { LiveCameraFailedBadge, splitLiveCameras } from "./LiveCameraTab";
import { liveCameraLink, type ResortLiveCameraView } from "./model";
import { openLiveCamera } from "./openCameraStore";
import { LiveCameraSlot } from "./playerPool";
import { useResortLiveCameras } from "./useResortLiveCameras";

/**
 * 地図の印・「地点を表示」で開いたライブカメラ1台。投稿1件（CommunityMapPreview）と同じく、
 * PC は右パネル、スマホは下シートの中身をこれに差し替える。
 * 見出しの行にカメラの絵と地点名・‹ 1/3 ›・公式・×、その下に映像を置く。
 *
 * 映像はカメラのタブで映っていたプレーヤーをそのまま持ってくる（読み直さない）。
 * 埋め込めない・映らなかったカメラは、映像の場所に公式サイト（無ければ YouTube）で見るボタンを出す。
 * 見出しの行の「‹ 1/3 ›」で、スキー場のほかのカメラへその場で送る。
 */
export function LiveCameraDetail({
  resortId,
  cameraIds,
  onClose,
  onShowAll,
}: {
  resortId: string;
  cameraIds: string[];
  onClose: () => void;
  /** 「カメラ」のタブを開く（見ていたカメラの所まで進める） */
  onShowAll: (cameraId: string) => void;
}) {
  const cameras = useResortLiveCameras(resortId);
  const failedIds = useFailedLiveCameras();
  const single = cameras.find(camera => camera.id === cameraIds[0]) ?? null;
  const failed = single !== null && failedIds.has(single.id);
  // 「‹ 1/3 ›」で送る先。スキー場のカメラ全部を、カメラのタブと同じ並びで
  // （開いたカメラによって台数が変わらないようにする）
  const { shown, linked } = splitLiveCameras(cameras, failedIds);
  const steps = [...shown, ...linked];
  const stepIndex = single
    ? steps.findIndex(camera => camera.id === single.id)
    : -1;
  const stepping = steps.length > 1 && stepIndex >= 0;
  const link = single ? liveCameraLink(single, failed) : null;
  return (
    <section
      role="dialog"
      aria-label="ライブカメラ"
      className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-white"
    >
      {/* 見出しと × は投稿1件・コース・リフトの詳細と揃える */}
      <header
        // スマホの下シートを畳んだとき、この見出しまでが残る
        data-sheet-peek="true"
        className="flex shrink-0 min-w-0 items-center gap-1.5 border-b border-border px-3 py-2.5 md:px-4"
      >
        {/* 地図の印と同じ色のカメラの絵で、ライブカメラの画面だと分かるようにする */}
        <Video className="size-5 shrink-0 text-sky-700" aria-hidden="true" />
        {/* 狭い幅でも1行に並べ、長い地点名は2行まで折り返す */}
        <h2 className="line-clamp-2 min-w-0 flex-1 break-words text-base leading-snug font-semibold text-gray-900 font-heading md:text-lg">
          <span className="sr-only">ライブカメラ </span>
          {single?.name ?? "ライブカメラ"}
        </h2>
        {failed && <LiveCameraFailedBadge />}
        {single && stepping && (
          <LiveCameraStepper
            resortId={resortId}
            steps={steps}
            onShowAll={() => onShowAll(single.id)}
            index={stepIndex}
          />
        )}
        {single && <LiveCameraLinkChip camera={single} failed={failed} />}
        <PanelCloseButton label="閉じる" onClose={onClose} />
      </header>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-3 md:p-4">
        {single?.embed && <LiveCameraSlot key={single.id} camera={single} />}
        {single && !single.embed && link && (
          // 埋め込めない・映らなかったカメラは、映像と同じ大きさの枠に、見に行く先を大きく出す
          // （送ったときに高さが跳ねず、何も無いように見えない）
          <div className="flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-md border border-border bg-slate-50">
            <Video className="size-8 text-slate-400" aria-hidden="true" />
            <ExternalLinkComponent
              href={link.href}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 hover:no-underline"
            >
              {link.label === "YouTube" ? "YouTube" : "公式サイト"}で見る
            </ExternalLinkComponent>
          </div>
        )}
      </div>
    </section>
  );
}

const STEP_BUTTON_CLASS =
  "flex size-6 shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600";

/**
 * 見出しの行の「‹ ▦ 1/3 ›」。‹ › は端まで行ったら反対の端へ戻る。
 * 地図は、次のカメラの印が隠れるときだけ動かす。
 * 真ん中の「▦ 1/3」は、カメラのタブ（全部の一覧）を開くボタン。
 */
function LiveCameraStepper({
  resortId,
  steps,
  index,
  onShowAll,
}: {
  resortId: string;
  steps: ResortLiveCameraView[];
  index: number;
  onShowAll: () => void;
}) {
  const go = (offset: number) => {
    const next = steps[(index + offset + steps.length) % steps.length];
    if (next) openLiveCamera(resortId, next.id);
  };
  return (
    <nav aria-label="ほかのカメラ" className="flex shrink-0 items-center">
      <button
        type="button"
        aria-label="前のカメラ"
        onClick={() => go(-1)}
        className={STEP_BUTTON_CLASS}
      >
        <ChevronLeft size={16} strokeWidth={2.5} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={`カメラの一覧を見る（${steps.length}台中${index + 1}台目）`}
        onClick={onShowAll}
        className="flex h-6 shrink-0 items-center gap-0.5 rounded-md px-1 text-xs font-semibold tabular-nums text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <LayoutGrid className="size-3" aria-hidden="true" />
        {index + 1}/{steps.length}
      </button>
      <button
        type="button"
        aria-label="次のカメラ"
        onClick={() => go(1)}
        className={STEP_BUTTON_CLASS}
      >
        <ChevronRight size={16} strokeWidth={2.5} aria-hidden="true" />
      </button>
    </nav>
  );
}
