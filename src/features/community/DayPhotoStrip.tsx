"use client";

import Image from "next/image";
import { cn } from "@/lib/utils";
import { BASE_PATH } from "@/shared/utils/basePath";
import { EntryListMark } from "./CommunityKindIcon";
import type { PublicPost } from "./contract";

const thumbUrl = (id: string) =>
  `${BASE_PATH}/api/community/photos/${encodeURIComponent(id)}?size=thumb`;
const scrollSelectedIntoView = (element: HTMLElement | null) =>
  element?.scrollIntoView({ block: "nearest", inline: "nearest" });

/**
 * 開いた投稿と同じまとまり（同じ人・同じ滑走日・同じスキー場）の写真の帯。
 * 滑走した時刻の順に並べ、押した1枚に切り替える。左に「2/8」で位置を出す。
 * 見た目は投稿画面の写真の帯と揃える。
 */
export function DayPhotoStrip({
  posts,
  selectedId,
  onSelect,
}: {
  posts: PublicPost[];
  selectedId: string;
  onSelect: (post: PublicPost) => void;
}) {
  const index = posts.findIndex(post => post.id === selectedId);
  return (
    <div className="flex shrink-0 min-w-0 items-center gap-2 border-b border-border py-1.5 pl-3 md:pl-4">
      <span className="shrink-0 text-xs text-slate-500 tabular-nums md:text-sm">
        {index + 1}/{posts.length}
      </span>
      <div className="flex min-w-0 flex-1 scroll-px-1 gap-1.5 overflow-x-auto overscroll-x-contain px-1 py-1 pr-3 md:pr-4">
        {posts.map(post => {
          const entry = post.entries[0];
          if (!entry) return null;
          const selected = post.id === selectedId;
          const photo = entry.photos[0];
          return (
            <button
              type="button"
              key={post.id}
              ref={selected ? scrollSelectedIntoView : undefined}
              aria-label={`${post.observedTime} ${entry.targetName}`}
              aria-pressed={selected}
              className={cn(
                "relative size-12 shrink-0 cursor-pointer overflow-hidden rounded-lg border bg-slate-100 text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600",
                selected
                  ? "border-sky-600 ring-2 ring-sky-600"
                  : "border-gray-200",
              )}
              onClick={() => {
                if (!selected) onSelect(post);
              }}
            >
              {photo ? (
                <Image
                  src={thumbUrl(photo.id)}
                  alt=""
                  fill
                  sizes="48px"
                  unoptimized
                  className="object-cover"
                />
              ) : (
                <span className="flex size-full items-center justify-center">
                  <EntryListMark entry={entry} className="size-5" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
