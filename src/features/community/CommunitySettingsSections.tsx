"use client";

// アカウント設定のアイコン，表示名，Google アカウント情報，通知，削除を表示する．
// 見出し（PanelHeader）を持たないため、アカウントメニューの dialog 内や
// 単独ページの設定ビューの両方で同じ中身を使える。
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthorAvatar } from "@/features/community/AuthorAvatar";
import {
  deleteCommunityAccount,
  deleteCommunityAvatar,
  markNotificationsRead,
  saveCommunityAvatar,
  saveCommunityProfile,
  startCommunityLogin,
} from "@/features/community/actions";
import {
  COMMUNITY_NAME_MAX_LENGTH,
  type CommunityAccount,
  type CommunityNotificationDto,
  DEFAULT_COMMUNITY_NAME,
  REACTION_LABELS,
  type ReactionKind,
} from "@/features/community/contract";
import { LoadingSpinner } from "@/shared/components/LoadingSpinner";
import {
  getCommunityAccount,
  getNotifications,
} from "@/shared/queries/community";
import { BASE_PATH } from "@/shared/utils/basePath";

const notificationText = (kind: string) => {
  const label = REACTION_LABELS[kind as ReactionKind];
  if (!label) return kind;
  return kind === "STILL_THERE" || kind === "GONE"
    ? `「${label}」が付きました`
    : `${label}が付きました`;
};

export type CommunitySettingsInitial = [
  Awaited<ReturnType<typeof getCommunityAccount>>,
  Awaited<ReturnType<typeof getNotifications>>,
];

/** 設定タブの項目。アカウント dialog のタブと 1 対 1 で対応する（profile は公開名とアカウント削除を含む） */
export type CommunitySettingsSection = "profile" | "notifications";

