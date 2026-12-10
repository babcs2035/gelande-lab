"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { AuthorAvatar } from "./AuthorAvatar";
import {
  ENTRY_KINDS,
  type PublicMapEntry,
  type PublicPost,
  type PublicReportEntry,
} from "./contract";
import { PostReactions } from "./PostReactions";
import { PostReportButton } from "./PostReportButton";
import { ReportSections } from "./ReportSections";
import { reportTimeText } from "./reportTime";

/** 見出しの「コース ウォール・ストリート」。種類は小さく、名前を主役にする */
export function postTargetTitle(
  entry: Pick<PublicMapEntry, "kind" | "targetName">,
  itemType?: string | null,
) {
  const kind = ENTRY_KINDS[entry.kind];
  return {
    kind: itemType ? `${kind}・${itemType}` : kind,
    name: entry.targetName === kind ? "" : entry.targetName,
  };
}

/** 種類と対象名。地図の投稿の見出しと、一覧のカードの見出しで同じ形にする */
export function PostTargetTitle({
  title,
}: {
  title: { kind: string; name: string };
}) {
  return (
    <>
      <span className="mr-1.5 text-sm font-medium text-slate-500">
        {title.kind}
      </span>
      {title.name}
    </>
  );
}

/** 投稿者のアイコン・名前と、その下の「12/6(日) 11:40 滑走 / 11:44 投稿」 */
export function PostAuthorLine({
  post,
  times = reportTimeText(post.observedOn, post.observedTime, post.createdAt),
  onAuthorClick,
}: {
  post: PublicPost;
  /** まとまりのカードでは、滑走した時刻の幅といちばん新しい投稿の時刻を渡す */
  times?: { observed: string; posted: string | null };
  onAuthorClick?: (authorId: string) => void;
}) {
  const content = (
    <>
      <AuthorAvatar author={post.author} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-bold text-slate-900 md:text-base">
          {post.author.publicName}
        </span>
        <span className="block truncate text-xs text-slate-500 tabular-nums md:text-sm">
          <time dateTime={`${post.observedOn}T${post.observedTime}`}>
            {times.observed}
          </time>{" "}
          滑走
          {times.posted && (
            <>
              {" / "}
              <time dateTime={post.createdAt}>{times.posted}</time> 投稿
            </>
          )}
        </span>
      </span>
    </>
  );
  const className =
    "flex max-w-full min-w-0 items-center gap-2 rounded-md text-left outline-offset-2";
  // 押すと、その人のほかの投稿を開く
  return onAuthorClick ? (
    <button
      type="button"
      className={cn(className, "hover:opacity-80")}
      aria-label={`${post.author.publicName}さんの投稿を見る`}
      onClick={() => onAuthorClick(post.author.id)}
    >
      {content}
    </button>
  ) : (
    <div className={className}>{content}</div>
  );
}

/**
 * 投稿1件の本文。投稿者 → 状況・内容 → 横幅いっぱいの写真 → リアクションと通報。
 * 地図で開いた投稿と、投稿の一覧のカードで同じものを使う。
 */
export function PostBody({
  post,
  entries = post.entries,
  onAuthorClick,
  trailing,
  onReactionsChange,
}: {
  post: PublicPost;
  /** 出す項目。既定は投稿の全項目 */
  entries?: PublicReportEntry[];
  onAuthorClick?: (authorId: string) => void;
  /** 押したリアクションが保存されたときに、新しい件数を知らせる */
  onReactionsChange?: (reactions: PublicPost["reactions"]) => void;
  /** リアクションの行の右端。既定は通報 */
  trailing?: ReactNode;
}) {
  return (
    <div className="space-y-2.5">
      <PostAuthorLine post={post} onAuthorClick={onAuthorClick} />
      <ReportSections
        entries={entries}
        bare
        // 1項目なら種類と対象名は見出しに出ている
        hideTitle={entries.length === 1}
        photoLayout="full"
      />
      <PostReactions
        post={post}
        showPostedAt={false}
        onChange={onReactionsChange}
        trailing={trailing ?? <PostReportButton postId={post.id} />}
      />
    </div>
  );
}
