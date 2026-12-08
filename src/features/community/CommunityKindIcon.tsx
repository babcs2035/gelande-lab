import { Check, Minus, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import type { EntryStatus, PublicMapEntry } from "./contract";
import {
  hasKindIcon,
  type IconKind,
  KIND_ICON_PATHS,
  KIND_ICON_TRANSFORM,
  KIND_ICON_VIEW_BOX,
} from "./kindIcons";
import { entryAlert } from "./mapOverlay";

/** リフト・コブ・パークの絵。大きさは `className` の `size-*` で決める。 */
export function CommunityKindIcon({
  kind,
  className,
}: {
  kind: IconKind;
  className?: string;
}) {
  return (
    <svg
      viewBox={KIND_ICON_VIEW_BOX}
      className={cn("shrink-0", className)}
      fill="currentColor"
      aria-hidden="true"
    >
      <path transform={KIND_ICON_TRANSFORM} d={KIND_ICON_PATHS[kind]} />
    </svg>
  );
}

/** 現地で見た状況の記号。投稿フォームの選択肢と同じ緑のチェック・黄色の三角・赤の横線。 */
export function EntryStatusMark({
  status,
  className,
}: {
  status: EntryStatus;
  className?: string;
}) {
  const alert = entryAlert(status);
  if (alert === "caution")
    return (
      <TriangleAlert
        className={cn("shrink-0 fill-yellow-400 text-gray-900", className)}
        aria-hidden="true"
      />
    );
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full text-white",
        alert === "closed" ? "bg-red-600" : "bg-green-600",
        className,
      )}
      aria-hidden="true"
    >
      {alert === "closed" ? (
        <Minus className="size-3/4" strokeWidth={4} />
      ) : (
        <Check className="size-3/4" strokeWidth={3.5} />
      )}
    </span>
  );
}

/**
 * 一覧の行の先頭に置く、写真のない投稿の印。
 * リフト・コブ・パークはアイコン、コースは状況の記号。地図の印と同じ決まり。
 */
export function EntryListMark({
  entry,
  className,
}: {
  entry: Pick<PublicMapEntry, "kind" | "status">;
  className?: string;
}) {
  if (hasKindIcon(entry.kind))
    return <CommunityKindIcon kind={entry.kind} className={className} />;
  return entry.status ? (
    <EntryStatusMark status={entry.status} className={className} />
  ) : null;
}
