import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { conditionText, record } from "../utils/currentConditions";
import { formatPublishedDate } from "../utils/operationDates";

const observationText = (value: unknown) => {
  const text = conditionText(value);
  return text && /^[—–]+$/u.test(text) ? null : text;
};

const fields = [
  { key: "snowDepth", label: "積雪", unit: "cm" },
  { key: "snowfall", label: "新雪", unit: "cm" },
  { key: "weather", label: "天候", unit: "" },
  { key: "temperature", label: "気温", unit: "℃" },
  { key: "windSpeed", label: "風速", unit: "m/s" },
  { key: "condition", label: "雪質・状態", unit: "" },
];

export function ConditionTable({
  data,
  hideLocation = false,
  fields: fieldKeys,
}: {
  data: unknown;
  /** 地点列を隠す（地点が1つで名前を出したくないとき） */
  hideLocation?: boolean;
  /** 表示する項目を key で限定する。省略時は全項目 */
  fields?: string[];
}) {
  const points = Object.entries(record(data)).map(([name, value]) => ({
    name,
    values: record(value),
    updatedAt: formatPublishedDate(
      record(value).updateTime ?? record(value).update ?? record(value).time,
    ),
  }));
  const columns = fields
    .filter(field => !fieldKeys || fieldKeys.includes(field.key))
    .filter(field =>
      points.some(point => observationText(point.values[field.key]) !== null),
    );
  const hasUpdates = points.some(point => point.updatedAt);
  const showLocation =
    !hideLocation &&
    (hasUpdates || !(points.length === 1 && points[0].name === "中腹"));
  if (!columns.length)
    return (
      <p className="text-sm text-slate-700">
        コンディションの情報はありません。
      </p>
    );
  return (
    // isolate で独立したスタッキングコンテキストにして、観測地点列の sticky が
    // ページ全体をスクロールするタブバーなど、外側の sticky 要素と
    // z-index・描画順で干渉しないようにする（高速スクロール時に一瞬重なる不具合の対策）。
    <Table
      aria-label="コンディション"
      containerClassName="@container/conditions isolate rounded-lg"
      className="text-left"
    >
      <TableHeader className="bg-muted">
        <TableRow>
          {showLocation && (
            <TableHead
              scope="col"
              className="sticky left-0 z-10 whitespace-nowrap bg-muted px-2 py-1.5 font-medium shadow-[1px_0_0_0_var(--color-border)] will-change-transform md:@min-[28rem]/conditions:py-2"
            >
              地点
            </TableHead>
          )}
          {columns.map(field => (
            <TableHead
              key={field.key}
              scope="col"
              className="whitespace-nowrap px-2 py-1.5 font-medium md:@min-[28rem]/conditions:py-2"
            >
              {field.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      {points.map(point => (
        <TableBody
          key={point.name}
          className="even:bg-muted border-b border-border last:border-b-0"
        >
          <TableRow>
            {showLocation && (
              <TableHead
                scope="row"
                className="sticky left-0 z-10 min-w-20 bg-card px-2 py-1.5 text-left font-medium shadow-[1px_0_0_0_var(--color-border)] will-change-transform md:@min-[28rem]/conditions:py-2"
              >
                <span className="block">{point.name}</span>
              </TableHead>
            )}
            {columns.map(field => {
              const text = observationText(point.values[field.key]);
              // 数値の観測値（積雪・気温・風速など）だけ数値フォントにする。
              // 天候・雪質のようなテキスト値は本文フォントのままにする。
              const isNumeric =
                text !== null && /^[+-]?\d+(?:\.\d+)?$/u.test(text);
              const value =
                text === null ? "—" : isNumeric ? `${text}${field.unit}` : text;
              return (
                <TableCell
                  key={field.key}
                  className={`min-w-12 px-2 py-1.5 tabular-nums text-foreground md:@min-[28rem]/conditions:min-w-16 md:@min-[28rem]/conditions:py-2 ${isNumeric ? "font-mono" : ""}`}
                >
                  {value}
                </TableCell>
              );
            })}
          </TableRow>
          {point.updatedAt && (
            <TableRow>
              <TableCell
                colSpan={columns.length + (showLocation ? 1 : 0)}
                className="px-2 pb-1.5 md:@min-[28rem]/conditions:pb-2"
              >
                {/* 日時は全列にまたがる行に置き、地点名の列幅で折り返さない。 */}
                <span className="sticky left-2 inline-block whitespace-nowrap rounded-md border border-blue-100 bg-blue-50 px-1.5 py-0.5 text-xs leading-4 tabular-nums text-blue-800 md:@min-[28rem]/conditions:px-2 md:@min-[28rem]/conditions:text-xs md:@min-[28rem]/conditions:leading-5">
                  <span className="sr-only">{point.name}の更新日時: </span>
                  {point.updatedAt}
                </span>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      ))}
    </Table>
  );
}
