"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { BASE_PATH } from "@/shared/utils/basePath";
import { CommunityKindIcon, EntryStatusMark } from "./CommunityKindIcon";
import type { PublicPost } from "./contract";
import { dayCardTiles, dayKindCounts } from "./dayGroups";
import { hasKindIcon } from "./kindIcons";
import { entryAlert } from "./mapOverlay";
import { PhotoLightbox } from "./PhotoLightbox";
import { PostAuthorLine } from "./PostView";
import { reportRangeText } from "./reportTime";

const thumbUrl = (id: string) =>
  `${BASE_PATH}/api/community/photos/${encodeURIComponent(id)}?size=thumb`;

/**
 * まとまり（同じ人・同じ滑走日・同じスキー場の投稿）を1枚にまとめたカード。
 * 見出しは種類ごとの件数、その下に投稿者と滑走した時刻の幅、写真を3列×3段で並べる。
 * 写真の下端に対象の名前と一言を重ね、左上には地図の印と同じ読み方で、リフト・コブ・
 * パークのアイコンか、コースの積雪不足・クローズの記号を付ける。
 * いいね・通報は写真1枚ごとのものなので、ここには置かない（開いた投稿に出る）。
 */
export function DayPostCard({
  posts,
  showResort = true,
  onSelect,
  onAuthorClick,
}: {
  /** まとまりの投稿。滑走した時刻の順 */
  posts: PublicPost[];
  /** スキー場の中の一覧ではスキー場名を出さない */
  showResort?: boolean;
  /** 写真を押すとその投稿を、カードのほかの所を押すと1件目を開く。無ければ写真を拡大する */
  onSelect?: (post: PublicPost) => void;
  onAuthorClick?: (authorId: string) => void;
}) {
  const [opened, setOpened] = useState<{
    index: number;
    anchor: HTMLElement;
  } | null>(null);
  const [first] = posts;
  if (!first) return null;
  const counts = dayKindCounts(posts);
  const { tiles, more } = dayCardTiles(posts);
  const photos = posts.flatMap(post => post.entries[0]?.photos[0] ?? []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: キーボードでは写真のボタンで同じ操作ができる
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
        onSelect(first);
      }}
    >
      {showResort && (
        <p className="truncate text-xs text-slate-500">{first.resortName}</p>
      )}
      <h3 className="mb-2 min-w-0 truncate text-base leading-snug font-semibold text-gray-900 font-heading">
        {counts.map((item, index) => (
          <span key={item.kind}>
            {index > 0 && <span className="mx-1 text-slate-300">・</span>}
            {item.label} <span className="tabular-nums">{item.count}</span>
          </span>
        ))}
      </h3>
      <div className="space-y-2.5">
        <PostAuthorLine
          post={first}
          times={reportRangeText(
            first.observedOn,
            posts.map(post => post.observedTime),
            posts.map(post => post.createdAt),
          )}
          onAuthorClick={onAuthorClick}
        />
        <ul className="grid grid-cols-3 gap-1">
          {tiles.map((post, index) => {
            const entry = post.entries[0];
            if (!entry) return null;
            const photo = entry.photos[0];
            const alert = entry.kind === "COURSE" && entryAlert(entry.status);
            const body = entry.body.trim();
            const folded = more > 0 && index === tiles.length - 1;
            const label = `${entry.targetName}${body ? ` ${body}` : ""}`;
            return (
              <li key={post.id} className="min-w-0">
                <button
                  type="button"
                  aria-label={
                    folded
                      ? `ほか${more}件を見る`
                      : onSelect
                        ? `${label}の投稿を開く`
                        : `${label}の写真を拡大`
                  }
                  disabled={!onSelect && !photo}
                  className="relative block aspect-square w-full cursor-pointer overflow-hidden rounded-md bg-slate-100 text-left outline-offset-2 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:cursor-default"
                  onClick={event => {
                    if (onSelect) onSelect(post);
                    else if (photo)
                      setOpened({
                        index: photos.findIndex(item => item.id === photo.id),
                        anchor: event.currentTarget,
                      });
                  }}
                >
                  {photo ? (
                    <Image
                      src={thumbUrl(photo.id)}
                      alt=""
                      fill
                      sizes="160px"
                      unoptimized
                      className="object-cover"
                    />
                  ) : (
                    // 写真のない投稿は、種類のアイコンか状況の記号を真ん中に出す
                    <span className="absolute inset-x-0 top-0 flex h-3/5 items-center justify-center text-slate-500">
                      {hasKindIcon(entry.kind) ? (
                        <CommunityKindIcon
                          kind={entry.kind}
                          className="size-8"
                        />
                      ) : (
                        entry.status && (
                          <EntryStatusMark
                            status={entry.status}
                            className="size-7"
                          />
                        )
                      )}
                    </span>
                  )}
                  {photo && (hasKindIcon(entry.kind) || alert) && (
                    <span className="absolute top-1 left-1 flex size-6 items-center justify-center rounded-full bg-white text-slate-900 shadow">
                      {hasKindIcon(entry.kind) ? (
                        <CommunityKindIcon
                          kind={entry.kind}
                          className="size-4.5"
                        />
                      ) : (
                        entry.status && (
                          <EntryStatusMark
                            status={entry.status}
                            className="size-4"
                          />
                        )
                      )}
                    </span>
                  )}
                  {/* 対象の名前と一言。入る範囲だけ出し、はみ出す分は切る */}
                  {!folded && (
                    <span className="absolute inset-x-0 bottom-0 bg-black/55 px-1 py-0.5 text-xs leading-tight text-white">
                      {/* 一言が無いときは、名前を2行まで使う */}
                      <span
                        className={cn(
                          "font-semibold",
                          body ? "block truncate" : "line-clamp-2 break-all",
                        )}
                      >
                        {entry.targetName}
                      </span>
                      {body && <span className="block truncate">{body}</span>}
                    </span>
                  )}
                  {folded && (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-lg font-bold text-white tabular-nums">
                      +{more}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      {opened && (
        <PhotoLightbox
          photos={photos.map(photo => ({ ...photo }))}
          index={opened.index}
          anchor={opened.anchor}
          alt="投稿の写真"
          onIndexChange={index =>
            setOpened(current => current && { ...current, index })
          }
          onClose={() => setOpened(null)}
        />
      )}
    </article>
  );
}
