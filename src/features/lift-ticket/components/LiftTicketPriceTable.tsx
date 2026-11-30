"use client";

import { type ReactNode, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ReportErrorButton } from "@/features/corrections/ReportErrorButton";
import { cn } from "@/lib/utils";
import type { LiftTicketData } from "../types";
import { sharedResortsOf } from "../types";
import type { PriceEntry, PriceRow, PriceTable } from "../utils/priceTable";
import { buildLiftTicketPriceTables } from "../utils/priceTable";
import { splitSources } from "../utils/sources";
import { LinkChip, SourceLinks } from "./SourceLinks";

/** 単独券（このスキー場だけ）か共通券（他のスキー場でも使える）か */
type TableMode = "single" | "shared";

/**
 * 1つの金額。Web・前売で安くなる料金は青字にし、窓口の金額を下に小さく添える
 * （目印のバッジを横に付けると列が広がり、スマホで横スクロールが増える）
 */
const PriceValue = ({ entry }: { entry: PriceEntry | undefined }) => {
  if (!entry) return <span className="text-slate-400">—</span>;
  if (entry.amount == null) {
    return <span className="text-slate-600 text-xs">{entry.text}</span>;
  }
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span
        className={cn(
          "font-bold font-mono tabular-nums",
          entry.purchaseTag ? "text-blue-700" : "text-slate-900",
        )}
      >
        {entry.amount === 0 ? "無料" : entry.amount.toLocaleString("ja-JP")}
      </span>
      {entry.counterAmount != null && (
        <span className="font-mono text-slate-500 text-xs tabular-nums">
          窓口{entry.counterAmount.toLocaleString("ja-JP")}
        </span>
      )}
    </span>
  );
};

/**
 * 表の小行。日付で料金が変わる券は日付区分ごとに1行にする
 * （セルに「平日：6,300円 / 土日：6,800円」を並べると横に長くなり、スマホで読めない）。
 * 日付で変わらない区分（めがひらの子供料金など）は小行をまたいで1セルにする。
 */
type SubRow = { key: string; label: string | null; period: string | null };

const subRowsOf = (row: PriceRow): SubRow[] => {
  const seen = new Map<string, SubRow>();
  for (const cell of row.cells.values()) {
    for (const entry of cell.entries) {
      if (entry.calendarLabel == null || seen.has(entry.calendarLabel)) {
        continue;
      }
      seen.set(entry.calendarLabel, {
        key: entry.calendarLabel,
        label: entry.calendarLabel,
        period: entry.calendarPeriod,
      });
    }
  }
  return seen.size > 0
    ? [...seen.values()]
    : [{ key: "all", label: null, period: null }];
};

const STICKY_CELL =
  "sticky left-0 z-10 min-w-[5.5rem] max-w-[8rem] bg-card px-2 py-2 text-left align-middle @min-[28rem]/price-table:max-w-none @min-[28rem]/price-table:px-3";
const PRICE_CELL =
  "px-1.5 py-2 text-right align-middle whitespace-nowrap text-sm @min-[28rem]/price-table:px-3";

const RowLabel = ({ row }: { row: PriceRow }) => (
  <>
    <span className="block text-slate-900 text-sm font-semibold leading-snug">
      {row.label}
    </span>
    {[row.subLabel, ...row.conditions, ...row.notes]
      .filter(Boolean)
      .map(text => (
        <span key={text} className="block text-slate-500 text-xs leading-snug">
          {text}
        </span>
      ))}
  </>
);

