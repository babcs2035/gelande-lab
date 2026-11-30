"use client";

import { useEffect, useState } from "react";
import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import {
  type CommentPart,
  collapseBlankLines,
  parseCommentContent,
  removeGeneratedCommentLinks,
} from "../utils/commentContent";
import { conditionText, sourceUrls } from "../utils/currentConditions";

/** コメント本文。出典は「コメント」見出しの横に出す */
export function ResortComment({
  html,
  resortId,
  urls,
}: {
  html: string;
  resortId: string;
  /** 本文中の相対リンクを解決するために使う */
  urls: string[];
}) {
  const cleaned = removeGeneratedCommentLinks(html, resortId);
  const baseUrl = sourceUrls(urls)[0];
  const [parsed, setParsed] = useState<{
    html: string;
    baseUrl?: string;
    parts: CommentPart[];
  } | null>(null);
  useEffect(() => {
    setParsed({
      html: cleaned,
      baseUrl,
      parts: collapseBlankLines(
        parseCommentContent(cleaned, document, baseUrl),
      ),
    });
  }, [cleaned, baseUrl]);
  // 単一パスの置換では <scri<script>pt> のような入れ子で危険タグが再導入される
  // ため、文字列が変化しなくなるまで繰り返し除去する（CodeQL 推奨パターン）。
  // 通常本文では 1 回で収束し、描画結果は従来と同一になる。
  let stripped = cleaned;
  let previous = stripped;
  do {
    previous = stripped;
    stripped = stripped.replace(
      /<(script|style|iframe|svg)\b[^>]*>[\s\S]*?<\/\1>/gi,
      "",
    );
  } while (stripped !== previous);
  const fallback = conditionText(stripped);
  if (!fallback) return null;
  const parts =
    parsed?.html === cleaned && parsed.baseUrl === baseUrl
      ? parsed.parts
      : collapseBlankLines([{ text: fallback }]);
  let offset = 0;
  return (
    <div className="whitespace-pre-line break-words text-sm leading-relaxed text-slate-700">
      {parts.map(part => {
        const key = offset;
        offset += part.text.length;
        return part.href ? (
          <ExternalLinkComponent
            key={key}
            href={part.href}
            className="inline underline underline-offset-2"
          >
            {part.text}
          </ExternalLinkComponent>
        ) : (
          <span key={key}>{part.text}</span>
        );
      })}
    </div>
  );
}
