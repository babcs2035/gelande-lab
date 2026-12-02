"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import type { ReactElement, ReactNode } from "react";
import {
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { ModalHeader } from "./ModalHeader";

/**
 * 標準的なモーダル（ダイアログ）。デザイン・スタイリング・仕様の統一に使う。
 *
 * - 背景は暗くせず，ややブラー（DialogOverlay 共通）
 * - 外側クリック，Esc，閉じるボタンのいずれでも閉じる（Base UI の既定挙動）
 * - ヘッダーは ModalHeader（タイトル＋閉じる×の border-b バー）で統一し、
 *   その下に内容が来る「アカウント設定」形式にする
 * - 本体は白カード（rounded-xl，border，shadow）で最大高さ 85dvh，超高い場合は内部スクロール
 *
 * 使い方:
 * - トリガー付き: `trigger` にボタンを渡す（非制御）
 * - 制御: `open` と `onOpenChange` を渡す（トリガーは外側で出す）
 *
 * 詳細パネル内に制約して出す特殊なモーダル（雪マジ・EV充電）はこの制約のため
 * 個別実装だが，DialogCloseButton と DialogOverlay は共通にする。
 */
export function Modal({
  trigger,
  open,
  onOpenChange,
  title,
  children,
  className,
  closeLabel = "閉じる",
}: {
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: string;
  children: ReactNode;
  className?: string;
  closeLabel?: string;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <DialogPrimitive.Trigger render={trigger} /> : null}
      <DialogPortal>
        <DialogOverlay className="z-[900]" />
        <DialogPrimitive.Popup
          className={cn(
            "fixed left-1/2 top-1/2 z-[901] flex max-h-[85dvh] w-[calc(100%-1.5rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-0 text-slate-700 shadow-xl outline-none",
            className,
          )}
        >
          <DialogTitle className="sr-only">{title}</DialogTitle>
          <ModalHeader title={title} closeLabel={closeLabel} />
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
            {children}
          </div>
        </DialogPrimitive.Popup>
      </DialogPortal>
    </DialogPrimitive.Root>
  );
}
