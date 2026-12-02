"use client";

import { ChevronRight, Heart, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ModalHeader } from "@/shared/components/ModalHeader";
import { useCompareLists } from "./CompareListsProvider";
import type { CompareListSummary } from "./types";

/**
 * ホームの比較チップの横に出す「比較リスト ›」。保存したリストが1件以上あるときだけ出し、
 * 押すと一覧を開く。リストを選ぶとその比較を開く。
 * `favorites` を渡すと、一覧の先頭に「お気に入りを比較」の行を足す。
 */
export function CompareListsButton({
  onOpenList,
  className,
  label,
  favorites = null,
}: {
  onOpenList: (list: CompareListSummary) => void;
  className?: string;
  /** ボタンの中身。渡さなければ「比較リスト ›」 */
  label?: ReactNode;
  favorites?: { count: number; onCompare: () => void } | null;
}) {
  const compareLists = useCompareLists();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<CompareListSummary | null>(null);
  if (!compareLists || compareLists.lists.length === 0) return null;
  const title = favorites ? "お気に入り・比較リスト" : "比較リスト";
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className={className}
        onClick={() => setOpen(true)}
      >
        {label ?? (
          <>
            比較リスト
            <ChevronRight className="size-3.5" strokeWidth={2.5} />
          </>
        )}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className="z-[1000] flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-sm"
          overlayClassName="z-[999]"
        >
          <DialogTitle className="sr-only">{title}</DialogTitle>
          <ModalHeader title={title} />
          <ul className="min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto overscroll-contain px-3 md:px-4">
            {favorites && (
              <li className="flex items-center gap-1 py-1">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-2 text-left hover:bg-pink-50"
                  onClick={() => {
                    setOpen(false);
                    favorites.onCompare();
                  }}
                >
                  <Heart className="size-4 shrink-0 text-pink-500" />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900">
                    お気に入りを比較
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-gray-500">
                    {favorites.count}件
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-pink-500"
                    strokeWidth={2.5}
                  />
                </button>
                {/* 下の行の削除ボタンと右端を揃える */}
                <span className="size-8 shrink-0" aria-hidden />
              </li>
            )}
            {compareLists.lists.map(list => (
              <li key={list.id} className="flex items-center gap-1 py-1">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-2 text-left hover:bg-blue-50"
                  onClick={() => {
                    setOpen(false);
                    onOpenList(list);
                  }}
                >
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900">
                    {list.name}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-gray-500">
                    {list.resortIds.length}件
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-blue-700"
                    strokeWidth={2.5}
                  />
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0 text-gray-500 hover:text-red-600"
                  aria-label={`${list.name}を削除`}
                  onClick={() => setDeleting(list)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={value => {
          if (!value) setDeleting(null);
        }}
        title="比較リストを削除しますか？"
        description={deleting ? `「${deleting.name}」を削除します。` : ""}
        confirmLabel="削除する"
        onConfirm={() => {
          if (deleting) void compareLists.remove(deleting.id);
        }}
        className="z-[1001]"
        overlayClassName="z-[1000]"
      />
    </>
  );
}
