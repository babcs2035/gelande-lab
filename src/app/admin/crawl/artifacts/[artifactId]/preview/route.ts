import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import escapeHtml from "escape-html";
import { getImageProps } from "next/image";
import sanitizeHtml from "sanitize-html";
import { z } from "zod";
import {
  fetchInternalDataApi,
  usesRemoteDataApi,
} from "@/lib/internalDataApiClient";
import { requireAdmin } from "@/lib/requireAdmin";
import {
  readStoredArtifact,
  verifyStoredRenderedDom,
} from "@/server/crawl-latest/artifactStorage";
import { getCrawlLatestArtifact } from "@/server/crawl-latest/persistence";
import { crawlPreviewImagePath } from "@/server/crawl-latest/previewImage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const gunzipAsync = promisify(gunzip);
const artifactIdSchema = z.string().cuid();
const httpUrlSchema = z
  .string()
  .url()
  .refine(value => /^https?:\/\//iu.test(value));

/** 元のページの相対パスを HTTP(S) の URL として解決する． */
function resolvePreviewUrl(
  value: string | undefined,
  base?: string,
): URL | null {
  if (!value) return null;
  const url = URL.parse(value, base);
  return url && ["https:", "http:"].includes(url.protocol) ? url : null;
}

const errorResponse = (status: number, message: string) =>
  new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });

async function readArtifactHtml(
  artifactId: string,
): Promise<string | Response> {
  if (usesRemoteDataApi()) {
    const response = await fetchInternalDataApi(
      `/api/admin/crawl/artifacts/${artifactId}/content`,
      {},
      { acceptedErrorStatuses: [404, 409, 410] },
    );
    if (!response.ok) {
      return errorResponse(response.status, "診断DOMを取得できませんでした。");
    }
    return response.text();
  }
  const artifact = await getCrawlLatestArtifact(artifactId);
  if (!artifact) return errorResponse(404, "診断DOMが見つかりません。");
  if (
    artifact.state !== "AVAILABLE" ||
    !artifact.storageKey ||
    !artifact.sha256
  ) {
    return errorResponse(410, "診断DOMは保存期間切れなどで利用できません。");
  }
  try {
    const content = await readStoredArtifact(artifact.storageKey);
    if (!(await verifyStoredRenderedDom(content, artifact.sha256))) {
      return errorResponse(500, "診断DOMの整合性を確認できませんでした。");
    }
    return (await gunzipAsync(content)).toString("utf8");
  } catch {
    return errorResponse(410, "診断DOMの本体が見つかりません。");
  }
}

// 強調表示だけを行う。ページ自身のスクリプトはCSPで動かない。
//
// selector はクエリパラメータ（ユーザー入力）なので、script 要素の data-attribute に
// escape-html でエスケープして格納し、クライアント側で getAttribute で復元する。
// HTML 属性コンテキストへのエスケープは CodeQL がサニタイザとして認識するため
// reflected-xss が解消される。script 本体にはユーザー入力が含まれない。
// document.currentScript はスクリプト実行中のみ有効なので、IIFE 直上で読み取る。
const highlightScript = `
(() => {
  const current = document.currentScript;
  const selector = current ? current.getAttribute("data-selector") || null : null;
  if (!selector) return;
  const highlight = () => {
    let nodes = [];
    try { nodes = [...document.querySelectorAll(selector)]; } catch {}
    const banner = document.createElement("div");
    banner.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:2147483647;padding:4px 8px;font:16px/1.4 sans-serif;color:#fff;background:" + (nodes.length ? "#b91c1c" : "#525252");
    banner.textContent = nodes.length
      ? "警告の箇所: " + selector + "（" + nodes.length + "件）"
      : "警告の箇所が見つかりません: " + selector;
    document.body.prepend(banner);
    for (const node of nodes) {
      node.style.outline = "3px solid #dc2626";
      node.style.outlineOffset = "2px";
    }
    nodes[0]?.scrollIntoView({ block: "center" });
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", highlight);
  } else {
    highlight();
  }
})();
`;

