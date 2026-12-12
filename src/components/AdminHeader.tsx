import Link from "next/link";
import { signOut } from "@/auth";
import { Button } from "@/components/ui/button";
import { InternalDataApiError } from "@/lib/internalDataApiClient";
import { getCurrentActor } from "@/lib/requireEditor";
import { ROLE_LABELS } from "@/lib/roles";
import { listCorrections } from "@/server/corrections/repository";

export async function AdminHeader() {
  const user = await getCurrentActor();
  const pendingCorrections =
    user?.role === "admin"
      ? await listCorrections()
          .then(result => result.pendingCount)
          .catch(error => {
            // 修正APIの未配置・停止で、他の管理画面まで開けなくしない。
            if (!(error instanceof InternalDataApiError)) throw error;
            return null;
          })
      : 0;

  return (
    <header className="flex h-16 items-center justify-between gap-2 md:gap-4 border-b border-white/10 bg-admin-surface px-4 md:px-8 shadow-md">
      <Link
        href="/admin"
        className="flex min-w-0 items-center gap-2 transition-opacity hover:opacity-80"
      >
        <span className="text-lg font-bold text-white">Rusutsu</span>
        <span className="hidden text-lg text-white/80 md:inline">管理画面</span>
      </Link>

      <div className="flex min-w-0 items-center gap-2 md:gap-4">
        {user?.role === "admin" && (
          <>
            <Link
              className="text-xs text-white underline"
              href="/admin/corrections"
            >
              修正 {pendingCorrections}
            </Link>
            <Link
              className="text-xs text-white underline"
              href="/admin/community"
            >
              投稿
            </Link>
          </>
        )}
        {user && (
          <div className="hidden min-w-0 items-center gap-2 md:flex">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-white">
                {(user.role === "admin" && user.email) || "ログイン中"}
              </div>
              <div className="text-xs text-white/70">
                {ROLE_LABELS[user.role]}
              </div>
            </div>
          </div>
        )}

        <Link href="/" className="shrink-0">
          <Button
            variant="outline"
            className="border-white/20 bg-white/10 text-white/90 hover:bg-white/20 hover:text-white"
          >
            <span className="md:hidden">トップ</span>
            <span className="hidden md:inline">トップページ</span>
          </Button>
        </Link>

        {user && (
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/admin/logout" });
            }}
            className="shrink-0"
          >
            <Button
              type="submit"
              variant="outline"
              className="border-white/20 bg-white/10 text-white/90 hover:bg-white/20 hover:text-white"
            >
              ログアウト
            </Button>
          </form>
        )}
      </div>
    </header>
  );
}
