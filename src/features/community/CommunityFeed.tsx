"use client";

import { Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { FeedInput, PublicPost } from "@/features/community/contract";
import {
  correctionUrl,
  requestCorrection,
} from "@/features/corrections/correctionEvents";
import { cn } from "@/lib/utils";
import { getCommunityFeed } from "@/shared/queries/community";
import {
  communityComposerUrl,
  requestCommunityComposer,
} from "./composerEvents";
import { DayPostCard } from "./DayPostCard";
import { groupPostsByDay } from "./dayGroups";
import { useFeedModal } from "./feedModalContext";
import {
  type CommunityPeriod,
  getPeriodStart,
  todayInJapan,
} from "./mapOverlay";
import {
  highlightCommunityMapEntry,
  openCommunityMapPosts,
  postMapEntry,
} from "./mapPostStore";
import { PostBody, PostTargetTitle, postTargetTitle } from "./PostView";
import { usePhotosModal } from "./photosModalContext";
import { useProfileModal } from "./profileModalContext";

const PERIODS: Record<CommunityPeriod, string> = {
  all: "全期間",
  season: "今シーズン",
  "7d": "過去1週間",
  "3d": "過去3日",
};
// 表示期間を選ぶと、その期間の滑走日を開始・終了の日付欄に入れる
const periodRange = (period: CommunityPeriod) =>
  period === "all"
    ? { from: "", to: "" }
    : { from: getPeriodStart(period) ?? "", to: todayInJapan() };
// 日付欄を手で変えたときは、どの表示期間にも当たらなければ「期間指定」にする
const matchingPeriod = (from: string, to: string) =>
  (Object.keys(PERIODS) as CommunityPeriod[]).find(period => {
    const range = periodRange(period);
    return range.from === from && range.to === to;
  }) ?? "custom";
const KINDS = { "": "すべて", COURSE: "コース", LIFT: "リフト" } as const;
const SORTS = { observed: "滑走日順", created: "投稿日順" } as const;
const selectTriggerClass =
  "w-full min-w-0 bg-white px-1.5 text-xs data-[size=sm]:h-8";

function ToolbarSelect<T extends string>({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: T;
  /** 表示中の値だけに出す選択肢（期間指定など）があるので、全部そろっていなくてよい */
  items: Partial<Record<T, string>>;
  onChange: (value: T) => void;
}) {
  return (
    <Select
      value={value}
      items={items}
      onValueChange={next => onChange(next as T)}
    >
      <SelectTrigger
        size="sm"
        aria-label={label}
        className={selectTriggerClass}
      >
        <SelectValue className="min-w-0 truncate" />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start">
        {(Object.entries(items) as [T, string][]).map(([key, text]) => (
          <SelectItem key={key} value={key}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * 投稿を開く直前の一覧。投稿を開くと一覧は画面から外れて作り直されるので、
 * 閉じて戻ったときに、読み込み済みの投稿・絞り込みをそのまま出すのに使う。
 */
type SavedFeed = {
  savedAt: number;
  queryKey: string;
  posts: PublicPost[];
  nextCursor: string | null;
  sort: "observed" | "created";
  kind: keyof typeof KINDS;
  from: string;
  to: string;
};
const savedFeeds = new Map<string, SavedFeed>();
/** これより前に開いた投稿から戻ったときは、取り直す */
const SAVED_FEED_MAX_AGE_MS = 30 * 60 * 1000;

/** 初期一覧があれば表示し，利用者の条件変更後に投稿を取得し直す． */
export function CommunityFeed({
  resortId,
  resortIds,
  courseId,
  liftId,
  compact = false,
  hideHeading = false,
  openOnMap = false,
  correctable = false,
  initialFeed,
}: {
  resortId: string;
  /** 「〇〇も同時に表示」中に、一緒に並べる組のスキー場 */
  resortIds?: string[];
  courseId?: string;
  liftId?: string;
  /** コース・リフト詳細の中に出す短い一覧 */
  compact?: boolean;
  hideHeading?: boolean;
  /**
   * 投稿を押したとき、地図の印を押したときと同じ投稿の画面を開き、
   * 地図にその投稿の対象と場所を出す（スキー場詳細の「投稿」タブ）
   */
  openOnMap?: boolean;
  /** 「＋投稿」の右に、スキー場の情報を直す「情報を修正」を出す */
  correctable?: boolean;
  initialFeed?: Awaited<ReturnType<typeof getCommunityFeed>>;
}) {
  const router = useRouter();
  const openProfile = useProfileModal();
  const openFeed = useFeedModal();
  const openPhotos = usePhotosModal();
  // 投稿を開いて戻ってきたときは、開く前の一覧をそのまま出す
  const savedKey = JSON.stringify([resortId, resortIds, courseId, liftId]);
  const [saved] = useState(() => {
    const value = openOnMap ? savedFeeds.get(savedKey) : undefined;
    return value && Date.now() - value.savedAt < SAVED_FEED_MAX_AGE_MS
      ? value
      : null;
  });
  useEffect(() => {
    savedFeeds.delete(savedKey);
  }, [savedKey]);
  const [posts, setPosts] = useState<PublicPost[]>(
    saved?.posts ?? (initialFeed?.ok ? initialFeed.data.posts : []),
  );
  const [sort, setSort] = useState<"observed" | "created">(
    saved?.sort ?? "observed",
  );
  const [kind, setKind] = useState<keyof typeof KINDS>(saved?.kind ?? "");
  const [from, setFrom] = useState(saved?.from ?? "");
  const [to, setTo] = useState(saved?.to ?? "");
  const [nextCursor, setNextCursor] = useState<string | null>(
    saved
      ? saved.nextCursor
      : initialFeed?.ok
        ? initialFeed.data.nextCursor
        : null,
  );
  const [busy, setBusy] = useState(!saved && !initialFeed);
  const [failed, setFailed] = useState(!saved && initialFeed?.ok === false);
  const period = matchingPeriod(from, to);
  const query: FeedInput = {
    resortId,
    ...(resortIds?.length ? { resortIds } : {}),
    courseId,
    liftId,
    kind: kind || undefined,
    from: from || undefined,
    to: to || undefined,
    sort,
    // 同じ人・同じ滑走日・同じスキー場のまとまりを、ページの途中で割らずに受け取る
    group: true,
  };
  const queryKey = JSON.stringify(query);
  const serverQueryKey = JSON.stringify({
    resortId,
    sort: "observed",
    group: true,
  });
  const changedConditions = useRef(false);
  const pageRequest = useRef({ pending: false });
  // 戻ってきた一覧と同じ条件のあいだは取り直さない。条件を変えたら取り直す
  const keepsSaved = useRef(Boolean(saved));
  useEffect(() => {
    // 条件が変わったら，元の一覧の追加ページは採用しない．
    const activePageRequest = { pending: false };
    pageRequest.current = activePageRequest;
    if (keepsSaved.current && saved?.queryKey === queryKey) {
      changedConditions.current = true;
      return;
    }
    keepsSaved.current = false;
    if (queryKey !== serverQueryKey) changedConditions.current = true;
    if (initialFeed && !changedConditions.current) {
      setPosts(initialFeed.ok ? initialFeed.data.posts : []);
      setNextCursor(initialFeed.ok ? initialFeed.data.nextCursor : null);
      setFailed(!initialFeed.ok);
      setBusy(false);
      return;
    }
    let active = true;
    setBusy(true);
    setFailed(false);
    void getCommunityFeed(JSON.parse(queryKey) as FeedInput)
      .then(result => {
        if (!active) return;
        if (result.ok) {
          setPosts(result.data.posts);
          setNextCursor(result.data.nextCursor);
        } else {
          setFailed(true);
        }
        setBusy(false);
      })
      .catch(() => {
        // 圏外などで取得できないときは「読み込み中…」で止まらせない。
        if (active) {
          setFailed(true);
          setBusy(false);
        }
      });
    return () => {
      active = false;
    };
  }, [initialFeed, queryKey, saved, serverQueryKey]);
  // 地図の印を押したときと同じ画面で投稿を開く。閉じたらこの一覧に戻れるよう、
  // いまの一覧を覚えておく
  const openPost = (post: PublicPost, day?: PublicPost[]) => {
    const entry = postMapEntry(post);
    if (!entry) return;
    savedFeeds.set(savedKey, {
      savedAt: Date.now(),
      queryKey,
      posts,
      nextCursor,
      sort,
      kind,
      from,
      to,
    });
    openCommunityMapPosts(resortId, {
      key: `feed:${post.id}`,
      posts: [entry],
      day,
    });
    highlightCommunityMapEntry(resortId, entry);
  };
  const loadMore = () => {
    const request = pageRequest.current;
    if (!nextCursor || busy || request.pending) return;
    request.pending = true;
    void getCommunityFeed({ ...query, cursor: nextCursor })
      .then(result => {
        if (pageRequest.current === request && result.ok) {
          setPosts(all => [...all, ...result.data.posts]);
          setNextCursor(result.data.nextCursor);
        }
      })
      .catch(() => {
        /* 失敗しても「もっと見る」は残るので、再クリックで再試行できる。 */
      })
      .finally(() => {
        request.pending = false;
      });
  };
  const target = courseId
    ? { kind: "COURSE" as const, id: courseId }
    : liftId
      ? { kind: "LIFT" as const, id: liftId }
      : undefined;
  const postLink = (
    <Link
      className={cn(
        buttonVariants({ variant: "default", size: "sm" }),
        "shrink-0 gap-1",
      )}
      href={communityComposerUrl({ resortId, target })}
      onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        if (requestCommunityComposer({ resortId, target }))
          event.preventDefault();
      }}
    >
      <Plus className="size-3.5" strokeWidth={3} />
      投稿
    </Link>
  );
  const sortSelect = (
    <ToolbarSelect
      label="並び順"
      value={sort}
      items={SORTS}
      onChange={setSort}
    />
  );
  return (
    <section className="space-y-2" aria-label="みんなの投稿">
      {compact ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!hideHeading && <h3 className="font-semibold">みんなの投稿</h3>}
          <div className="flex items-center gap-2 text-xs">
            {courseId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openPhotos({ resortId, courseId })}
              >
                コースの写真
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openFeed(resortId)}
            >
              すべて見る
            </Button>
            {postLink}
          </div>
        </div>
      ) : (
        <div className="space-y-1">
          <div
            className={cn(
              "grid items-center gap-1",
              correctable
                ? "grid-cols-[repeat(2,minmax(0,1fr))_auto_auto]"
                : "grid-cols-[repeat(3,minmax(0,1fr))_auto]",
            )}
          >
            <ToolbarSelect<CommunityPeriod | "custom">
              label="表示期間"
              value={period}
              items={
                period === "custom"
                  ? { ...PERIODS, custom: "期間指定" }
                  : PERIODS
              }
              onChange={next => {
                if (next === "custom") return;
                const range = periodRange(next);
                setFrom(range.from);
                setTo(range.to);
              }}
            />
            <ToolbarSelect
              label="表示する項目"
              value={kind}
              items={KINDS}
              onChange={setKind}
            />
            {!correctable && sortSelect}
            {postLink}
            {correctable && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => {
                  if (!requestCorrection({ resortId }))
                    router.push(correctionUrl({ resortId }));
                }}
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                情報を修正
              </Button>
            )}
          </div>
          <div className="flex items-center gap-1 text-xs text-gray-600">
            <input
              aria-label="開始日"
              type="date"
              className="h-8 min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-1.5"
              value={from}
              max={to || undefined}
              onChange={event => setFrom(event.target.value)}
            />
            〜
            <input
              aria-label="終了日"
              type="date"
              className="h-8 min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-1.5"
              value={to}
              min={from || undefined}
              onChange={event => setTo(event.target.value)}
            />
            {/* 「情報を修正」を上の段に置く分、並び順は日付の右へ下ろす */}
            {correctable && (
              <div className="w-[5.75rem] shrink-0">{sortSelect}</div>
            )}
          </div>
        </div>
      )}
      {busy ? (
        <p className="text-xs text-gray-500">読み込み中…</p>
      ) : failed ? (
        <p className="text-sm text-gray-500">投稿を読み込めませんでした。</p>
      ) : posts.length === 0 ? (
        <p className="text-sm text-gray-500">まだ投稿はありません。</p>
      ) : (
        <div className="space-y-2">
          {groupPostsByDay(posts)
            .slice(0, compact ? 2 : undefined)
            .map(group => (
              <PostGroupCard
                key={group.key}
                posts={group.posts}
                showResort={Boolean(resortIds?.length)}
                onAuthorClick={openProfile}
                onSelect={
                  openOnMap ? post => openPost(post, group.posts) : undefined
                }
              />
            ))}
        </div>
      )}
      {!compact && nextCursor && (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={loadMore}
        >
          もっと見る
        </Button>
      )}
    </section>
  );
}

