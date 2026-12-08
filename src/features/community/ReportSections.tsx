"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";
import {
  StatusChip,
  type StatusChipSymbol,
} from "@/shared/components/StatusChip";
import { BASE_PATH } from "@/shared/utils/basePath";
import {
  ENTRY_KINDS,
  type EntryStatus,
  type PublicReportEntry,
} from "./contract";
import { PhotoLightbox } from "./PhotoLightbox";

export function reportEntryTitle(entry: PublicReportEntry) {
  if (entry.kind === "COURSE" || entry.kind === "LIFT") return entry.targetName;
  const label = ENTRY_KINDS[entry.kind];
  return `${label}${entry.itemType ? `・${entry.itemType}` : ""}${entry.targetName !== label ? ` · ${entry.targetName}` : ""}`;
}

/** 状況はコース・リフトとも3つのどれか。コース詳細の札と同じ記号・色にする */
const STATUS_SYMBOLS: Record<EntryStatus, StatusChipSymbol> = {
  オープン: "○",
  積雪不足: "△",
  減速中: "△",
  クローズ: "×",
};

const photoUrl = (id: string, size?: "thumb") =>
  `${BASE_PATH}/api/community/photos/${encodeURIComponent(id)}${size ? `?size=${size}` : ""}`;

// 1件の投稿は1項目。ここでは項目の内容をそのまま並べる。
export function ReportSections({
  entries,
  bare = false,
  hideTitle = false,
  photoLayout = "grid",
}: {
  entries: PublicReportEntry[];
  /** 投稿カードの中では枠を重ねず、カードの余白だけで並べる */
  bare?: boolean;
  /** 呼び出し側が種類と対象名を見出しに出しているときは、ここでは繰り返さない */
  hideTitle?: boolean;
  /**
   * grid: 3列の小さい写真 (一覧のカード)。
   * full: 横幅いっぱいに元の縦横比で出す (地図で開いた1件)。
   */
  photoLayout?: "grid" | "full";
}) {
  const [opened, setOpened] = useState<{
    entryId: string;
    index: number;
    anchor: HTMLElement;
  } | null>(null);
  const openedEntry = entries.find(entry => entry.id === opened?.entryId);
  return (
    <div className="space-y-2" role="group" aria-label="レポートの内容">
      {entries.map(entry => (
        <section
          key={entry.id}
          id={`entry-${entry.clientKey}`}
          className={
            bare
              ? ""
              : "rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2"
          }
        >
          {!hideTitle && (
            <h4 className="text-sm font-semibold text-slate-800">
              <span className="mr-1.5 text-xs font-medium text-slate-500">
                {ENTRY_KINDS[entry.kind]}
              </span>
              {reportEntryTitle(entry)}
            </h4>
          )}
          <div
            className={cn(
              "space-y-1 text-sm text-slate-700",
              !hideTitle && (bare ? "mt-1" : "mt-2"),
            )}
          >
            {entry.status && (
              <StatusChip
                symbol={STATUS_SYMBOLS[entry.status]}
                text={entry.status}
              />
            )}
            {entry.snowQualities.length > 0 && (
              <p>雪質：{entry.snowQualities.join("・")}</p>
            )}
            {entry.crowding && <p>混雑：{entry.crowding}</p>}
            {entry.waitMinutes != null && (
              <p>待ち時間：約{entry.waitMinutes}分</p>
            )}
            {(entry.liftSpeedLevel || entry.liftSpeed != null) && (
              <p>
                速度：
                {[
                  entry.liftSpeedLevel,
                  entry.liftSpeed != null
                    ? `${entry.liftSpeed.toFixed(1)}m/s（${(entry.liftSpeed * 3.6).toFixed(1)}km/h）`
                    : null,
                ]
                  .filter(Boolean)
                  .join("・")}
              </p>
            )}
            {entry.depth && <p>深さ：{entry.depth}</p>}
            {entry.size && <p>サイズ：{entry.size}</p>}
            {entry.body && (
              <p className="whitespace-pre-wrap break-words">{entry.body}</p>
            )}
            {entry.photos.length > 0 && (
              <div
                className={
                  photoLayout === "full"
                    ? "space-y-1.5 pt-1"
                    : "grid grid-cols-3 gap-1.5 pt-1"
                }
              >
                {entry.photos.map((photo, index) => (
                  <button
                    type="button"
                    key={photo.id}
                    aria-label={`${reportEntryTitle(entry)}の写真を拡大`}
                    className={cn(
                      "block overflow-hidden",
                      photoLayout === "full" ? "w-full rounded-lg" : "rounded",
                    )}
                    onClick={event =>
                      setOpened({
                        entryId: entry.id,
                        index,
                        anchor: event.currentTarget,
                      })
                    }
                  >
                    {photoLayout === "full" ? (
                      // 縦横比で先に高さを決め、読み込み済みの小さい写真を敷いて表示が跳ねないようにする
                      <Image
                        className="h-auto w-full bg-slate-100 bg-cover bg-center"
                        style={{
                          backgroundImage: `url(${photoUrl(photo.id, "thumb")})`,
                        }}
                        src={photoUrl(photo.id)}
                        alt={`${reportEntryTitle(entry)}の写真`}
                        width={photo.width}
                        height={photo.height}
                        unoptimized
                      />
                    ) : (
                      <Image
                        className="aspect-square w-full object-cover"
                        src={photoUrl(photo.id, "thumb")}
                        alt={`${reportEntryTitle(entry)}の写真`}
                        width={photo.width}
                        height={photo.height}
                        unoptimized
                      />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      ))}
      {opened && openedEntry && (
        <PhotoLightbox
          photos={openedEntry.photos}
          index={opened.index}
          anchor={opened.anchor}
          alt={`${reportEntryTitle(openedEntry)}の写真`}
          onIndexChange={index => setOpened({ ...opened, index })}
          onClose={() => setOpened(null)}
        />
      )}
    </div>
  );
}
