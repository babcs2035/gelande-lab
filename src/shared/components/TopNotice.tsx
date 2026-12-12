"use client";

import { type ReactNode, useRef } from "react";
import { toast } from "sonner";

/**
 * 画面の上から出すお知らせ（sonner のトースト）。
 * 重ねて出さず、前のお知らせが消えてから次を出す（スキー場を開いたときに、
 * 営業時間外の持ち越し・「営業中のみ」・施設のページが同時に来ることがある）。
 */

/** 読ませるお知らせを出しておく時間 */
export const TOP_NOTICE_DURATION_MS = 8000;
/** 前のお知らせが引っ込むのを待ってから次を出す */
const NEXT_NOTICE_GAP_MS = 300;
/** 上へこれだけ動かしたら、お知らせを消す */
const SWIPE_UP_DISMISS_PX = 24;

type TopNotice = {
  id: string;
  content: ReactNode;
  duration?: number;
  /** info は sonner の情報アイコン付き */
  kind?: "default" | "info";
};

const queue: TopNotice[] = [];
let current: string | null = null;
let fallbackTimer: number | undefined;

const finish = (id: string) => {
  if (current !== id) return;
  current = null;
  window.clearTimeout(fallbackTimer);
  window.setTimeout(showNext, NEXT_NOTICE_GAP_MS);
};

function show(notice: TopNotice) {
  const duration = notice.duration ?? TOP_NOTICE_DURATION_MS;
  const options = {
    id: notice.id,
    position: "top-center" as const,
    duration,
    onDismiss: () => finish(notice.id),
    onAutoClose: () => finish(notice.id),
  };
  if (notice.kind === "info") toast.info(notice.content, options);
  else toast(notice.content, options);
}

function showNext() {
  if (current) return;
  const next = queue.shift();
  if (!next) return;
  current = next.id;
  show(next);
  // 触っている間は sonner が時間を止めるので、そのぶん余裕を持たせる。
  // 知らせが来ないまま止まらないための保険
  window.clearTimeout(fallbackTimer);
  const id = next.id;
  fallbackTimer = window.setTimeout(
    () => finish(id),
    (next.duration ?? TOP_NOTICE_DURATION_MS) + 60_000,
  );
}

/** 上から出す。ほかのお知らせが出ていれば、それが消えてから出す。同じ id は中身を差し替える */
export function showTopNotice(notice: TopNotice) {
  if (current === notice.id) {
    show(notice);
    return;
  }
  const waiting = queue.findIndex(entry => entry.id === notice.id);
  if (waiting >= 0) queue[waiting] = notice;
  else queue.push(notice);
  showNext();
}

/** 出ていれば消し、待っていれば取り下げる */
export function dismissTopNotice(id: string) {
  const waiting = queue.findIndex(entry => entry.id === id);
  if (waiting >= 0) queue.splice(waiting, 1);
  if (current === id) toast.dismiss(id);
}

/**
 * お知らせの中身を包み、上へ払うとすぐ消えるようにする。
 * トースト（sonner）の払う操作はボタン・リンクの上から始めると働かないので、ここで見る。
 * 払ったあと指を離した先のボタンが押された扱いにならないよう、払ったかを子に渡す。
 */
export function SwipeUpToDismiss({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children: (wasSwiped: () => boolean) => ReactNode;
}) {
  const startYRef = useRef<number | null>(null);
  const swipedRef = useRef(false);
  return (
    <div
      className={className}
      onPointerDown={event => {
        startYRef.current = event.clientY;
        swipedRef.current = false;
      }}
      onPointerMove={event => {
        if (startYRef.current === null) return;
        if (event.clientY - startYRef.current > -SWIPE_UP_DISMISS_PX) return;
        startYRef.current = null;
        swipedRef.current = true;
        dismissTopNotice(id);
      }}
      onPointerUp={() => {
        startYRef.current = null;
      }}
      onPointerCancel={() => {
        startYRef.current = null;
      }}
    >
      {children(() => swipedRef.current)}
    </div>
  );
}
