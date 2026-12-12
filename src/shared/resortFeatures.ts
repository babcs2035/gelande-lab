/**
 * 絞り込みの「施設」の項目。並びは絞り込みのボタン順で、詳細のチップもこの順に出す。
 * どのスキー場にあるかは、一覧の読み出しと同じ問い合わせで集計する
 * （src/server/ski-resorts/features.ts）。項目を足すときは、ここと集計の両方に足す。
 */
export const RESORT_FEATURES = [
  // 地図のリフトの種類（ゴンドラ・ロープウェイ・コンビ）と、基本情報の基数
  { id: "gondola", label: "ゴンドラ" },
  // 地図のリフトで、速さが「高速」のもの
  { id: "highSpeedLift", label: "高速リフト" },
  // 公式リンクの「キッズ」
  { id: "kidsPark", label: "キッズパーク" },
  // 公式リンクの「パーク情報」「パーク状況」
  { id: "snowPark", label: "スノーパーク" },
  // リンク文書のスキースクール・スノーボードスクール
  { id: "school", label: "スクール" },
  // 画面に出しているライブカメラ
  { id: "liveCamera", label: "ライブカメラ" },
] as const;

export type ResortFeature = (typeof RESORT_FEATURES)[number];
export type ResortFeatureId = ResortFeature["id"];

export const isResortFeatureId = (value: string): value is ResortFeatureId =>
  RESORT_FEATURES.some(feature => feature.id === value);

/** 知らない項目を読み捨て、ボタン順に並べる */
export const normalizeResortFeatureIds = (
  ids: Iterable<string>,
): ResortFeatureId[] => {
  const present = new Set(ids);
  return RESORT_FEATURES.filter(feature => present.has(feature.id)).map(
    feature => feature.id,
  );
};

/**
 * 施設の案内ページ。絞り込みで施設を選んだとき、一覧カード・詳細からすぐ開けるようにする。
 * キッズパーク・スノーパークは公式リンク（resort_links）、スクールはリンク文書から1件ずつ選ぶ。
 * スクールはスキーとスノーボードで別のページのことがあるので分けて持つ。
 */
export type ResortFeatureLinks = {
  kidsPark?: string;
  snowPark?: string;
  skiSchool?: string;
  snowboardSchool?: string;
};
