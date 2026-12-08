import Image from "next/image";
import { cn } from "@/lib/utils";
import { BASE_PATH } from "@/shared/utils/basePath";
import type { PublicAuthor } from "./contract";

export const avatarUrl = (avatarId: string) =>
  `${BASE_PATH}/api/community/avatars/${encodeURIComponent(avatarId)}`;

/** 投稿者の印。アイコンを設定していない人は、名前の1文字目を丸に入れる */
export function AuthorAvatar({
  author,
  className,
}: {
  author: Pick<PublicAuthor, "publicName" | "avatarId">;
  /** 既定は直径 36px。大きさを変えるときは size-* を渡す */
  className?: string;
}) {
  const base = cn("size-9 shrink-0 rounded-full", className);
  if (author.avatarId)
    return (
      <Image
        className={cn(base, "bg-slate-100 object-cover")}
        src={avatarUrl(author.avatarId)}
        alt=""
        aria-hidden="true"
        width={72}
        height={72}
        unoptimized
      />
    );
  return (
    <span
      aria-hidden="true"
      className={cn(
        base,
        "flex items-center justify-center bg-sky-100 text-base font-bold text-sky-800",
      )}
    >
      {Array.from(author.publicName)[0] ?? "?"}
    </span>
  );
}
