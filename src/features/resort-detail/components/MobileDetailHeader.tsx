"use client";

import type { ReactNode } from "react";
import { FavoriteButton } from "@/features/favorites/FavoriteButton";
import { CopyResortNameButton } from "@/shared/components/CopyResortNameButton";
import { FormerResortNames } from "@/shared/components/FormerResortNames";
import { PanelCloseButton } from "@/shared/components/PanelCloseButton";
import { RubyText } from "@/shared/components/RubyText";
import type {
  ResortFormerName,
  ResortRubySegment,
} from "@/shared/types/resortReading";
import { getDisplayFormerNames } from "@/shared/utils/displayFormerNames";
import { useDetailHeaderActions } from "../detailHeaderActions";
import {
  ResortFeatureChips,
  type ResortFeatureData,
} from "./ResortFeatureChips";

type Props = {
  resortId: string | null;
  name: string;
  nameRuby: ResortRubySegment[] | null;
  formerNames: ResortFormerName[];
  prefecture: string;
  town: string;
  hasYukiMagi: boolean;
  hasEvCharger: boolean;
  /** 詳細の読み込み前は null（雪マジ・EV充電のチップは押せない） */
  features: ResortFeatureData | null;
  /** 絞り込みで選んだ施設のページへ飛ぶチップ（FacilityLinkChips） */
  facilityLinks?: ReactNode;
  onClose: () => void;
};

/**
 * スマホの詳細の見出し。下シートの一番上に置く。シートを畳んだときは、
 * この見出しとすぐ下のタブまでが残る。
 *
 * 名前・所在地の右に、お気に入り・閉じるを1行で並べる。
 * ボタンを縦に積むと見出しが2段分の高さになり、地図が狭くなる。
 * 「＋比較」は画面の右下に浮かせて出す。
 */
export const MobileDetailHeader = ({
  resortId,
  name,
  nameRuby,
  formerNames,
  prefecture,
  town,
  hasYukiMagi,
  hasEvCharger,
  features,
  facilityLinks,
  onClose,
}: Props) => {
  const actions = useDetailHeaderActions();
  const displayFormerNames = getDisplayFormerNames(
    { nameJa: name, nameRuby },
    formerNames,
  );
  const location = [prefecture, town].filter(Boolean).join("・");

  return (
    <div className="flex shrink-0 items-center gap-2 px-3 pb-1.5">
      <div className="min-w-0 flex-1">
        <h2 className="truncate-2 font-heading text-lg font-bold leading-snug text-foreground">
          <RubyText segments={nameRuby} fallback={name} />
          {/* 名前のすぐ後ろに置く。行ボックスを広げないよう行送りより小さくする */}
          <CopyResortNameButton
            name={name}
            className="ml-1 size-5 align-middle"
          />
        </h2>
        {displayFormerNames.length > 0 && (
          <p className="mt-0.5 truncate text-xs leading-snug text-muted-foreground">
            旧称: <FormerResortNames names={displayFormerNames} />
          </p>
        )}
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs font-medium leading-snug text-muted-foreground">
          {/* 県・市町村のどちらかが未取得のときに区切り文字だけが残らないようにする */}
          {location && <span className="truncate">{location}</span>}
          <ResortFeatureChips
            hasYukiMagi={hasYukiMagi}
            hasEvCharger={hasEvCharger}
            data={features}
            size="sm"
          />
          {facilityLinks}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {resortId && actions.favorite && (
          <FavoriteButton resortId={resortId} name={name} />
        )}
        <PanelCloseButton label="詳細を閉じる" onClose={onClose} />
      </div>
    </div>
  );
};
