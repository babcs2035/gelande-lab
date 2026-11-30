"use client";

import { Info } from "lucide-react";
import { type ReactNode, useId } from "react";
import type { CourseStatusSummary } from "@/lib/courseStatusSummary";
import { DetailButton } from "@/shared/components/DetailButton";
import { Modal } from "@/shared/components/Modal";
import { NotFetchedBadge, StatusMark } from "./CompactInfo";

/** ○△×の意味と数え方の説明。表・チップのどちらからも同じ内容を開く。 */
export function StatusLegendDialog({
  name,
  kind = "course",
  className,
  compact = false,
}: {
  name: string;
  kind?: "course" | "lift";
  className?: string;
  /** 見出しの横に置くときは行の高さを増やさない大きさにする */
  compact?: boolean;
}) {
  const isLift = kind === "lift";
  return (
    <Modal
      trigger={
        <button
          type="button"
          aria-label={`${name}の記号と集計方法について`}
          className={`flex shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-600 ${compact ? "size-5 md:size-6" : "size-7"} ${className ?? ""}`}
        >
          <Info
            className={compact ? "size-3.5 md:size-4" : "size-4"}
            aria-hidden="true"
          />
        </button>
      }
      title={`${name} 営業状況`}
      closeLabel="説明を閉じる"
      className="max-w-sm p-5"
    >
      <dl className="my-4 grid grid-cols-[2.5rem_1fr] items-center gap-x-3 gap-y-2 rounded-lg bg-slate-50 p-3 text-sm">
        <dt className="flex items-center justify-center font-semibold text-emerald-700">
          <StatusMark symbol="○" lift={isLift} />
        </dt>
        <dd>{isLift ? "運行中" : "全面滑走可"}</dd>
        <dt className="flex items-center justify-center font-semibold text-amber-800">
          <StatusMark symbol="△" lift={isLift} />
        </dt>
        <dd>{isLift ? "待機中・一時停止中" : "一部滑走可・雪不足"}</dd>
        <dt className="flex items-center justify-center font-semibold text-slate-700">
          <StatusMark symbol="×" lift={isLift} />
        </dt>
        <dd>{isLift ? "運休" : "クローズ"}</dd>
        <dt className="text-center text-sm font-semibold text-slate-700">
          不明
        </dt>
        <dd>状況不明（営業状況の情報なし）</dd>
      </dl>
      {isLift ? (
        <p className="text-sm leading-relaxed">
          地図のリフト数を基準に、運行・待機・運休・不明の件数を表示します。営業状況が取得できないリフトは「不明」に含めます。
        </p>
      ) : (
        <p className="text-sm leading-relaxed">
          地図のコースを基準に数えています。同じコースの複数の区間は1コースにまとめ、一部だけ滑走できる場合は△、営業状況が分からない区間がある場合は「不明」に含めます。
        </p>
      )}
      <p className="mt-2 text-sm leading-relaxed">
        スキー場一覧の件数は、営業情報と対応付けた
        {isLift ? "リフト" : "コース"}
        だけを対象にしています。
      </p>
    </Modal>
  );
}

