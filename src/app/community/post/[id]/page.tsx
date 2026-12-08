// 投稿1件のページは持たない。通知・管理画面・以前に共有したリンクは、
// その投稿を開いた状態の1日分の現地レポートへ送る．
import Link from "next/link";
import { redirect } from "next/navigation";
import { dayReportsPath } from "@/features/community/dayShare";
import { getPostDetail } from "@/server/community/queries";

export const dynamic = "force-dynamic";

export default async function CommunityPostRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await getPostDetail(id);
  if (!result.ok)
    return (
      <main className="p-4">
        <p role="alert">{result.error}</p>
        <Link href="/" className="underline">
          スキー場を探す
        </Link>
      </main>
    );
  const { post } = result.data;
  redirect(dayReportsPath(post.author.id, post.observedOn, post.id));
}