const TableRows = ({
  row,
  audiences,
  reportData,
}: {
  row: PriceRow;
  audiences: PriceTable["audiences"];
  reportData?: LiftTicketData;
}) => {
  const subRows = subRowsOf(row);
  const hasSubRows = subRows[0].label != null;
  const cellOf = (audienceId: string) => row.cells.get(audienceId);
  const entryFor = (audienceId: string, subRow: SubRow) =>
    cellOf(audienceId)?.entries.find(
      entry => entry.calendarLabel === subRow.label,
    );
  // 日付で変わらない区分（日付ラベルの無い金額）は小行をまたぐ
  const spansSubRows = (audienceId: string) =>
    hasSubRows &&
    (cellOf(audienceId)?.entries.every(entry => entry.calendarLabel == null) ??
      false);
  const price = (
    entry: PriceEntry | undefined,
    audience: PriceTable["audiences"][number],
  ) =>
    entry && reportData ? (
      <ReportErrorButton
        resortId={reportData.resort.id}
        kind="ticket"
        label={`${row.label}・${audience.label}の料金の間違いを報告`}
        context={{
          type: "price-entry",
          seasonId: reportData.season.id,
          schemaVersion: reportData.schema_version,
          productLabel: row.label,
          audience,
          entry,
          offer: reportData.offers.find(offer => offer.id === entry.offerId),
          conditions: row.conditions,
        }}
      >
        <PriceValue entry={entry} />
      </ReportErrorButton>
    ) : (
      <PriceValue entry={entry} />
    );

  return (
    <>
      {hasSubRows && (
        <TableRow>
          <TableHead
            scope="rowgroup"
            colSpan={audiences.length + 1}
            className="sticky left-0 bg-card px-2.5 pt-2 pb-0.5 text-left font-normal @min-[28rem]/price-table:px-3"
          >
            <RowLabel row={row} />
          </TableHead>
        </TableRow>
      )}
      {subRows.map((subRow, subIndex) => (
        <TableRow key={subRow.key}>
          <TableHead
            scope="row"
            className={cn(STICKY_CELL, "font-normal text-foreground")}
          >
            {hasSubRows ? (
              <span className="block pl-2 text-slate-700 text-xs leading-snug">
                {subRow.label}
                {subRow.period && (
                  <span className="block text-slate-500 text-xs">
                    {subRow.period}
                  </span>
                )}
              </span>
            ) : (
              <RowLabel row={row} />
            )}
          </TableHead>
          {row.spansAllAudiences ? (
            <TableCell
              colSpan={audiences.length}
              className={cn(PRICE_CELL, "text-center")}
            >
              {price(entryFor(audiences[0].id, subRow), audiences[0])}
            </TableCell>
          ) : (
            audiences.map(audience => {
              if (spansSubRows(audience.id)) {
                if (subIndex > 0) return null;
                return (
                  <TableCell
                    key={audience.id}
                    rowSpan={subRows.length}
                    className={PRICE_CELL}
                  >
                    {price(cellOf(audience.id)?.entries[0], audience)}
                  </TableCell>
                );
              }
              return (
                <TableCell key={audience.id} className={PRICE_CELL}>
                  {price(entryFor(audience.id, subRow), audience)}
                </TableCell>
              );
            })
          )}
        </TableRow>
      ))}
    </>
  );
};

export const PriceGrid = ({
  table,
  firstColumnLabel = "券種",
  reportData,
}: {
  table: PriceTable;
  firstColumnLabel?: string;
  reportData?: LiftTicketData;
}) => (
  <Table containerClassName="@container/price-table" className="w-full">
    <TableHeader>
      <TableRow>
        <TableHead
          scope="col"
          className="sticky left-0 z-10 bg-muted/70 px-2.5 py-2 text-left font-semibold text-foreground @min-[28rem]/price-table:px-3"
        >
          {firstColumnLabel}
        </TableHead>
        {table.audiences.map(audience => (
          <TableHead
            key={audience.id}
            scope="col"
            className="px-1.5 py-2 text-right align-bottom text-foreground font-semibold whitespace-nowrap @min-[28rem]/price-table:px-3"
          >
            {audience.label}
            {audience.ageLabel && (
              <span className="block text-slate-500 text-xs font-normal">
                {audience.ageLabel}
              </span>
            )}
          </TableHead>
        ))}
      </TableRow>
    </TableHeader>
    <TableBody>
      {table.rows.map(row => (
        <TableRows
          key={row.key}
          row={row}
          audiences={table.audiences}
          reportData={reportData}
        />
      ))}
    </TableBody>
  </Table>
);

/**
 * メインのリンクが未登録のスキー場で、表の見出しに出す出典。
 * 半分以上の行が使っている出典だけを出す（券ごとの商品ページを何十個も並べない）
 */
export const tableSourcesOf = (table: PriceTable) =>
  splitSources(
    table.rows.map(row =>
      [...row.cells.values()].flatMap(cell =>
        cell.entries.flatMap(entry => entry.sourceNumbers),
      ),
    ),
  ).common;

/**
 * 料金表の見出しに出すリンク。メインのリンク（公式の料金表と、Webの購入ページの入口）
 * だけを出す。未登録のスキー場は、表の多くの行が拠っている出典を出す
 */
