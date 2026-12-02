// NextAuth API route handlers
import type { NextRequest } from "next/server";
import { handlers } from "@/auth";
import { BASE_PATH } from "@/shared/utils/basePath";

function patchUrl(req: NextRequest): NextRequest {
  const url = new URL(req.url);
  const pathname =
    BASE_PATH && !url.pathname.startsWith(BASE_PATH)
      ? `${BASE_PATH}${url.pathname}`
      : url.pathname;
  const patchedUrl = `${url.origin}${pathname}${url.search}`;
  return new (req.constructor as typeof NextRequest)(patchedUrl, req);
}

export const GET = (req: NextRequest) => handlers.GET(patchUrl(req));
export const POST = (req: NextRequest) => handlers.POST(patchUrl(req));
