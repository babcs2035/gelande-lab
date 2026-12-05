"use client";

import { ListPlus, LoaderCircle } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useFavorites } from "@/features/favorites/FavoritesProvider";
import { cn } from "@/lib/utils";
import { LoadingSpinner } from "@/shared/components/LoadingSpinner";
import { ModalHeader } from "@/shared/components/ModalHeader";
import { useCompareLists } from "./CompareListsProvider";
import {
  COMPARE_LIST_NAME_MAX,
  type CompareListSummary,
  type CompareSource,
} from "./types";

/** 比較画面の選択中スキー場を、既存または新しい比較リストへ保存する。 */
export function SaveCompareListButton({
  resortIds,
  source,
  onSaved,
  className,
}: {
  resortIds: string[];
  source: CompareSource;
  onSaved: (list: CompareListSummary) => void;
  className?: string;
}) {
  const compareLists = useCompareLists();
  const favorites = useFavorites();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState<"add" | "create" | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const busy = useRef(false);
  if (!compareLists || source.kind !== "selection") return null;

  const trimmed = name.trim();
  const saveNew = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!trimmed || busy.current) return;
    busy.current = true;
    setSaving("create");
    const saved = await compareLists.save({ name: trimmed, resortIds });
    busy.current = false;
    setSaving(null);
    if (!saved) return;
    setOpen(false);
    onSaved(saved);
  };
  const addToList = async (list: CompareListSummary) => {
    if (busy.current) return;
    busy.current = true;
    setAddingId(list.id);
    setSaving("add");
    const saved = await compareLists.addResorts(list.id, resortIds);
    busy.current = false;
    setAddingId(null);
    setSaving(null);
    if (!saved) return;
    setOpen(false);
    onSaved(saved);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        // 保存済みリストの「編集」と同じ形（同じ場所に出す）
        className={cn(
          "h-8 shrink-0 gap-1 rounded-md border-blue-600 px-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-50 hover:text-blue-800",
          className,
        )}
        aria-label="この比較をリストに保存"
        title="リストに保存"
        disabled={resortIds.length === 0}
        onClick={() => {
          setName("");
          setOpen(true);
        }}
      >
        <ListPlus className="size-4" />
        リストに保存
      </Button>
      <Dialog
        open={open}
        onOpenChange={nextOpen => {
          if (busy.current) return;
          setOpen(nextOpen);
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="z-[1000] flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-sm"
          overlayClassName="z-[999]"
        >
          <DialogTitle className="sr-only">比較リストに保存</DialogTitle>
          <ModalHeader title="比較リストに保存" closeDisabled={!!saving} />
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {!compareLists.ready ? (
              <div className="h-40">
                <LoadingSpinner text="リストを読み込み中..." />
              </div>
            ) : !compareLists.userId ? (
              <>
                <p className="text-sm text-gray-600">
                  比較リストはアカウントに保存します。ログインすると、この
                  {resortIds.length}件の比較を保存できます。
                </p>
                <Button
                  className="font-semibold"
                  disabled={!favorites}
                  onClick={() => favorites?.login()}
                >
                  ログインして保存
                </Button>
              </>
            ) : (
              <div className="flex flex-col gap-4">
                <section className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">既存のリストに追加</h3>
                  <p className="text-sm text-muted-foreground">
                    {resortIds.length}件のスキー場を追加します。
                  </p>
                  {compareLists.loadFailed ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <p role="alert" className="text-sm text-muted-foreground">
                        保存済みリストを読み込めませんでした。
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={compareLists.retryLoad}
                      >
                        再試行
                      </Button>
                    </div>
                  ) : compareLists.lists.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      保存済みリストはありません。
                    </p>
                  ) : (
                    <ul className="flex max-h-48 flex-col gap-2 overflow-y-auto">
                      {compareLists.lists.map(list => {
                        const missing = resortIds.filter(
                          id => !list.resortIds.includes(id),
                        );
                        const complete = missing.length === 0;
                        return (
                          <li key={list.id}>
                            <Button
                              type="button"
                              variant="outline"
                              className="h-auto min-h-9 w-full justify-between gap-2 text-left"
                              disabled={complete || !!saving}
                              onClick={() => void addToList(list)}
                            >
                              <span className="min-w-0 truncate">
                                {list.name}
                              </span>
                              {addingId === list.id ? (
                                <span className="flex shrink-0 items-center gap-1 text-xs">
                                  <LoaderCircle className="size-4 animate-spin" />
                                  追加中...
                                </span>
                              ) : (
                                <span className="shrink-0 text-xs text-muted-foreground">
                                  {complete ? "登録済み" : "追加"}
                                </span>
                              )}
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
                <form
                  className="flex flex-col gap-2 border-t pt-3"
                  onSubmit={event => void saveNew(event)}
                >
                  <h3 className="text-sm font-semibold">新しいリストを作成</h3>
                  <Input
                    autoFocus={compareLists.lists.length === 0}
                    value={name}
                    maxLength={COMPARE_LIST_NAME_MAX}
                    placeholder="例: 北海道でよく行くスキー場"
                    aria-label="新しいリストの名前"
                    disabled={!!saving}
                    onChange={event => setName(event.target.value)}
                  />
                  <div className="flex justify-end">
                    <Button type="submit" disabled={!trimmed || !!saving}>
                      {saving === "create" && (
                        <LoaderCircle className="size-4 animate-spin" />
                      )}
                      {saving === "create" ? "作成中..." : "作成して保存"}
                    </Button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