export const TableLinks = ({
  priceUrl,
  purchaseUrl,
  fallback,
}: {
  priceUrl?: string | null;
  purchaseUrl?: string | null;
  /** メインのリンクが無いときに出すもの */
  fallback: ReactNode;
}) =>
  priceUrl || purchaseUrl ? (
    <span className="inline-flex flex-wrap gap-1">
      {priceUrl && (
        <LinkChip href={priceUrl} tooltip={priceUrl}>
          出典
        </LinkChip>
      )}
      {purchaseUrl && (
        <LinkChip href={purchaseUrl} tooltip={purchaseUrl} tone="purchase">
          購入
        </LinkChip>
      )}
    </span>
  ) : (
    fallback
  );

export const LiftTicketPriceTable = ({
  data,
  scope,
}: {
  data: LiftTicketData;
  /** 呼び出し側で券の種類を選んでいるときに渡す。表の中の切り替えは出さない */
  scope?: TableMode;
}) => {
  const [selectedMode, setMode] = useState<TableMode>("single");
  const mode = scope ?? selectedMode;
  const sharedPartners = useMemo(
    () => sharedResortsOf(data.products),
    [data.products],
  );
  const tables = useMemo(
    () => buildLiftTicketPriceTables(data, { scope: mode }),
    [data, mode],
  );

  const modes: Array<[TableMode, string]> = [
    ["single", "このスキー場のみ"],
    [
      "shared",
      sharedPartners.length > 0
        ? `共通券（${sharedPartners.map(partner => partner.nameJa).join("・")}）`
        : "共通券",
    ],
  ];

  // 通常料金と条件付き料金を分ける。同じ表に並べると
  // 「誰でもその値段で買える」と誤読される
  const sections = [
    { key: "base", title: "通常料金", table: tables.base },
    { key: "discount", title: "条件付きの料金", table: tables.discount },
  ].filter(section => section.table.rows.length > 0);
  const hasMainLinks = Boolean(
    data.main_links?.lift_price_url || data.main_links?.lift_purchase_url,
  );

  const fees = data.fees.filter(fee => fee.amount != null);
  const tags = new Set(
    sections.flatMap(section =>
      section.table.rows.flatMap(row =>
        [...row.cells.values()].flatMap(cell =>
          cell.entries.map(entry => entry.purchaseTag),
        ),
      ),
    ),
  );

  return (
    <div className="flex flex-col gap-4">
      {!scope && sharedPartners.length > 0 && (
        <div className="flex gap-2 flex-wrap">
          {modes.map(([value, label]) => {
            const isActive = mode === value;
            return (
              <Button
                key={value}
                type="button"
                size="xs"
                variant={isActive ? "default" : "outline"}
                className={cn(
                  "h-8 px-3 rounded-full",
                  !isActive && "text-slate-700",
                )}
                onClick={() => setMode(value)}
              >
                {label}
              </Button>
            );
          })}
        </div>
      )}

      {sections.map((section, index) => (
        <div key={section.key} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="text-slate-900 text-sm font-semibold font-heading">
              {section.title}
            </p>
            {/* メインのリンクは最初の表にだけ出す（同じリンクを表ごとに繰り返さない） */}
            {(index === 0 || !hasMainLinks) && (
              <TableLinks
                priceUrl={data.main_links?.lift_price_url}
                purchaseUrl={data.main_links?.lift_purchase_url}
                fallback={
                  <SourceLinks
                    numbers={tableSourcesOf(section.table)}
                    references={tables.references}
                  />
                }
              />
            )}
          </div>
          {section.key === "discount" && (
            <p className="text-slate-500 text-xs">
              会員・宿泊者・特定日などの条件があります。詳細は公式サイトで確認してください。
            </p>
          )}
          <PriceGrid table={section.table} reportData={data} />
        </div>
      ))}

      {sections.length === 0 && (
        <Card>
          <CardContent className="py-8 text-center">
            <p className="text-slate-500 text-sm font-semibold">
              この区分の料金はありません。
            </p>
          </CardContent>
        </Card>
      )}

      <p className="text-slate-500 text-xs leading-relaxed">
        単位: 円
        {data.calculation_policy?.tax_included === true ? "（税込）" : ""}
        {tags.has("Web") && (
          <>
            ・<span className="text-blue-700 font-bold">青字</span>は
            Webで買った場合の料金（下の小さい数字は窓口）
          </>
        )}
        {tags.has("前売") && !tags.has("Web") && "・青字は前売の料金"}
        {fees.length > 0 &&
          `・別途 ${fees
            .map(
              fee =>
                `${fee.official_label_ja ?? fee.name_ja} ${(fee.amount ?? 0).toLocaleString("ja-JP")}円`,
            )
            .join(" / ")}`}
      </p>
    </div>
  );
};
