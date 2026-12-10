"use client";

import Image from "next/image";
import { type CSSProperties, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DetailButton } from "@/shared/components/DetailButton";
import { LoadingSpinner } from "@/shared/components/LoadingSpinner";
import { PanelCloseButton } from "@/shared/components/PanelCloseButton";
import { getDayReports } from "@/shared/queries/community";
import { BASE_PATH } from "@/shared/utils/basePath";
import { EntryListMark } from "./CommunityKindIcon";
import {
  type ActionResult,
  ENTRY_KINDS,
  type PublicMapEntry,
  type PublicPost,
} from "./contract";
import { DayPhotoStrip } from "./DayPhotoStrip";
import { dayGroupKey, groupPostsByDay } from "./dayGroups";
import { postMapEntry, setCommunityMapFocus } from "./mapPostStore";
import { PostBody, PostTargetTitle, postTargetTitle } from "./PostView";
import { useProfileModal } from "./profileModalContext";
import { reportTimeText } from "./reportTime";

type PreviewDetail = { post: PublicPost };
/** 開いた投稿と同じまとまり（同じ人・同じ滑走日・同じスキー場）の投稿 */
type DayPosts = { key: string; posts: PublicPost[] };
const pickDay = (posts: readonly PublicPost[], key: string) =>
  groupPostsByDay(posts).find(group => group.key === key)?.posts ?? [];

