"use client";

import { Play } from "lucide-react";
import { useState } from "react";
import { Modal } from "@/shared/components/Modal";
import { markLiveCameraFailed } from "./failedCameras";
import { LiveCameraLinkChip } from "./LiveCameraLinkChip";
import { LiveCameraImage, LiveCameraPlayer } from "./LiveCameraPlayer";
import type { ResortLiveCameraView } from "./model";
import { useResortLiveCameras } from "./useResortLiveCameras";

/**
 * 一覧の1枚。静止画はその時点の画像、YouTube・配信プレーヤーは再生の印だけ（開くまでプレーヤーを読まない）。
 * 画像を取れなかったカメラは、一覧から外れてリンクの行へ移る。
 */
function CameraCard({
  camera,
  onOpen,
}: {
  camera: ResortLiveCameraView;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${camera.name}のライブカメラを開く`}
      className="flex w-36 shrink-0 cursor-pointer snap-start flex-col gap-1 text-left"
    >
      <span className="relative block w-full overflow-hidden rounded-md border border-border">
        {camera.embed?.type === "image" ? (
          <LiveCameraImage
            camera={camera}
            refresh={false}
            onFailed={() => markLiveCameraFailed(camera.id)}
          />
        ) : (
          <span className="flex aspect-video w-full items-center justify-center bg-slate-800">
            <span className="flex size-8 items-center justify-center rounded-full bg-white/90 text-slate-900">
              <Play className="size-4 fill-current" aria-hidden="true" />
            </span>
          </span>
        )}
      </span>
      <span className="line-clamp-2 text-xs font-medium text-slate-700">
        {camera.name}
      </span>
    </button>
  );
}

/**
 * スキー場詳細のライブカメラ。
 * 埋め込めるカメラは横に送れる一覧にして、押すと大きく開く。
 * 埋め込まないカメラ（規約で禁止・技術的に不可）と、開いている間に映らなかったカメラは、
 * 配信元を開くリンクだけにする。
 */
export function LiveCameraSection({ resortId }: { resortId: string }) {
  const cameras = useResortLiveCameras(resortId);
  const [openId, setOpenId] = useState<string | null>(null);
  if (cameras.length === 0) return null;
  const embedded = cameras.filter(camera => camera.embed);
  const linked = cameras.filter(camera => !camera.embed);
  // 開いた後に映らなかったカメラも、閉じずにリンクだけを出す
  const open = cameras.find(camera => camera.id === openId) ?? null;
  return (
    <section
      aria-label="ライブカメラ"
      className="flex min-w-0 flex-col gap-1.5"
    >
      <h2 className="text-base font-semibold text-slate-900 font-heading">
        ライブカメラ
      </h2>
      {embedded.length > 0 && (
        <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1">
          {embedded.map(camera => (
            <CameraCard
              key={camera.id}
              camera={camera}
              onOpen={() => setOpenId(camera.id)}
            />
          ))}
        </div>
      )}
      {linked.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {linked.map(camera => (
            <LiveCameraLinkChip key={camera.id} href={camera.linkUrl}>
              {camera.name}
            </LiveCameraLinkChip>
          ))}
        </div>
      )}
      <Modal
        open={open !== null}
        onOpenChange={next => {
          if (!next) setOpenId(null);
        }}
        title={open?.name ?? "ライブカメラ"}
        className="max-w-3xl"
      >
        {open && (
          <div className="flex flex-col gap-2">
            {open.embed && (
              <LiveCameraPlayer
                key={open.id}
                camera={open}
                className="rounded-md"
                onFailed={() => markLiveCameraFailed(open.id)}
              />
            )}
            <div>
              <LiveCameraLinkChip href={open.linkUrl}>
                配信元のページ
              </LiveCameraLinkChip>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
