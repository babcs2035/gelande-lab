"use client";

import { AlertTriangle } from "lucide-react";
import { SessionProvider, signOut, useSession } from "next-auth/react";
import {
  createContext,
  type ReactNode,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AccountCommunityView } from "@/features/community/AccountCommunityBody";
import { AccountCommunityDialog } from "@/features/community/AccountCommunityDialog";
import { COMPOSER_RETURN_EVENT } from "@/features/community/composerEvents";
import {
  type CommunityAccount,
  DEFAULT_COMMUNITY_NAME,
  type PublicAuthor,
} from "@/features/community/contract";
import { ModalHeader } from "@/shared/components/ModalHeader";
import { getCommunityAccount } from "@/shared/queries/community";
import { BASE_PATH } from "@/shared/utils/basePath";
import { notifyIfStaleBuild } from "@/shared/utils/staleBuild";
import {
  addFavorites,
  publicLogout,
  readLoginHistory,
  reorderFavorites,
  startPublicLogin,
  syncFavorites,
  updateFavorite,
} from "./actions";
import {
  FAVORITES_KEY,
  type LocalFavorites,
  parseLocalFavorites,
  setFavorite,
} from "./storage";

type FavoritesContextValue = {
  ids: string[];
  ready: boolean;
  toggle: (id: string) => void;
  /** 編集画面から。選んだスキー場をまとめて末尾へ足す */
  add: (ids: string[]) => Promise<string[] | null>;
  /** 編集画面から。1件外す */
  remove: (id: string) => Promise<string[] | null>;
  /** 編集画面から。並び順を保存する。どれも保存後の並び（失敗は null）を返す */
  reorder: (ids: string[]) => Promise<string[] | null>;
  login: (id?: string) => void;
  logout: () => void;
  /** アカウント設定モーダル（タブ付き）が開いているか */
  accountOpen: boolean;
  /** アカウント設定モーダルを開くときに出すタブ */
  accountView: AccountCommunityView;
  /** アカウントボタンから。view を渡すとそのタブで開く */
  openAccount: (view?: AccountCommunityView) => void;
  closeAccount: () => void;
  accountAvatar: Pick<PublicAuthor, "publicName" | "avatarId"> | null;
};
const FavoritesContext = createContext<FavoritesContextValue | null>(null);
export const useFavorites = () => useContext(FavoritesContext);

export function FavoritesProvider({
  children,
  resortIds,
}: {
  children: ReactNode;
  resortIds: string[];
}) {
  return (
    <SessionProvider
      basePath={`${BASE_PATH}/api/auth`}
      refetchInterval={300}
      refetchOnWindowFocus
    >
      <FavoritesState resortIds={resortIds}>{children}</FavoritesState>
    </SessionProvider>
  );
}