export function CommunitySettingsSections({
  initial,
  section,
  email,
  onAccountChange,
}: {
  initial?: CommunitySettingsInitial;
  /** 指定時はその項目だけ（アカウント dialog のタブ用）。省略時は全項目（アカウントメニュー用） */
  section?: CommunitySettingsSection;
  email?: string | null;
  onAccountChange?: (account: CommunityAccount) => void;
}) {
  const initialAccount = initial?.[0].ok ? initial[0].data : null;
  const initialNotifications = initial?.[1].ok ? initial[1].data : null;
  const nameInputId = useId();
  const [displayName, setDisplayName] = useState(
    initialAccount?.publicName ?? DEFAULT_COMMUNITY_NAME,
  );
  // 保存済みの公開名とアイコン。アイコンを設定していないときの丸に名前の1文字目を出す
  const [publicName, setPublicName] = useState(
    initialAccount?.publicName ?? DEFAULT_COMMUNITY_NAME,
  );
  const [avatarId, setAvatarId] = useState(initialAccount?.avatarId ?? null);
  const avatarInput = useRef<HTMLInputElement>(null);
  const [notes, setNotes] = useState<CommunityNotificationDto[]>(
    initialNotifications?.notifications ?? [],
  );
  const [count, setCount] = useState(initialNotifications?.unreadCount ?? 0);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(
    !initialAccount || !initialNotifications,
  );
  const [redirecting, setRedirecting] = useState(false);
  const [busy, start] = useTransition();

  const refresh = useCallback(
    async (prefetched?: CommunitySettingsInitial) => {
      setLoading(true);
      setLoadError("");
      try {
        const [accountResult, notificationResult] =
          prefetched ??
          (await Promise.all([getCommunityAccount(), getNotifications()]));
        if (!accountResult.ok) throw new Error(accountResult.error);
        if (!notificationResult.ok) throw new Error(notificationResult.error);
        if (!accountResult.data) {
          setRedirecting(true);
          void startCommunityLogin(`${BASE_PATH}/account/community`);
          return;
        }
        const savedName =
          accountResult.data.publicName ?? DEFAULT_COMMUNITY_NAME;
        setDisplayName(savedName);
        setPublicName(savedName);
        setAvatarId(accountResult.data.avatarId);
        onAccountChange?.(accountResult.data);
        setNotes(notificationResult.data.notifications);
        setCount(notificationResult.data.unreadCount);
      } catch (cause) {
        setLoadError(
          cause instanceof Error
            ? cause.message
            : "設定を読み込めませんでした。",
        );
      } finally {
        setLoading(false);
      }
    },
    [onAccountChange],
  );
  useEffect(() => {
    if (!initialAccount || !initialNotifications) void refresh(initial);
  }, [initial, initialAccount, initialNotifications, refresh]);

  if (loading || redirecting) {
    return <LoadingSpinner className="h-48" />;
  }
  if (loadError) {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-red-700">
          {loadError}
        </p>
        <Button
          type="button"
          variant="outline"
          className="font-semibold"
          onClick={() => void refresh()}
        >
          再試行
        </Button>
      </div>
    );
  }

  // section を省略したアカウントメニューでは全項目を出す。
  // アカウント削除は公開名（アカウントタブ）に統合済み。
  const showProfile = !section || section === "profile";
  const showNotifications = !section || section === "notifications";

  const changeAvatar = (file: File | null) => {
    if (!file) return;
    start(async () => {
      try {
        const form = new FormData();
        form.set("avatar", file);
        const result = file.size
          ? await saveCommunityAvatar(form)
          : await deleteCommunityAvatar();
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        setAvatarId(result.data.avatarId);
        onAccountChange?.(result.data);
        toast.success(
          result.data.avatarId
            ? "アイコンを保存しました。"
            : "アイコンを削除しました。",
        );
      } catch (cause) {
        toast.error(
          cause instanceof Error ? cause.message : "保存できませんでした。",
        );
      }
    });
  };

  return (
    <div className="space-y-3">
      {showProfile && (
        <section className="space-y-2">
          <h2 className="font-semibold">アイコン</h2>
          <div className="flex items-center gap-2">
            <AuthorAvatar
              author={{ publicName, avatarId }}
              className="size-12 text-xl"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="font-semibold"
              disabled={busy}
              onClick={() => avatarInput.current?.click()}
            >
              写真を選ぶ
            </Button>
            {avatarId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="font-semibold"
                disabled={busy}
                onClick={() => changeAvatar(new File([], "none"))}
              >
                削除
              </Button>
            )}
            <input
              ref={avatarInput}
              type="file"
              hidden
              accept="image/*,image/heic,image/heif,.heic,.heif"
              aria-label="アイコンの写真"
              onChange={event => {
                changeAvatar(event.target.files?.[0] ?? null);
                event.target.value = "";
              }}
            />
          </div>
        </section>
      )}
      {showProfile && (
        <form
          className="space-y-2"
          onSubmit={event => {
            event.preventDefault();
            if (busy) return;
            start(async () => {
              try {
                const result = await saveCommunityProfile(displayName);
                if (!result.ok) {
                  toast.error(result.error);
                  return;
                }
                const savedName =
                  result.data.publicName ?? DEFAULT_COMMUNITY_NAME;
                setPublicName(savedName);
                setDisplayName(savedName);
                onAccountChange?.(result.data);
                toast.success("表示名を保存しました。");
              } catch (cause) {
                toast.error(
                  cause instanceof Error
                    ? cause.message
                    : "保存できませんでした。",
                );
              }
            });
          }}
        >
          <Label htmlFor={nameInputId} className="font-semibold">
            表示名
          </Label>
          <div className="flex items-center gap-2">
            <Input
              id={nameInputId}
              placeholder={DEFAULT_COMMUNITY_NAME}
              maxLength={COMMUNITY_NAME_MAX_LENGTH}
              disabled={busy}
              className="min-w-0 text-sm"
              value={displayName}
              onChange={event => setDisplayName(event.target.value)}
            />
            <Button
              type="submit"
              className="shrink-0 font-semibold"
              disabled={busy}
            >
              保存
            </Button>
          </div>
        </form>
      )}
      {showProfile && email && (
        <section className="space-y-2">
          <h2 className="font-semibold">Google アカウント情報</h2>
          <p className="wrap-anywhere text-sm text-gray-600">{email}</p>
        </section>
      )}
      {showNotifications && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">
              通知{" "}
              {count > 0 && <span className="text-red-700">({count})</span>}
            </h2>
            <Button
              type="button"
              variant="link"
              className="h-8 px-1 text-sm font-semibold"
              disabled={busy}
              onClick={() =>
                start(async () => {
                  try {
                    const result = await markNotificationsRead();
                    if (!result.ok) {
                      toast.error(result.error);
                      return;
                    }
                    toast.success("通知をすべて既読にしました。");
                    await refresh();
                  } catch (cause) {
                    toast.error(
                      cause instanceof Error
                        ? cause.message
                        : "通知を更新できませんでした。",
                    );
                  }
                })
              }
            >
              すべて既読
            </Button>
          </div>
          {notes.length === 0 && (
            <p className="text-xs text-gray-600">通知はありません。</p>
          )}
          {notes.map(n => (
            <Link
              key={n.id}
              className="block rounded border border-gray-200 p-2 text-sm"
              href={`/community/post/${n.postId}`}
            >
              {notificationText(n.kind)} ·{" "}
              {new Date(n.createdAt).toLocaleString("ja-JP")}
              {!n.readAt && <b className="ml-2 text-sky-700">未読</b>}
            </Link>
          ))}
        </section>
      )}
      {showProfile && (
        <section className="space-y-2 border-t border-gray-200 pt-4">
          <h2 className="font-semibold text-red-800">アカウント削除</h2>
          <p className="text-xs text-gray-600">
            投稿・写真・リアクションなど、コミュニティのデータを削除します。
          </p>
          <Button
            type="button"
            variant="outline"
            className="border-red-700 font-semibold text-red-800"
            disabled={busy}
            onClick={() => {
              if (prompt("削除するには「削除」と入力してください") !== "削除")
                return;
              start(async () => {
                try {
                  const result = await deleteCommunityAccount("削除");
                  if (result.ok) location.href = BASE_PATH || "/";
                  else toast.error(result.error);
                } catch (cause) {
                  toast.error(
                    cause instanceof Error
                      ? cause.message
                      : "削除できませんでした。",
                  );
                }
              });
            }}
          >
            アカウントを削除
          </Button>
        </section>
      )}
    </div>
  );
}