/**
 * まとまり1つ分のカード。1件だけなら投稿そのもの、2件以上なら写真を並べた
 * まとめのカードを出す。
 */
export function PostGroupCard({
  posts,
  showResort = true,
  onSelect,
  onAuthorClick,
}: {
  /** 同じ人・同じ滑走日・同じスキー場の投稿 */
  posts: PublicPost[];
  showResort?: boolean;
  onSelect?: (post: PublicPost) => void;
  onAuthorClick?: (authorId: string) => void;
}) {
  const [only] = posts;
  if (!only) return null;
  if (posts.length > 1)
    return (
      <DayPostCard
        posts={posts}
        showResort={showResort}
        onSelect={onSelect}
        onAuthorClick={onAuthorClick}
      />
    );
  return (
    <PostCard
      post={only}
      showResort={showResort}
      onSelect={onSelect && (() => onSelect(only))}
      onAuthorClick={onAuthorClick}
    />
  );
}

export function PostCard({
  post,
  showResort = true,
  onSelect,
  onAuthorClick,
}: {
  post: PublicPost;
  /** スキー場の中の一覧ではスキー場名を出さない */
  showResort?: boolean;
  /** 押すと投稿を開き、地図に対象を出す。リンクや写真を押したときは呼ばない */
  onSelect?: () => void;
  /** 投稿者を押したときの処理 (その人のほかの投稿を開く) */
  onAuthorClick?: (authorId: string) => void;
}) {
  // 投稿1件は1項目。地図で開いた投稿と同じく、種類と対象名を見出しにする
  const entry = post.entries.length === 1 ? post.entries[0] : null;
  const title = entry ? postTargetTitle(entry, entry.itemType) : null;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: キーボードでは下の「投稿を開く」ボタンで同じ操作ができる
    <article
      className={cn(
        "rounded-lg border border-gray-200 p-3 text-sm",
        onSelect && "cursor-pointer",
      )}
      onClick={event => {
        if (!onSelect) return;
        if (
          (event.target as HTMLElement).closest(
            "a,button,input,select,textarea,form",
          )
        )
          return;
        onSelect();
      }}
    >
      {showResort && (
        <p className="truncate text-xs text-slate-500">{post.resortName}</p>
      )}
      {title && (
        <h3 className="mb-2 min-w-0 truncate text-base leading-snug font-semibold text-gray-900 font-heading">
          <PostTargetTitle title={title} />
        </h3>
      )}
      <PostBody post={post} onAuthorClick={onAuthorClick} />
      {onSelect && (
        <button
          type="button"
          className="sr-only focus:not-sr-only focus:text-xs"
          onClick={onSelect}
        >
          投稿を開く
        </button>
      )}
    </article>
  );
}
