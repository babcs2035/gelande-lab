import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { REACTION_LABELS } from "@/features/community/contract";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import {
  resolveCommunityReport,
  retryCommunityModeration,
  reviewCommunityContent,
  setCommunitySuspension,
} from "@/server/community/admin";
import { communityDisplayName } from "@/server/community/repository";
import { BASE_PATH } from "@/shared/utils/basePath";

function ReviewButtons({
  id,
  version,
  status,
}: {
  id: string;
  version: number;
  status: string;
}) {
  return (
    <form action={reviewCommunityContent} className="flex flex-wrap gap-2">
      <input type="hidden" name="targetId" value={id} />
      <input type="hidden" name="version" value={version} />
      <Button
        type="submit"
        name="decision"
        value={status === "VISIBLE" ? "HIDE" : "RESTORE"}
        variant="outline"
      >
        {status === "VISIBLE" ? "一時非表示" : "復旧する"}
      </Button>
      <Button
        type="submit"
        name="decision"
        value="DELETE"
        variant="destructive"
      >
        削除する
      </Button>
    </form>
  );
}
export default async function CommunityAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  await requireAdmin();
  const page = Math.max(
    1,
    Math.min(10000, Number((await searchParams).page) || 1),
  );
  const [reports, posts, pending, failed, hidden, suspended] =
    await Promise.all([
      prisma.communityReport.findMany({
        where: { status: "PENDING" },
        orderBy: { createdAt: "asc" },
        take: 100,
      }),
      prisma.communityPost.findMany({
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        take: 50,
        skip: (page - 1) * 50,
        include: {
          author: { select: { id: true, publicName: true, nameMode: true } },
          photos: { select: { id: true, width: true, height: true } },
          entries: { orderBy: { position: "asc" } },
        },
      }),
      prisma.communityModerationJob.count({
        where: { status: { in: ["PENDING", "RUNNING"] } },
      }),
      prisma.communityModerationJob.count({ where: { status: "FAILED" } }),
      prisma.communityPost.count({ where: { status: "HIDDEN" } }),
      prisma.user.findMany({
        where: { suspendedAt: { not: null } },
        select: { id: true, publicName: true, nameMode: true },
        take: 100,
      }),
    ]);
  const reactionRows = await prisma.communityReaction.groupBy({
    by: ["postId", "kind"],
    where: { postId: { in: posts.map(post => post.id) } },
    _count: { _all: true },
  });
  const reactionText = (postId: string) =>
    reactionRows
      .filter(row => row.postId === postId)
      .map(
        row =>
          `${REACTION_LABELS[row.kind as keyof typeof REACTION_LABELS] ?? row.kind} ${row._count._all}`,
      )
      .join(" · ");
  return (
    <main className="mx-auto max-w-5xl space-y-5 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">みんなの投稿の管理</h1>
        <Link href="/admin/corrections" className="underline">
          情報修正の確認
        </Link>
      </div>
      <p>
        未確認の通報 {reports.length}件 · 非表示 {hidden}件 · AIチェック待ち{" "}
        {pending}件 · 失敗 {failed}件
      </p>
      {!process.env.OPENAI_API_KEY && !process.env.COMMUNITY_MODERATION_URL && (
        <p className="rounded border border-amber-300 bg-amber-50 p-3">
          AI判定サービスが未設定です。AIチェックは待機しています。投稿は公開され、ここで確認できます。
        </p>
      )}
      {!process.env.COMMUNITY_MODERATION_URL && (
        <p className="rounded border border-amber-300 bg-amber-50 p-3">
          写真のAI確認はサイト内の判定サービス（COMMUNITY_MODERATION_URL）が必要です。写真を外部サービスへ送信することはありません。
        </p>
      )}
      {failed > 0 && (
        <form action={retryCommunityModeration}>
          <Button type="submit" variant="outline">
            失敗したAIチェックを再試行
          </Button>
        </form>
      )}
      <section className="space-y-2">
        <h2 className="text-lg font-bold">通報</h2>
        {reports.map(report => (
          <article
            key={report.id}
            className="space-y-2 rounded border bg-white p-3"
          >
            <p>
              {report.reason} · 投稿 {report.targetId}
            </p>
            <p className="whitespace-pre-wrap">{report.body}</p>
            <Link
              className="underline"
              href={`/community/post/${report.targetId}`}
            >
              公開画面
            </Link>
            <form action={resolveCommunityReport}>
              <input type="hidden" name="id" value={report.id} />
              <Button type="submit" variant="outline">
                確認済みにする
              </Button>
            </form>
          </article>
        ))}
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-bold">投稿</h2>
        {posts.map(post => (
          <article
            key={post.id}
            className="space-y-2 rounded border bg-white p-3"
          >
            <div className="flex flex-wrap gap-2">
              <strong>{communityDisplayName(post.author)}</strong>
              <span>
                現地レポート · {post.observedOn} {post.observedTime} ·{" "}
                {post.status === "HIDDEN" ? "非表示" : "公開中"}
              </span>
              <Link className="underline" href={`/community/post/${post.id}`}>
                公開画面
              </Link>
            </div>
            <p>{post.resortId}</p>
            {reactionText(post.id) && <p>{reactionText(post.id)}</p>}
            {post.entries.map(entry => (
              <div key={entry.id} className="rounded border bg-slate-50 p-2">
                <b>
                  {entry.kind} · {entry.targetName}
                </b>
                <p className="whitespace-pre-wrap">{entry.body}</p>
                {entry.itemType && (
                  <p>
                    {entry.itemType} {entry.size}
                  </p>
                )}
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              {post.photos.map(photo => (
                <a
                  key={photo.id}
                  href={`${BASE_PATH}/api/community/photos/${photo.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Image
                    alt="投稿写真"
                    src={`${BASE_PATH}/api/community/photos/${photo.id}`}
                    width={photo.width}
                    height={photo.height}
                    unoptimized
                    className="size-24 rounded object-cover"
                  />
                </a>
              ))}
            </div>
            <ReviewButtons
              id={post.id}
              version={post.version}
              status={post.status}
            />
            <details>
              <summary>この投稿者の利用制限</summary>
              <form
                action={setCommunitySuspension}
                className="mt-2 flex flex-wrap gap-2"
              >
                <input type="hidden" name="userId" value={post.authorId} />
                <input type="hidden" name="suspend" value="true" />
                <Label>
                  投稿を停止するには「変更」と入力{" "}
                  <input
                    name="confirm"
                    className="w-20 rounded border p-1"
                    required
                  />
                </Label>
                <Button type="submit" variant="outline">
                  投稿を停止
                </Button>
              </form>
              <p className="text-xs">
                本人による削除は引き続き可能です。AIはこの操作を行いません。
              </p>
            </details>
          </article>
        ))}
        <div className="flex gap-4">
          {page > 1 && (
            <Link href={`/admin/community?page=${page - 1}`}>前へ</Link>
          )}
          {posts.length === 50 && (
            <Link href={`/admin/community?page=${page + 1}`}>次へ</Link>
          )}
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-bold">投稿を停止中のアカウント</h2>
        {suspended.map(user => (
          <form
            key={user.id}
            action={setCommunitySuspension}
            className="flex flex-wrap gap-2 rounded border bg-white p-3"
          >
            <span>{communityDisplayName(user)}</span>
            <input type="hidden" name="userId" value={user.id} />
            <input type="hidden" name="suspend" value="false" />
            <Label>
              「変更」と入力{" "}
              <input
                name="confirm"
                className="w-20 rounded border p-1"
                required
              />
            </Label>
            <Button type="submit" variant="outline">
              投稿を再開
            </Button>
          </form>
        ))}
      </section>
    </main>
  );
}
