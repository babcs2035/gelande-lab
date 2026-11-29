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
import type {
  FeedInput,
  PublicPost,
  PublicReportEntry,
} from "@/features/community/contract";
import {
  correctionUrl,
  requestCorrection,
} from "@/features/corrections/correctionEvents";
import type { SelectedMapFeature } from "@/features/map/types";
import { cn } from "@/lib/utils";
import { getCommunityFeed } from "@/shared/queries/community";
import {
  communityComposerUrl,
  highlightCommunityPost,
  requestCommunityComposer,
} from "./composerEvents";
import { useFeedModal } from "./feedModalContext";
import {
  type CommunityPeriod,
  getPeriodStart,
  todayInJapan,
} from "./mapOverlay";
import { PostReactions } from "./PostReactions";
import { usePhotosModal } from "./photosModalContext";
import { useProfileModal } from "./profileModalContext";
import { ReportSections } from "./ReportSections";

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

// 投稿の対象（コース・リフト）と場所を、地図に強調表示する形にする
function mapHighlight(entry: PublicReportEntry | undefined) {
  if (!entry) return null;
  const feature: SelectedMapFeature | null =
    entry.kind === "LIFT" && entry.liftId
      ? { kind: "lift", id: entry.liftId }
      : entry.courseId
        ? { kind: "course", id: entry.courseId }
        : null;
  const point: [number, number] | null =
    entry.latitude != null && entry.longitude != null
      ? [entry.longitude, entry.latitude]
      : null;
  return feature || point ? { feature, point, kind: entry.kind } : null;
}

/** 初期一覧があれば表示し，利用者の条件変更後に投稿を取得し直す． */
export function CommunityFeed({
  resortId,
  resortIds,
  courseId,
  liftId,
  compact = false,
  hideHeading = false,
  highlightOnMap = false,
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
  /** 投稿を押したとき、地図にその投稿の対象と場所を出す */
  highlightOnMap?: boolean;
  /** 「＋投稿」の右に、スキー場の情報を直す「情報を修正」を出す */
  correctable?: boolean;
  initialFeed?: Awaited<ReturnType<typeof getCommunityFeed>>;
}) {
  const router = useRouter();
  const openProfile = useProfileModal();
  const openFeed = useFeedModal();
  const openPhotos = usePhotosModal();
  const [posts, setPosts] = useState<PublicPost[]>(
    initialFeed?.ok ? initialFeed.data.posts : [],
  );
  const [sort, setSort] = useState<"observed" | "created">("observed");
  const [kind, setKind] = useState<keyof typeof KINDS>("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [nextCursor, setNextCursor] = useState<string | null>(
    initialFeed?.ok ? initialFeed.data.nextCursor : null,
  );
  const [busy, setBusy] = useState(!initialFeed);
  const [failed, setFailed] = useState(initialFeed?.ok === false);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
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
  };
  const queryKey = JSON.stringify(query);
  const serverQueryKey = JSON.stringify({ resortId, sort: "observed" });
  const changedConditions = useRef(false);
  const pageRequest = useRef({ pending: false });
  useEffect(() => {
    // 条件が変わったら，元の一覧の追加ページは採用しない．
    const activePageRequest = { pending: false };
    pageRequest.current = activePageRequest;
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
  }, [initialFeed, queryKey, serverQueryKey]);
  useEffect(() => {
    if (!highlightOnMap) return;
    const post = posts.find(item => item.id === selectedPostId);
    highlightCommunityPost(resortId, mapHighlight(post?.entries[0]));
  }, [highlightOnMap, posts, resortId, selectedPostId]);
  // 一覧を離れたら地図の強調を消す
  useEffect(
    () => () => {
      if (highlightOnMap) highlightCommunityPost(resortId, null);
    },
    [highlightOnMap, resortId],
  );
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
          {posts.slice(0, compact ? 2 : undefined).map(post => (
            <PostCard
              key={post.id}
              post={post}
              showResort={Boolean(resortIds?.length)}
              selected={highlightOnMap && post.id === selectedPostId}
              onAuthorClick={openProfile}
              onSelect={
                highlightOnMap
                  ? () =>
                      setSelectedPostId(current =>
                        current === post.id ? null : post.id,
                      )
                  : undefined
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

export function PostCard({
  post,
  showResort = true,
  selected = false,
  onSelect,
  onAuthorClick,
}: {
  post: PublicPost;
  /** スキー場の中の一覧ではスキー場名を出さない */
  showResort?: boolean;
  selected?: boolean;
  /** 押すと地図に対象を出す。リンクや写真を押したときは呼ばない */
  onSelect?: () => void;
  /** 著者名を押したときの処理。渡すとページ遷移せずこの関数を呼ぶ */
  onAuthorClick?: (authorId: string) => void;
}) {
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: キーボードでは下の「地図に表示」ボタンで同じ操作ができる
    <article
      className={cn(
        "rounded-lg border p-3 text-sm",
        onSelect && "cursor-pointer",
        selected ? "border-blue-600 ring-1 ring-blue-600" : "border-gray-200",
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
        <div className="mb-1 font-semibold">
          現地レポート
          <span className="ml-1 text-xs font-normal text-slate-500">
            {post.resortName}
          </span>
        </div>
      )}
      <div className="flex items-baseline justify-between gap-2">
        {onAuthorClick ? (
          <button
            type="button"
            className="min-w-0 truncate text-sm font-bold text-gray-900 hover:underline md:text-base"
            onClick={() => onAuthorClick(post.author.id)}
          >
            {post.author.publicName}
          </button>
        ) : (
          <Link
            className="min-w-0 truncate text-sm font-bold text-gray-900 hover:underline md:text-base"
            href={`/profile/${encodeURIComponent(post.author.id)}`}
          >
            {post.author.publicName}
          </Link>
        )}
        <time className="shrink-0 text-xs text-gray-500 tabular-nums">
          <span className="mr-1 text-gray-400">滑走日時</span>
          {post.observedOn} {post.observedTime}
        </time>
      </div>
      <div className="mt-1.5">
        <ReportSections entries={post.entries} bare />
      </div>
      <PostReactions post={post} />
      {onSelect && (
        <button
          type="button"
          aria-pressed={selected}
          className="sr-only focus:not-sr-only focus:text-xs"
          onClick={onSelect}
        >
          地図に表示
        </button>
      )}
    </article>
  );
}
