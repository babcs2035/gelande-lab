"use client";

// モーダル（ダイアログ）用の共通ヘッダー。タイトルと閉じる×を border-b の
// バーに並べ、その下に内容が来る「アカウント設定」形式を全モーダルで揃える。
// パネル用の PanelHeader と同じ見た目だが、閉じる×は DialogClose なので
// 制御・非制御の Dialog どちらでも閉じられる。
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { DialogClose } from "@/components/ui/dialog";

export function ModalHeader({
  title,
  closeLabel = "閉じる",
  closeDisabled = false,
  actions,
}: {
  title: ReactNode;
  closeLabel?: string;
  closeDisabled?: boolean;
  /** タイトルと×の間に置く操作（例：条件をクリア） */
  actions?: ReactNode;
}) {
  return (
    <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-3 py-2.5 md:px-4">
      <h2 className="min-w-0 truncate text-base leading-snug font-semibold text-gray-900 font-heading md:text-lg">
        {title}
      </h2>
      <div className="flex shrink-0 items-center gap-1">
        {actions}
        <DialogClose
          aria-label={closeLabel}
          disabled={closeDisabled}
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:pointer-events-none"
        >
          <X size={16} aria-hidden="true" />
        </DialogClose>
      </div>
    </div>
  );
}
