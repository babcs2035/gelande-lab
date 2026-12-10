import { RESORT_FEATURES, type ResortFeatureId } from "@/shared/resortFeatures";

/**
 * そのスキー場にある施設（ゴンドラ・高速リフト・キッズパークなど）のチップ。
 * 絞り込みの「施設」と同じ項目・同じ並びで、詳細ヘッダーの所在地の行に続けて出す。
 * 行が足りないときは親の折り返しで次の行へ送るので、1つずつ並べて返す。
 */
export function ResortFacilityChips({
  ids,
}: {
  /** オフライン用に保存した古い一覧には無い */
  ids: readonly ResortFeatureId[] | null | undefined;
}) {
  if (!ids?.length) return null;
  return (
    <>
      {RESORT_FEATURES.filter(feature => ids.includes(feature.id)).map(
        feature => (
          <span
            key={feature.id}
            // 押せる雪マジ・EV充電のチップ（丸い枠）と見分けがつくよう、一覧の施設と同じ角の札にする
            className="inline-flex h-5 shrink-0 items-center rounded bg-slate-100 px-1 text-xs font-semibold whitespace-nowrap text-slate-700"
          >
            {feature.label}
          </span>
        ),
      )}
    </>
  );
}
