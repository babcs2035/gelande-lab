import type {
  ResortFormerName,
  ResortRubySegment,
} from "@/shared/types/resortReading";
import { normalizeSearchText } from "@/shared/utils/japaneseSearchText";

/**
 * 施設の種類を表すだけの語。名前の違いを比べるときは取り除く
 * （「菅平高原スキー場」と「菅平高原スノーリゾート」を同じ名前として扱う）。
 * 長い語から順に消す。
 */
const GENERIC_WORDS = [
  "すのーふぃーるど",
  "すのーりぞーと",
  "すきーりぞーと",
  "すのーぱーく",
  "すきーぱーく",
  "すきーじょう",
  "すきー場",
  "りぞーと",
  "こくさい",
  "こうげん",
  "国際",
  "高原",
  "resort",
];

const toNameCore = (text: string) => {
  let core = normalizeSearchText(text).replace(/[\s\p{P}\p{S}]/gu, "");
  for (const word of GENERIC_WORDS) core = core.split(word).join("");
  return core;
};

const rubyReading = (segments: ResortRubySegment[] | null | undefined) =>
  segments?.map(segment => segment.ruby ?? segment.text).join("") ?? "";

/**
 * 画面に出す旧称だけを返す。
 * 旧称は、名前がすっかり変わったスキー場を昔の名前でも見つけられるようにするためのもの。
 * 種類を表す語を除いて、旧称と今の名前（表記か読み）の一方が他方に含まれていれば、
 * 見れば同じスキー場と分かるので表示しない。検索には引き続き全ての旧称を使う。
 * 例: 「白馬さのさかスキー場」→「White Resort 白馬さのさかスキー場」、
 * 「ロッテアライリゾート」→「アライスノーリゾート」。
 */
export function getDisplayFormerNames(
  current: { nameJa: string; nameRuby?: ResortRubySegment[] | null },
  formerNames: ResortFormerName[],
): ResortFormerName[] {
  const currentCores = [
    toNameCore(current.nameJa),
    toNameCore(rubyReading(current.nameRuby)),
  ].filter(core => core.length >= 2);

  return formerNames.filter(former => {
    const formerCores = [
      toNameCore(former.name),
      toNameCore(former.reading ?? rubyReading(former.nameRuby)),
    ].filter(core => core.length >= 2);
    return !formerCores.some(formerCore =>
      currentCores.some(
        currentCore =>
          currentCore.includes(formerCore) ||
          // 今の名前が短いと別の旧称の一部に偶然含まれやすいので3文字以上に限る
          (currentCore.length >= 3 && formerCore.includes(currentCore)),
      ),
    );
  });
}