/**
 * 診断DOMを管理画面の中で見るためのプレビュー。
 *
 * 外部サイトのHTMLなので、CSPのsandboxで別オリジン扱いにし、ページのスクリプトは
 * 止める．相対パスは取得時の URL を基準に解決し，画像は同一オリジンから読む．
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ artifactId: string }> },
) {
  await requireAdmin();
  const { artifactId: rawArtifactId } = await context.params;
  const artifactId = artifactIdSchema.safeParse(rawArtifactId);
  if (!artifactId.success) {
    return errorResponse(400, "診断DOMのIDが不正です。");
  }
  const search = new URL(request.url).searchParams;
  const base = httpUrlSchema.safeParse(search.get("base")).data;
  const selector = search.get("selector")?.slice(0, 1_000) || null;

  const html = await readArtifactHtml(artifactId.data);
  if (html instanceof Response) return html;

  const nonce = randomBytes(16).toString("base64");
  const head = `<script nonce="${nonce}" data-selector="${
    selector ? escapeHtml(selector) : ""
  }">${highlightScript}</script>`;
  // クロール済み HTML は外部サイト由来の信頼できないデータなので、regex ではなく
  // 既知のサニタイザ（sanitize-html）で script / meta refresh / base を除去する。
  // 既存のプレビュー挙動（それ以外のタグ・属性は保持）を維持するため、タグ・属性は
  // 全て許可し、除去対象を exclusiveFilter で絞る。
  const body = sanitizeHtml(html, {
    allowedTags: false,
    allowedAttributes: false,
    // script / base / meta refresh は exclusiveFilter で除去するため、
    // allowedTags: false による脆弱タグ警告を抑制する。
    allowVulnerableTags: true,
    transformTags: {
      img(tagName, { src, srcset: _srcset, ...attribs }) {
        const source = resolvePreviewUrl(src, base);
        const localSrc = /^data:image\//iu.test(src ?? "")
          ? src
          : source && crawlPreviewImagePath(source);
        if (!localSrc) {
          return { tagName, attribs };
        }
        const { props } = getImageProps({
          src: localSrc,
          alt: attribs.alt ?? "",
          fill: true,
          unoptimized: true,
        });
        return {
          tagName,
          attribs: { ...attribs, src: props.src, loading: "lazy" },
        };
      },
      source(tagName, { srcset: _srcset, ...attribs }) {
        return { tagName, attribs };
      },
      link(tagName, attribs) {
        const href = resolvePreviewUrl(attribs.href, base);
        return {
          tagName,
          attribs:
            href && attribs.rel === "stylesheet"
              ? { ...attribs, href: href.href }
              : {},
        };
      },
      a(tagName, attribs) {
        const href = resolvePreviewUrl(attribs.href, base);
        return {
          tagName,
          attribs: href ? { ...attribs, href: href.href } : attribs,
        };
      },
    },
    exclusiveFilter: frame => {
      if (frame.tag === "script" || frame.tag === "base") return true;
      const httpEquiv = String(frame.attribs["http-equiv"] ?? "")
        .toLowerCase()
        .trim();
      return frame.tag === "meta" && httpEquiv === "refresh";
    },
  });
  const withHead = /<head\b[^>]*>/iu.test(body)
    ? body.replace(/<head\b[^>]*>/iu, match => `${match}${head}`)
    : `${head}${body}`;

  return new Response(withHead, {
    status: 200,
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "text/html; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": [
        "sandbox allow-scripts",
        "default-src 'none'",
        "img-src 'self' data: blob:",
        "style-src * 'unsafe-inline'",
        "font-src * data:",
        `script-src 'nonce-${nonce}'`,
        "form-action 'none'",
        "base-uri 'none'",
        "frame-ancestors 'self'",
      ].join("; "),
    },
  });
}
