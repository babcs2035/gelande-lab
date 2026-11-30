// コース・リフトの分布（難易度・斜度・種別）をドーナツ図で出す。
// セグメントは区分ごとに固定色、中央に合計、右に凡例（値・割合）を添える。
// 色は呼び出し側が一覧表・地図と同じ色を渡す（本コンポーネントは色を決めない）。
import { cn } from "@/lib/utils";
import { formatKm } from "./DistributionChart";

export type DonutSegment = {
  label: string;
  /** 割合に使う値（距離 m など） */
  value: number;
  color: string;
};

// ドーナツの幾何。viewBox 120、外径 56・内径 34、セグメント間 2px の gap
const VIEW = 120;
const CENTER = VIEW / 2;
const R_OUTER = 56;
const R_INNER = 34;
const GAP_PX = 2;
const GAP_ANGLE = GAP_PX / ((R_OUTER + R_INNER) / 2);

const polar = (radius: number, angle: number) => ({
  x: CENTER + radius * Math.cos(angle),
  y: CENTER + radius * Math.sin(angle),
});

/** アニュラーセクター（ドーナツの1区分）の path。角度はラジアン。 */
function annularSector(start: number, end: number): string {
  const largeArc = end - start > Math.PI ? 1 : 0;
  const o0 = polar(R_OUTER, start);
  const o1 = polar(R_OUTER, end);
  const i1 = polar(R_INNER, end);
  const i0 = polar(R_INNER, start);
  return [
    `M ${o0.x} ${o0.y}`,
    `A ${R_OUTER} ${R_OUTER} 0 ${largeArc} 1 ${o1.x} ${o1.y}`,
    `L ${i1.x} ${i1.y}`,
    `A ${R_INNER} ${R_INNER} 0 ${largeArc} 0 ${i0.x} ${i0.y}`,
    "Z",
  ].join(" ");
}

/** 割合は整数で十分。0 ではないのに丸めると 0 になるものは「<1」にする */
const formatPercent = (value: number, total: number) => {
  if (!total || value <= 0) return "0";
  const percent = (value / total) * 100;
  return percent < 0.5 ? "<1" : String(Math.round(percent));
};

export function DonutChart({
  title,
  segments,
  note,
  emptyText,
  centerLabel,
  centerSublabel,
  formatValue = value => `${formatKm(value)}km`,
  frameless = false,
}: {
  title: string;
  segments: DonutSegment[];
  /** 図の下に添える補足（集計から除いたものなど） */
  note?: string;
  emptyText: string;
  /** 中央に出す合計（例: "12.3"） */
  centerLabel?: string;
  /** 中央の合計の下に出す単位・補足（例: "km"） */
  centerSublabel?: string;
  /** 凡例の値の表示（距離なら km 化、本数なら「本」付けなど） */
  formatValue?: (value: number) => string;
  /**
   * 外枠（border・角丸・背景）を描かない。外側に枠付きのカードがある
   * 比較モーダルで使う（枠が二重になるのを防ぐ）。
   */
  frameless?: boolean;
}) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (total <= 0) {
    return (
      <section className="space-y-1">
        <h2 className="text-sm font-semibold text-slate-900 font-heading">
          {title}
        </h2>
        <p className="text-sm text-slate-700">{emptyText}</p>
      </section>
    );
  }
  // 上（-90°）から時計回りに並べる。各セグメントの両端に gap/2 を空けて隣と 2px 分ける
  let cursor = -Math.PI / 2;
  const arcs = segments
    .filter(s => s.value > 0)
    .map(s => {
      const sweep = (s.value / total) * Math.PI * 2;
      const gap = Math.min(GAP_ANGLE, sweep / 2);
      const start = cursor + gap / 2;
      const end = cursor + sweep - gap / 2;
      cursor += sweep;
      return { ...s, start, end };
    })
    .filter(a => a.end - a.start > 0.001);
  const visible = segments.filter(s => s.value > 0);
  const ariaLabel = visible
    .map(
      s =>
        `${s.label} ${formatValue(s.value)}（${formatPercent(s.value, total)}%）`,
    )
    .join("・");
  return (
    <section className="space-y-1">
      {/* 外枠・角丸・背景は一覧表（共通 Table の rounded-lg）と揃える。
          frameless 時は外側のカードが枠を担うので枠を描かない */}
      <div
        className={cn(
          !frameless && "rounded-lg border border-border bg-card p-3",
        )}
      >
        <h2 className="text-sm font-semibold text-slate-900 font-heading">
          {title}
        </h2>
        <div className="mt-2 flex items-center gap-3">
          <div className="relative size-24 shrink-0">
            <svg
              viewBox={`0 0 ${VIEW} ${VIEW}`}
              role="img"
              aria-label={`${title}: ${ariaLabel}`}
              className="size-full"
            >
              {arcs.map(a => (
                <path
                  key={a.label}
                  d={annularSector(a.start, a.end)}
                  fill={a.color}
                />
              ))}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              {centerLabel && (
                <span className="text-sm font-bold tabular-nums text-slate-900">
                  {centerLabel}
                </span>
              )}
              {centerSublabel && (
                <span className="text-xs leading-tight text-slate-500">
                  {centerSublabel}
                </span>
              )}
            </div>
          </div>
          <ul className="min-w-0 flex-1 space-y-1">
            {visible.map(s => (
              <li key={s.label} className="flex items-center gap-1.5 text-xs">
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-sm"
                  style={{ background: s.color }}
                />
                <span className="min-w-0 truncate text-slate-700">
                  {s.label}
                </span>
                <span className="ml-auto shrink-0 font-semibold tabular-nums text-slate-900">
                  {formatValue(s.value)}
                </span>
                <span className="w-7 shrink-0 text-right tabular-nums text-slate-500">
                  {formatPercent(s.value, total)}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {note && <p className="text-xs text-slate-600">{note}</p>}
    </section>
  );
}
