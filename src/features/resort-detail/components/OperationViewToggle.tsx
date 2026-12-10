"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { FinalizedResortMapData } from "@/lib/finalizedResortGeojsonShared";
import { cn } from "@/lib/utils";
import {
  getHeldOperation,
  hideHeldNotice,
  isHeldNoticeHidden,
  setLiveOperationResort,
  useIsLiveOperationView,
} from "../utils/operationView";

/** 持ち越しのお知らせ。スキー場を替えても1枚にまとめる */
const HELD_NOTICE_ID = "operation-view-held";

/**
 * 営業時間外の持ち越し（その日の営業）を出しているスキー場だけに出す、地図の上の切り替え。
 * チェックが付いている間は持ち越しの表示、外すと公式のいまの状態になる。
 * 大きさと形は「〇〇も同時に表示」の inline と同じ。
 */
export function OperationViewToggle({
  resortId,
  mapData,
  className,
}: {
  resortId: string;
  mapData: FinalizedResortMapData | null;
  className?: string;
}) {
  const held = getHeldOperation(mapData);
  const live = useIsLiveOperationView(resortId);
  if (!held) return null;
  return (
    <button
      type="button"
      aria-pressed={!live}
      aria-label={held.message.replace("を表示しています", "を表示")}
      onClick={() => setLiveOperationResort(live ? null : resortId)}
      className={cn(
        "pointer-events-auto flex h-8 w-max max-w-full shrink-0 items-center gap-1 rounded-md bg-white px-1 text-sm font-semibold whitespace-nowrap text-slate-700 ring-1 ring-border hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600 min-[375px]:px-1.5 md:text-xs",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex size-3.5 items-center justify-center rounded-sm border text-xs",
          live
            ? "border-slate-300 bg-white"
            : "border-blue-500 bg-blue-500 text-white",
        )}
      >
        {live ? "" : "✓"}
      </span>
      {held.label}
    </button>
  );
}

/** お知らせを出しておく時間。読んでボタンを押すまでの余裕を持たせる */
const HELD_NOTICE_DURATION_MS = 20_000;
/** 上へこれだけ動かしたら、お知らせを消す */
const SWIPE_UP_DISMISS_PX = 24;

/**
 * お知らせの中身。上へ払うとすぐ消える。
 * トースト（sonner）の払う操作はボタンの上から始めると働かないので、ボタンの上から払っても消えるようにここで見る。
 */
function HeldNotice({
  resortId,
  message,
}: {
  resortId: string;
  message: string;
}) {
  const startYRef = useRef<number | null>(null);
  const swipedRef = useRef(false);
  const dismiss = () => toast.dismiss(HELD_NOTICE_ID);
  return (
    <div
      className="flex min-w-0 flex-col gap-1.5"
      onPointerDown={event => {
        startYRef.current = event.clientY;
        swipedRef.current = false;
      }}
      onPointerMove={event => {
        if (startYRef.current === null) return;
        if (event.clientY - startYRef.current > -SWIPE_UP_DISMISS_PX) return;
        startYRef.current = null;
        swipedRef.current = true;
        dismiss();
      }}
      onPointerUp={() => {
        startYRef.current = null;
      }}
      onPointerCancel={() => {
        startYRef.current = null;
      }}
    >
      <span>{message}</span>
      <span className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          onClick={() => {
            // 払って消したときに、指を離した先のボタンが押された扱いにならないようにする
            if (swipedRef.current) return;
            setLiveOperationResort(resortId);
            dismiss();
          }}
        >
          現在の状況を見る
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            if (swipedRef.current) return;
            hideHeldNotice();
            dismiss();
          }}
        >
          今後表示しない
        </Button>
      </span>
    </div>
  );
}

/**
 * 持ち越しを出しているスキー場を開いたとき、何を表示しているかを上から知らせる（トースト）。
 * 「現在の状況を見る」で公式のいまの状態へ切り替え、「今後表示しない」でお知らせを出さなくする
 * （切り替えは地図のボタンに残る）。上へ払うとすぐ消える。持ち越しの無いスキー場では何も出さない。
 */
export function useHeldOperationNotice(
  resortId: string | null,
  mapData: FinalizedResortMapData | null,
) {
  const noticedResortRef = useRef<string | null>(null);
  const message = getHeldOperation(mapData)?.message ?? null;
  useEffect(() => {
    // 別のスキー場へ移ったら、持ち越しの表示から始め直す
    setLiveOperationResort(null);
    if (!resortId) {
      noticedResortRef.current = null;
      toast.dismiss(HELD_NOTICE_ID);
    }
  }, [resortId]);
  useEffect(() => {
    if (!resortId || !message || noticedResortRef.current === resortId) return;
    if (isHeldNoticeHidden()) return;
    // 読み込みの途中で前のスキー場のデータが一瞬残っても出さないよう、少し待つ
    const timer = window.setTimeout(() => {
      noticedResortRef.current = resortId;
      toast(<HeldNotice resortId={resortId} message={message} />, {
        id: HELD_NOTICE_ID,
        position: "top-center",
        duration: HELD_NOTICE_DURATION_MS,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [resortId, message]);
}
