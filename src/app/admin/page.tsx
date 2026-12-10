import Link from "next/link";
import { UserManagement } from "@/app/admin/UserManagement";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { readAdminUsers } from "@/server/admin-users/service";
import { requireEditingPage } from "@/server/edit-requests/authPages";

// Admin dashboard requires live database access and authentication.
// Disable prerendering to avoid DB connection failures during build.
export const dynamic = "force-dynamic";

/** 申請を通さず直接書く画面。管理者だけに出す */
const ADMIN_ONLY_PATHS = new Set([
  "/admin/crawl",
  "/admin/live-cameras",
  "/admin/news",
  "/admin/operating-status",
]);

const TOOL_LINKS: Array<{ href: string; label: string }> = [
  { href: "/admin/news", label: "ニュース投稿" },
  { href: "/admin/operating-status", label: "営業状況" },
  { href: "/admin/resort", label: "スキー場マスター編集" },
  { href: "/admin/links", label: "リンク編集" },
  { href: "/admin/ev-chargers", label: "EV充電" },
  { href: "/admin/live-cameras", label: "ライブカメラ" },
  { href: "/admin/resort-relations", label: "スキー場の関係一覧" },
  { href: "/admin/lift", label: "リフト入力" },
  { href: "/admin/slope", label: "コース入力" },
  { href: "/admin/ticket", label: "リフトチケット入力" },
  { href: "/admin/review", label: "レビュー入力" },
  { href: "/admin/crawl", label: "クローラー監視" },
];

export default async function AdminDashboardPage() {
  const actor = await requireEditingPage();
  const users = actor.role === "admin" ? await readAdminUsers() : null;

  return (
    <div className="p-4 md:p-8 max-w-[1200px] mx-auto min-h-[calc(100vh-64px)]">
      <h1 className="mb-6 text-2xl md:text-3xl font-bold text-gray-900 font-heading">
        管理ダッシュボード
      </h1>

      {users && <UserManagement users={users} />}
      <Link href="/admin/requests" className="inline-block mt-4 underline">
        {actor.role === "admin" ? "編集申請の確認・承認" : "自分の申請"}
      </Link>
      {actor.role === "editor" && (
        <p className="mt-3 text-sm">
          編集内容は申請として保存され、管理者の確認後に反映されます。
        </p>
      )}

      <h2 className="mt-8 mb-4 text-lg font-bold text-gray-900 font-heading">
        編集ツール
      </h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
        {TOOL_LINKS.filter(
          link => actor.role === "admin" || !ADMIN_ONLY_PATHS.has(link.href),
        ).map(link => (
          <Link key={link.href} href={link.href} className="block h-full">
            <Card className="shadow-lg transition-colors duration-200 h-full border-gray-200 hover:border-gray-300">
              <CardContent className="p-4 flex items-center">
                <CardTitle className="text-sm font-medium text-gray-700">
                  {link.label}
                </CardTitle>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