export function CommunityMapPreview({
  posts,
  onSelect,
  onClose,
  targetDetail,
  initialSelectedId,
  dayPosts,
  className,
  style,
}: {
  posts: PublicMapEntry[];
  /** 開く投稿と同じまとまりの投稿が手元にあるとき。無ければ取りに行く */
  dayPosts?: PublicPost[];
  /** 同じ場所に複数あるとき、一覧ではなくこの1件を開いた状態で出す */
  initialSelectedId?: string;
  onSelect: (entry: PublicMapEntry) => void;
  onClose: () => void;
  /**
   * 投稿のコース・リフトの詳細を開く処理。開けないとき (地図に無い対象・コブ単体など) は null。
   * 渡さなければ「詳細」を出さない。
   */
  targetDetail?: (entry: PublicMapEntry) => (() => void) | null;
  /** 既定はコース詳細と同じく、置かれた場所いっぱいのパネル */
  className?: string;
  style?: CSSProperties;
}) {
  const openProfile = useProfileModal();
  const [selected, setSelected] = useState<PublicMapEntry | null>(
    () => posts.find(entry => entry.id === initialSelectedId) ?? null,
  );
  const [detail, setDetail] = useState<PreviewDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [day, setDay] = useState<DayPosts | null>(null);
  // 写真の帯で選んだ、同じまとまりの別の投稿
  const [siblingId, setSiblingId] = useState<string | null>(null);
  const [reactions, setReactions] = useState<
    Record<string, PublicPost["reactions"]>
  >({});
  const effectiveSelected = selected ?? (posts.length === 1 ? posts[0] : null);
  const selectedEntryId = effectiveSelected?.id;
  const fetchKey = effectiveSelected
    ? `${effectiveSelected.postId}#${retryKey}`
    : null;
  const showingList = posts.length > 1 && selected === null;

  useEffect(() => {
    if (!fetchKey || !selectedEntryId) {
      setDetail(null);
      setError(null);
      setLoading(false);
      return;
    }
    let active = true;
    setDetail(null);
    setSiblingId(null);
    setError(null);
    setLoading(true);
    void fetch(
      `${BASE_PATH}/api/community/map?postId=${encodeURIComponent(fetchKey.slice(0, fetchKey.lastIndexOf("#")))}`,
      { cache: "no-store" },
    )
      .then(response => {
        if (!response.ok) throw new Error("投稿を読み込めませんでした。");
        return response.json() as Promise<ActionResult<PreviewDetail>>;
      })
      .then(result => {
        if (!active) return;
        if (!result.ok) {
          setError(result.error);
          return;
        }
        if (
          !result.data.post.entries.some(entry => entry.id === selectedEntryId)
        ) {
          setError("投稿内容が見つかりませんでした。");
          return;
        }
        setDetail(result.data);
      })
      .catch(() => {
        if (active) setError("投稿を読み込めませんでした。");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchKey, selectedEntryId]);

  // 開いた投稿と同じ人・同じ滑走日・同じスキー場の投稿を、写真の帯に並べる
  const loadedPost = detail?.post;
  const dayKey = loadedPost ? dayGroupKey(loadedPost) : null;
  const dayReady = day !== null && day.key === dayKey;
  const loadedPostId = loadedPost?.id;
  const loadedAuthorId = loadedPost?.author.id;
  const loadedObservedOn = loadedPost?.observedOn;
  useEffect(() => {
    if (!dayKey || !loadedPostId || !loadedAuthorId || !loadedObservedOn)
      return;
    if (dayReady) return;
    const known = pickDay(dayPosts ?? [], dayKey);
    if (known.some(post => post.id === loadedPostId)) {
      setDay({ key: dayKey, posts: known });
      return;
    }
    let active = true;
    void getDayReports(loadedAuthorId, loadedObservedOn)
      .then(result => {
        if (active)
          setDay({
            key: dayKey,
            posts: result.ok ? pickDay(result.data.posts, dayKey) : [],
          });
      })
      .catch(() => {
        // まとまりを取れなくても、開いた1件はそのまま読める
        if (active) setDay({ key: dayKey, posts: [] });
      });
    return () => {
      active = false;
    };
  }, [
    dayKey,
    dayReady,
    dayPosts,
    loadedPostId,
    loadedAuthorId,
    loadedObservedOn,
  ]);
  const siblings =
    dayReady &&
    day.posts.length > 1 &&
    day.posts.some(post => post.id === loadedPostId)
      ? day.posts
      : null;
  const sibling = siblingId
    ? siblings?.find(post => post.id === siblingId)
    : undefined;

  const choose = (entry: PublicMapEntry) => {
    setSelected(entry);
    onSelect(entry);
  };
  const backToList = () => {
    setSelected(null);
    setDetail(null);
    setError(null);
  };
  const chooseSibling = (post: PublicPost) => {
    const entry = postMapEntry(post);
    if (!entry) return;
    setSiblingId(post.id === loadedPostId ? null : post.id);
    onSelect(entry);
  };
  const matchingEntry = loadedPost?.entries.find(
    entry => entry.id === effectiveSelected?.id,
  );
  // 出している投稿。帯で別の1枚を選んだら、その投稿に替わる
  const shownSource = sibling ?? loadedPost;
  const activePost = shownSource && {
    ...shownSource,
    reactions: reactions[shownSource.id] ?? shownSource.reactions,
  };
  const shownEntries = sibling
    ? sibling.entries
    : matchingEntry
      ? [matchingEntry]
      : [];
  const shownMapEntry = sibling ? postMapEntry(sibling) : effectiveSelected;
  const title = shownMapEntry
    ? postTargetTitle(shownMapEntry, shownEntries[0]?.itemType)
    : null;
  const openTarget = shownMapEntry
    ? (targetDetail?.(shownMapEntry) ?? null)
    : null;
  // 地図は、同じまとまり以外の印を薄くし、いま出している1件の印を囲む
  const focusResortId = loadedPost?.resortId;
  const focusEntryId = shownMapEntry?.id;
  const focusPostIds = siblings?.map(post => post.id).join("\u0000");
  useEffect(() => {
    if (!focusResortId || !focusEntryId || !focusPostIds) return;
    setCommunityMapFocus(focusResortId, {
      postIds: new Set(focusPostIds.split("\u0000")),
      entryId: focusEntryId,
    });
    return () => setCommunityMapFocus(focusResortId, null);
  }, [focusResortId, focusEntryId, focusPostIds]);
  const bodyReady = Boolean(activePost) && !loading && !error && dayReady;
  return (
    <section
      role="dialog"
      aria-label="地図の投稿"
      className={cn(
        "flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-white",
        className,
      )}
      style={style}
    >
      {/* 見出しと × はコース・リフトの詳細（FinalizedFeatureDetail）と揃える */}
      <header
        // スマホの下シートを畳んだとき、この見出しまでが残る
        data-sheet-peek="true"
        className="flex shrink-0 min-w-0 items-center gap-2 border-b border-border px-3 py-2.5 md:px-4"
      >
        {selected && posts.length > 1 && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="shrink-0"
            aria-label="投稿一覧に戻る"
            onClick={backToList}
          >
            ‹
          </Button>
        )}
        <h2 className="min-w-0 flex-1 truncate text-base leading-snug font-semibold text-gray-900 font-heading md:text-lg">
          {showingList || !title ? (
            "この場所の投稿"
          ) : (
            <PostTargetTitle title={title} />
          )}
        </h2>
        {!showingList && title && openTarget && (
          <DetailButton
            compact
            aria-label={`${title.name || title.kind}の詳細を開く`}
            onClick={openTarget}
          />
        )}
        <PanelCloseButton label="閉じる" onClose={onClose} />
      </header>

      {showingList ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {posts.map(entry => (
            <button
              type="button"
              key={entry.id}
              className="flex w-full min-w-0 items-center gap-2 border-b border-gray-200 px-3 py-2 text-left last:border-b-0 hover:bg-slate-50 md:px-4"
              onClick={() => choose(entry)}
            >
              {entry.photo && (
                <Image
                  className="size-10 shrink-0 rounded object-cover"
                  src={`${BASE_PATH}/api/community/photos/${encodeURIComponent(entry.photo.id)}?size=thumb`}
                  alt=""
                  width={entry.photo.width}
                  height={entry.photo.height}
                  unoptimized
                />
              )}
              {!entry.photo && (
                <span className="flex size-10 shrink-0 items-center justify-center rounded bg-slate-100 text-slate-900">
                  <EntryListMark entry={entry} className="size-5" />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-800 md:text-base">
                  {ENTRY_KINDS[entry.kind]}・{entry.targetName}
                  {(entry.kind === "COURSE" || entry.kind === "LIFT") &&
                  entry.latitude === null &&
                  entry.longitude === null
                    ? "・全体"
                    : ""}
                  {entry.photoCount > 1 && ` · 写真${entry.photoCount}枚`}
                </span>
                <span className="block truncate text-xs text-slate-500 tabular-nums md:text-sm">
                  {entry.observedTime
                    ? reportTimeText(entry.observedOn, entry.observedTime, "")
                        .observed
                    : entry.observedOn}
                  {entry.authorName && ` · ${entry.authorName}`}
                </span>
              </span>
              <span className="shrink-0 text-slate-400" aria-hidden="true">
                ›
              </span>
            </button>
          ))}
        </div>
      ) : (
        <>
          {bodyReady && activePost && siblings && (
            <DayPhotoStrip
              posts={siblings}
              selectedId={activePost.id}
              onSelect={chooseSibling}
            />
          )}
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-3 md:p-4">
            {effectiveSelected &&
              (loading || (loadedPost && !error && !dayReady)) && (
                <LoadingSpinner
                  text="読み込み中…"
                  className="min-h-24 bg-white [&_svg]:size-8 [&_p]:text-xs"
                />
              )}
            {effectiveSelected && error && !loading && (
              <div className="flex min-h-24 flex-col items-center justify-center gap-2 text-center">
                <p className="text-xs text-slate-600">{error}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRetryKey(value => value + 1)}
                >
                  再試行
                </Button>
              </div>
            )}
            {effectiveSelected && bodyReady && activePost && (
              <PostBody
                key={activePost.id}
                post={activePost}
                entries={shownEntries}
                onAuthorClick={openProfile}
                onReactionsChange={next =>
                  setReactions(all => ({ ...all, [activePost.id]: next }))
                }
              />
            )}
          </div>
        </>
      )}
    </section>
  );
}