export function CourseStatusTable({
  summary,
  kind = "course",
  title,
  source,
  unavailable = false,
  onShowDetail,
  detailLabel = "詳細",
  inline = false,
  observedTime,
}: {
  summary?: CourseStatusSummary | null;
  kind?: "course" | "lift";
  title?: string;
  source?: ReactNode;
  /** 出典が未登録で、営業状況そのものが取得できていない */
  unavailable?: boolean;
  /** 渡すと見出しの右に「詳細」ボタンを出す（一覧・個別詳細への導線） */
  onShowDetail?: () => void;
  detailLabel?: string;
  /** 見出し・記号と件数・出典を1行に並べる（幅が足りなければ出典だけ次の行へ） */
  inline?: boolean;
  /** 取得日時。inline のときだけ、出典と同じ行の左に置く */
  observedTime?: ReactNode;
}) {
  const headingId = useId();
  const isLift = kind === "lift";
  const name = title ?? (isLift ? "リフト" : "コース");
  // 未取得のときは○△×を並べても全部0にしかならないので、件数だけを出す
  const columns = unavailable
    ? [{ label: "不明", count: summary?.unknown, tone: "text-slate-700" }]
    : [
        { label: "○", count: summary?.open, tone: "text-emerald-700" },
        { label: "△", count: summary?.partial, tone: "text-amber-800" },
        { label: "×", count: summary?.closed, tone: "text-slate-700" },
        { label: "不明", count: summary?.unknown, tone: "text-slate-700" },
      ];
  // スマホではコースとリフトを2列に並べるので、1列あたり約170pxに収める。
  // 見出し行（名前・件数・説明・詳細）→ 記号と件数 → 出典の順に積む。
  // @container は container-type: inline-size で中身非依存のサイズになるため、
  // flex 子（畳み込みの summary 内）では中身 0px に潰れる。flex-1 で幅を確保する
  // （ブロック文脈では flex-grow は無効なので影響しない）。
  return (
    <section
      className={`@container/status-summary flex min-w-0 gap-1 ${inline ? "flex-1 flex-wrap items-center gap-x-2 rounded-lg bg-slate-50 px-2 py-1.5" : "flex-col rounded-lg border border-slate-200 px-1.5 py-1.5"}`}
      aria-labelledby={headingId}
    >
      <div className="flex min-w-0 items-center">
        <h3
          id={headingId}
          className="flex min-w-0 flex-wrap items-baseline gap-x-0.5 text-sm font-semibold text-slate-900"
        >
          {/* 本数は ○△×不明 の合計で分かるので出さない */}
          <span className="whitespace-nowrap">{name}</span>
        </h3>
        {!unavailable && (
          <StatusLegendDialog
            name={name}
            kind={kind}
            compact
            className="size-5 md:size-5 [&_svg]:size-3.5 @min-[12rem]/status-summary:size-6 @min-[12rem]/status-summary:[&_svg]:size-4"
          />
        )}
        {onShowDetail && (
          <DetailButton
            compact
            className="ml-auto @min-[12rem]/status-summary:min-h-7 @min-[12rem]/status-summary:py-1 @min-[12rem]/status-summary:pr-2 @min-[12rem]/status-summary:pl-3 @min-[12rem]/status-summary:text-sm"
            onClick={onShowDetail}
          >
            {detailLabel}
          </DetailButton>
        )}
      </div>
      {/* 記号と数字は列幅いっぱいに均等に散らす */}
      <div
        role="group"
        aria-labelledby={headingId}
        className={`flex min-w-0 items-center gap-1 ${inline ? "gap-x-1.5" : "justify-between"} [&_[role=img]]:size-3.5 [&_svg]:size-3.5 @min-[12rem]/status-summary:[&_[role=img]]:size-4 @min-[12rem]/status-summary:[&_svg]:size-4`}
      >
        {unavailable && (
          <NotFetchedBadge
            title={`${name}の営業状況はまだ取得できていません`}
          />
        )}
        {columns.map(column => (
          <div key={column.label} className="flex items-center gap-0.5">
            {column.label === "不明" ? (
              <span
                className={`inline-flex h-3.5 items-center whitespace-nowrap text-xs leading-none font-semibold @min-[12rem]/status-summary:h-4 @min-[12rem]/status-summary:text-xs ${column.tone}`}
              >
                不明
              </span>
            ) : (
              <StatusMark
                symbol={column.label as "○" | "△" | "×"}
                lift={isLift}
                size="sm"
              />
            )}
            <span
              className={`inline-flex h-6 items-center text-base leading-none font-bold tabular-nums text-slate-900 ${inline ? "" : "@min-[12rem]/status-summary:h-7"}`}
            >
              {column.count ?? "—"}
            </span>
          </div>
        ))}
      </div>
      {inline
        ? (observedTime || source) && (
            // 取得日時と出典は1組で送る。入りきらなければ次の行に、取得日時を左・出典を右に置く
            <div className="flex flex-1 items-center justify-between gap-2 whitespace-nowrap">
              {observedTime ?? <span />}
              {source}
            </div>
          )
        : source && <div className="min-w-0">{source}</div>}
    </section>
  );
}
