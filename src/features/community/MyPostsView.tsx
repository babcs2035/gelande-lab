"use client";

import { Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { deletePost, startCommunityLogin } from "@/features/community/actions";
import { communityComposerUrl } from "@/features/community/composerEvents";
import type { OwnPost } from "@/features/community/contract";
import {
  dayReportsPath,
  dayShareText,
  formatObservedOn,
} from "@/features/community/dayShare";
import { PostReactions } from "@/features/community/PostReactions";
import { ReportSections } from "@/features/community/ReportSections";
import { ShareDayButton } from "@/features/community/ShareDayButton";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { DetailButton } from "@/shared/components/DetailButton";
import { LoadingSpinner } from "@/shared/components/LoadingSpinner";
import {
  getCommunityAccount,
  getMyPosts,
  getPostDetail,
} from "@/shared/queries/community";
import { BASE_PATH } from "@/shared/utils/basePath";

/** 滑走日（新しい順）ごとにまとめる。入力が滑走日の新しい順なので順序を保つ。 */
function groupByDay(posts: OwnPost[]) {
  const days = new Map<string, OwnPost[]>();
  for (const post of posts) {
    const list = days.get(post.observedOn);
    if (list) list.push(post);
    else days.set(post.observedOn, [post]);
  }
  return [...days.entries()];
}

/**
 * 自分の投稿一覧の本体。見出し（PanelHeader）を持たないため、
 * アカウント dialog のタブ内や単独ページで同じ中身を使える。
 */
export function MyPostsView({
  onViewDay,
  onEdit,
  editedPost,
  initial,
}: {
  onViewDay?: (authorId: string, observedOn: string) => void;
  /** 指定すると、画面を移らずに編集を開く（閉じたら一覧へ戻る） */
  onEdit?: (post: OwnPost) => void;
  /** 編集から戻ったとき、その投稿だけ読み直す（一覧とスクロール位置は保つ） */
  editedPost?: { id: string; token: number } | null;
  initial?: Awaited<ReturnType<typeof getMyPosts>>;
}) {
  const router = useRouter();
  const [posts, setPosts] = useState<OwnPost[]>(
    initial?.ok ? initial.data.posts : [],
  );
  const [nextCursor, setNextCursor] = useState<string | null>(
    initial?.ok ? initial.data.nextCursor : null,
  );
  const [loading, setLoading] = useState(!initial?.ok);
  const [loadingMore, setLoadingMore] = useState(false);
  // ログイン画面へ移るまでのあいだ、「投稿はありません」を出さない
  const [redirecting, setRedirecting] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<OwnPost | null>(null);
  const [deleteErrors, setDeleteErrors] = useState<Record<string, string>>({});

  const load = useCallback(
    async (cursor?: string, prefetched?: typeof initial) => {
      try {
        const result = prefetched ?? (await getMyPosts(cursor));
        if (result.ok) {
          setPosts(current =>
            cursor ? [...current, ...result.data.posts] : result.data.posts,
          );
          setNextCursor(result.data.nextCursor);
          return;
        }
        // 未ログインならログインへ進める
        const account = await getCommunityAccount();
        if (account.ok && !account.data) {
          setRedirecting(true);
          void startCommunityLogin(`${BASE_PATH}/account/posts`);
          return;
        }
        setError(result.error);
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : "投稿を読み込めませんでした。",
        );
      }
    },
    [],
  );

  const editedId = editedPost?.id;
  const editedToken = editedPost?.token;
  useEffect(() => {
    if (!editedId || !editedToken) return;
    let alive = true;
    void getPostDetail(editedId)
      .then(result => {
        if (!alive || !result.ok) return;
        const fresh = result.data.post;
        setPosts(current =>
          current.map(post =>
            post.id === fresh.id ? { ...fresh, status: post.status } : post,
          ),
        );
      })
      .catch(() => {
        /* 読み直せなくても一覧はそのまま使える */
      });
    return () => {
      alive = false;
    };
  }, [editedId, editedToken]);

  const reload = useCallback(() => {
    setError("");
    setLoading(true);
    void load().finally(() => setLoading(false));
  }, [load]);
  useEffect(() => {
    if (!initial) reload();
    else if (!initial.ok)
      void load(undefined, initial).finally(() => setLoading(false));
  }, [initial, load, reload]);

  const more = () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    void load(nextCursor).finally(() => setLoadingMore(false));
  };

  const remove = async (post: OwnPost) => {
    try {
      const result = await deletePost(post.id, post.version);
      if (result.ok) setPosts(current => current.filter(p => p.id !== post.id));
      else
        setDeleteErrors(current => ({ ...current, [post.id]: result.error }));
    } catch (cause) {
      setDeleteErrors(current => ({
        ...current,
        [post.id]:
          cause instanceof Error ? cause.message : "削除できませんでした。",
      }));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col text-sm font-sans">
      <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-4">
        <div className="space-y-3">
          {loading || redirecting ? (
            <LoadingSpinner className="h-48 rounded-lg" />
          ) : error ? (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
              <Button type="button" variant="outline" onClick={reload}>
                再試行
              </Button>
            </div>
          ) : posts.length === 0 ? (
            <p className="text-sm text-gray-600">まだ投稿はありません。</p>
          ) : (
            <>
              {groupByDay(posts).map(([observedOn, dayPosts]) => {
                const visible = dayPosts.filter(
                  post => post.status === "VISIBLE",
                );
                return (
                  <section key={observedOn} className="space-y-2">
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold whitespace-nowrap">
                        {formatObservedOn(observedOn)}
                      </h2>
                      <span className="text-xs whitespace-nowrap text-gray-500">
                        {dayPosts.length}件
                      </span>
                      {visible.length > 0 && (
                        <div className="ml-auto flex items-center gap-1.5">
                          <DetailButton
                            compact
                            onClick={() =>
                              onViewDay
                                ? onViewDay(dayPosts[0].author.id, observedOn)
                                : router.push(
                                    dayReportsPath(
                                      dayPosts[0].author.id,
                                      observedOn,
                                    ),
                                  )
                            }
                          >
                            地図で見る
                          </DetailButton>
                          <ShareDayButton
                            authorId={dayPosts[0].author.id}
                            observedOn={observedOn}
                            text={dayShareText(visible, observedOn)}
                            // 見出しの横なので「地図で見る」と同じ高さにする
                            className="h-6 rounded-full px-2"
                          />
                        </div>
                      )}
                    </div>
                    {dayPosts.map(post => (
                      <article
                        key={post.id}
                        className="rounded-lg border border-gray-200 p-3 text-sm"
                      >
                        <div className="flex items-center gap-1.5">
                          <Link
                            href={`/${encodeURIComponent(post.resortId)}`}
                            className="min-w-0 truncate text-sm font-bold underline"
                          >
                            {post.resortName}
                          </Link>
                          {post.status === "HIDDEN" && (
                            <Badge className="shrink-0 bg-amber-100 text-amber-800">
                              非表示（確認中）
                            </Badge>
                          )}
                          <span className="ml-auto flex shrink-0 items-center gap-1">
                            <time className="text-xs text-gray-500 tabular-nums">
                              {post.observedTime}
                            </time>
                            {post.status === "VISIBLE" && (
                              <Button
                                variant="outline"
                                className="h-7 gap-1 px-2 text-xs whitespace-nowrap"
                                onClick={() =>
                                  onEdit
                                    ? onEdit(post)
                                    : router.push(
                                        communityComposerUrl({
                                          resortId: post.resortId,
                                          postId: post.id,
                                        }),
                                      )
                                }
                              >
                                <Pencil className="size-3.5" />
                                編集
                              </Button>
                            )}
                            <Button
                              variant="outline"
                              className="h-7 gap-1 px-2 text-xs whitespace-nowrap"
                              onClick={() => setDeleting(post)}
                            >
                              <Trash2 className="size-3.5" />
                              削除
                            </Button>
                          </span>
                        </div>
                        <ReportSections entries={post.entries} bare />
                        <PostReactions post={post} />
                        {deleteErrors[post.id] && (
                          <p role="alert" className="mt-1 text-xs text-red-700">
                            {deleteErrors[post.id]}
                          </p>
                        )}
                      </article>
                    ))}
                  </section>
                );
              })}
              {nextCursor && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={loadingMore}
                  className="w-full"
                  onClick={more}
                >
                  {loadingMore ? "読み込み中…" : "もっと見る"}
                </Button>
              )}
            </>
          )}
          <ConfirmDialog
            open={deleting !== null}
            onOpenChange={open => {
              if (!open) setDeleting(null);
            }}
            title="投稿を削除"
            description="この投稿と写真を削除します。元に戻せません。"
            confirmLabel="削除する"
            className="z-[1000]"
            overlayClassName="z-[999]"
            onConfirm={() => {
              if (deleting) void remove(deleting);
            }}
          />
        </div>
      </div>
    </div>
  );
}