function FavoritesState({
  children,
  resortIds,
}: {
  children: ReactNode;
  resortIds: string[];
}) {
  const resortKey = JSON.stringify(resortIds.slice().sort());
  const availableResorts = useMemo<Set<string>>(
    () => new Set(JSON.parse(resortKey)),
    [resortKey],
  );
  const { data: session, status, update } = useSession();
  const userId = session?.user?.id ?? null;
  const [accountAvatar, setAccountAvatar] = useState<{
    userId: string;
    author: NonNullable<FavoritesContextValue["accountAvatar"]>;
  } | null>(null);
  const [snapshot, setSnapshot] = useState<{
    userId: string | null;
    ids: string[];
    ready: boolean;
  }>({ userId: null, ids: [], ready: false });
  const [dialog, setDialog] = useState<{
    id: string;
    step: "choice" | "browser";
  } | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  // 開くタブ。既定は「アカウント」。投稿編集から戻るときは「自分の投稿」へ戻す
  const [accountView, setAccountView] =
    useState<AccountCommunityView>("profile");
  const openAccount = useCallback((view?: AccountCommunityView) => {
    if (view) setAccountView(view);
    setAccountOpen(true);
  }, []);
  const closeAccount = useCallback(() => setAccountOpen(false), []);
  useEffect(() => {
    const back = (event: Event) => {
      const detail = (event as CustomEvent<{ returnTo?: string }>).detail;
      if (detail?.returnTo !== "account-posts") return;
      // 投稿編集から戻ったら、自分の投稿タブでアカウントメニューを再開する
      openAccount("posts");
    };
    window.addEventListener(COMPOSER_RETURN_EVENT, back);
    return () => window.removeEventListener(COMPOSER_RETURN_EVENT, back);
  }, [openAccount]);
  const checkedCommunityUser = useRef<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const busy = useRef(new Set<string>());
  const generation = useRef(0);
  const currentUser = useRef(userId);
  currentUser.current = userId;
  /** 設定の保存結果を使い，プロフィール画像をその場で更新する． */
  const updateAccountAvatar = useCallback(
    (account: CommunityAccount) => {
      if (!userId || currentUser.current !== userId) return;
      setAccountAvatar({
        userId,
        author: {
          publicName: account.publicName ?? DEFAULT_COMMUNITY_NAME,
          avatarId: account.avatarId,
        },
      });
    },
    [userId],
  );
  const dismissedInMemory = useRef(false);
  const local = useRef<LocalFavorites>(parseLocalFavorites(null));
  const dismissExpiry = () => {
    setExpired(false);
    dismissedInMemory.current = true;
    try {
      sessionStorage.setItem("rusutsu:login-notice:v1", "dismissed");
    } catch {
      /* Memory state still dismisses it. */
    }
  };
  const persist = useCallback((value: LocalFavorites) => {
    // Throw on storage failure: never claim a browser save succeeded when it did not.
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(value));
    local.current = value;
  }, []);
  useEffect(() => {
    if (!userId) {
      checkedCommunityUser.current = null;
      setAccountAvatar(null);
      // ログアウト（セッション消失）で開いたアカウントメニューを閉じる
      setAccountOpen(false);
      return;
    }
    if (checkedCommunityUser.current === userId) return;
    checkedCommunityUser.current = userId;
    void getCommunityAccount()
      .then(result => {
        if (!result.ok || !result.data || currentUser.current !== userId)
          return;
        updateAccountAvatar(result.data);
        if (result.data.nameMode !== null) return;
        // 表示名が未設定なら「アカウント」タブで入力欄を案内する．
        openAccount("profile");
      })
      .catch(() => {
        /* 取得できないときは表示名設定の画面を開かないだけ。 */
      });
  }, [openAccount, updateAccountAvatar, userId]);
  const refresh = useCallback(() => {
    if (status === "loading" || busy.current.size) return;
    const request = ++generation.current;
    try {
      local.current = parseLocalFavorites(localStorage.getItem(FAVORITES_KEY));
    } catch {
      local.current = parseLocalFavorites(null);
    }
    local.current = {
      ...local.current,
      ids: local.current.ids.filter(id => availableResorts.has(id)),
    };
    // 同じアカウントの再同期中は、前の一覧を使える状態のまま残す。
    // 一度 ready を落とすと、お気に入りに依存する表示（斜度の近いコースなど）が
    // タブを戻るたびに作り直されて読み込み直しになる。
    setSnapshot(previous =>
      previous.userId === userId ? previous : { userId, ids: [], ready: false },
    );
    startTransition(async () => {
      try {
        if (userId) {
          const result = await syncFavorites(local.current.ids, userId);
          if (request !== generation.current || currentUser.current !== userId)
            return;
          // Consume guest data after a successful merge. Account data never goes into localStorage.
          // 「このブラウザに保存」の選択も消し、ログアウト後に初めて追加するときにもう一度選んでもらう。
          try {
            persist({ ...local.current, method: null, ids: [] });
          } catch {
            /* Retry the idempotent merge later. */
          }
          setSnapshot({
            userId,
            ids: result.ids.filter(id => availableResorts.has(id)),
            ready: true,
          });
          setExpired(false);
          if (result.addedPending)
            toast.success("お気に入りに追加しました", { duration: 1000 });
        } else {
          setSnapshot({ userId: null, ids: local.current.ids, ready: true });
          const wasLoggedIn = await readLoginHistory();
          if (request !== generation.current || currentUser.current !== null)
            return;
          let dismissed = false;
          try {
            dismissed =
              sessionStorage.getItem("rusutsu:login-notice:v1") === "dismissed";
          } catch {
            /* Use memory dismissal. */
          }
          if (wasLoggedIn && !dismissed && !dismissedInMemory.current)
            setExpired(true);
        }
      } catch (error) {
        if (request === generation.current) {
          setSnapshot({ userId, ids: [], ready: false });
          if (!notifyIfStaleBuild(error))
            toast.error(
              "お気に入りを読み込めませんでした。再度お試しください。",
            );
        }
      }
    });
  }, [availableResorts, persist, status, userId]);
  useEffect(() => {
    refresh();
    const storage = (event: StorageEvent) => {
      if (event.key === FAVORITES_KEY) refresh();
    };
    const focus = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("storage", storage);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      ++generation.current;
      window.removeEventListener("storage", storage);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [refresh]);

  const ready =
    status !== "loading" && snapshot.userId === userId && snapshot.ready;
  const ids = ready ? snapshot.ids : [];
  useEffect(() => {
    if (!busyIds.size && status !== "loading" && snapshot.userId !== userId)
      refresh();
  }, [busyIds.size, refresh, snapshot.userId, status, userId]);
  const login = (id?: string) => {
    setDialog(null);
    dismissExpiry();
    startTransition(async () => {
      try {
        await startPublicLogin(
          `${window.location.pathname}${window.location.search}${window.location.hash}`,
          id,
        );
      } catch (error) {
        // Next handles successful redirect actions; actual failures remain on this page.
        if (error instanceof Error && !error.message.includes("NEXT_REDIRECT"))
          toast.error("ログインを開始できませんでした。");
      }
    });
  };
  const save = (id: string, added: boolean) => {
    if (!ready || busy.current.has(id) || busy.current.has("__edit__")) return;
    const account = userId;
    const previous = snapshot.ids;
    const next = setFavorite(previous, id, added);
    ++generation.current;
    if (!account) {
      try {
        persist({ version: 1, method: "browser", ids: next });
        setSnapshot({ userId: null, ids: next, ready: true });
        // ログイン中の保存と見分けられるよう、保存先を文言に出す
        toast.success(
          added
            ? "このブラウザにお気に入りを保存しました"
            : "このブラウザのお気に入りから解除しました",
          { duration: 1000 },
        );
      } catch {
        toast.error("このブラウザには保存できませんでした。");
      }
      return;
    }
    busy.current.add(id);
    setBusyIds(new Set(busy.current));
    setSnapshot({ userId: account, ids: next, ready: true });
    startTransition(async () => {
      try {
        await updateFavorite(id, added, account);
        if (currentUser.current === account)
          toast.success(
            added ? "お気に入りに追加しました" : "お気に入りから解除しました",
            { duration: 1000 },
          );
      } catch (error) {
        if (currentUser.current === account) {
          // Roll back this operation only; preserve concurrent changes to other IDs.
          setSnapshot(value => ({
            ...value,
            ids: setFavorite(value.ids, id, !added),
          }));
          if (!notifyIfStaleBuild(error)) {
            toast.error("保存できませんでした。ログイン状態をご確認ください。");
            void update();
          }
        }
      } finally {
        busy.current.delete(id);
        setBusyIds(new Set(busy.current));
      }
    });
  };
  /**
   * 編集画面からの変更。画面には先に反映し、保存できなかったら元に戻す。
   * ゲストはこのブラウザの保存を書き換える（編集画面が出るのは保存先を選んだあと）。
   */
  const edit = async (
    next: string[],
    request: (account: string) => Promise<{ ids: string[] }>,
    messages: { success?: string; failure: string },
  ): Promise<string[] | null> => {
    if (!ready || busy.current.size) return null;
    const account = userId;
    const previous = snapshot.ids;
    ++generation.current;
    if (!account) {
      try {
        persist({ version: 1, method: "browser", ids: next });
        setSnapshot({ userId: null, ids: next, ready: true });
        if (messages.success)
          toast.success(`このブラウザの${messages.success}`, {
            duration: 1000,
          });
        return next;
      } catch {
        toast.error("このブラウザには保存できませんでした。");
        return null;
      }
    }
    const key = "__edit__";
    busy.current.add(key);
    setBusyIds(new Set(busy.current));
    setSnapshot({ userId: account, ids: next, ready: true });
    try {
      const result = await request(account);
      if (currentUser.current !== account) return null;
      const ids = result.ids.filter(id => availableResorts.has(id));
      setSnapshot({ userId: account, ids, ready: true });
      if (messages.success) toast.success(messages.success, { duration: 1000 });
      return ids;
    } catch (error) {
      if (currentUser.current === account) {
        setSnapshot({ userId: account, ids: previous, ready: true });
        if (!notifyIfStaleBuild(error)) {
          toast.error(messages.failure);
          void update();
        }
      }
      return null;
    } finally {
      busy.current.delete(key);
      setBusyIds(new Set(busy.current));
    }
  };
  const logout = () => {
    ++generation.current;
    setSnapshot({ userId: null, ids: [], ready: false });
    dismissExpiry();
    startTransition(async () => {
      try {
        await publicLogout();
        // Also broadcast the session change to other tabs through Auth.js.
        await signOut({ redirect: false });
        await update();
        toast.success("ログアウトしました。");
      } catch {
        toast.error("ログアウトできませんでした。");
        void update();
      }
    });
  };
  return (
    <FavoritesContext.Provider
      value={{
        ids,
        ready,
        login,
        logout,
        accountOpen,
        accountView,
        openAccount,
        closeAccount,
        accountAvatar:
          accountAvatar?.userId === userId ? accountAvatar.author : null,
        add: ids => {
          const added = ids.filter(id => !snapshot.ids.includes(id));
          return edit(
            [...snapshot.ids, ...added],
            account => addFavorites(added, account),
            {
              success: "お気に入りに追加しました",
              failure: "保存できませんでした。ログイン状態をご確認ください。",
            },
          );
        },
        remove: id =>
          edit(
            snapshot.ids.filter(other => other !== id),
            account =>
              updateFavorite(id, false, account).then(() => ({
                ids: snapshot.ids.filter(other => other !== id),
              })),
            {
              success: "お気に入りから解除しました",
              failure: "保存できませんでした。ログイン状態をご確認ください。",
            },
          ),
        reorder: next =>
          edit(next, account => reorderFavorites(next, account), {
            failure: "並び順を保存できませんでした。",
          }),
        toggle: id => {
          if (!ready || busyIds.has(id)) return;
          if (!userId && local.current.method === null && !ids.includes(id))
            setDialog({ id, step: "choice" });
          else save(id, !ids.includes(id));
        },
      }}
    >
      {children}
      {/*
        アカウント設定モーダル。ホームのアカウントボタンから開き、
        表示名が未設定なら「アカウント」タブで自動で開く。
        中身は単独ページと同じ AccountCommunityBody。
        閉じアニメーションを走らせるためアンマウントせず open で開閉する。
      */}
      <AccountCommunityDialog
        open={accountOpen && !!session?.user}
        initialView={accountView}
        showSkiTracks
        email={session?.user?.email}
        onAccountChange={updateAccountAvatar}
        onLogout={logout}
        onClose={closeAccount}
      />
      <Dialog
        open={!!dialog}
        onOpenChange={open => {
          if (!open) setDialog(null);
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="z-[1000] flex flex-col gap-0 p-0"
          overlayClassName="z-[999]"
        >
          <DialogTitle className="sr-only">
            {dialog?.step === "browser"
              ? "保存が消える可能性があります"
              : "お気に入りの保存"}
          </DialogTitle>
          <ModalHeader
            title={
              dialog?.step === "browser" ? (
                <>
                  <AlertTriangle
                    className="size-4 shrink-0 text-amber-600"
                    aria-hidden="true"
                  />
                  保存が消える可能性があります
                </>
              ) : (
                "お気に入りの保存"
              )
            }
          />
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
            {dialog?.step === "browser" && (
              <DialogDescription>
                ブラウザに保存します。
                <br />
                利用状況によっては、お気に入りが消える可能性があります。
              </DialogDescription>
            )}
            {dialog?.step === "choice" ? (
              <div className="flex flex-col gap-2">
                <Button
                  variant="outline"
                  className="font-semibold md:h-9 md:text-base"
                  onClick={() => login(dialog.id)}
                >
                  ログインして保存
                </Button>
                <Button
                  variant="outline"
                  className="font-semibold md:h-9 md:text-base"
                  onClick={() => setDialog({ ...dialog, step: "browser" })}
                >
                  このブラウザに保存
                </Button>
              </div>
            ) : (
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() =>
                    dialog && setDialog({ ...dialog, step: "choice" })
                  }
                >
                  戻る
                </Button>
                <Button
                  onClick={() => {
                    if (dialog) save(dialog.id, true);
                    setDialog(null);
                  }}
                >
                  保存する
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={expired}
        onOpenChange={open => {
          if (!open) dismissExpiry();
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="z-[1000] flex flex-col gap-0 p-0"
          overlayClassName="z-[999]"
        >
          <DialogTitle className="sr-only">
            ログインが解除されています。
          </DialogTitle>
          <ModalHeader title="ログインが解除されています。" />
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
            <DialogDescription>
              再度ログインすると、保存済みのお気に入りを利用できます。
            </DialogDescription>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={dismissExpiry}>
                あとで
              </Button>
              <Button onClick={() => login()}>Googleでログイン</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </FavoritesContext.Provider>
  );
}
