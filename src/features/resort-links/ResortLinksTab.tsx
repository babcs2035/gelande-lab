"use client";

import Image from "next/image";
import { type ReactNode, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Resort } from "@/features/resort-detail/types";
import { cn } from "@/lib/utils";
import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import { LoadingSpinner } from "@/shared/components/LoadingSpinner";
import { useAppLink } from "@/shared/hooks/useAppLink";
import { BASE_PATH } from "@/shared/utils/basePath";
import linkSourcesJson from "./linkSources.json";
import {
  mergedLinkName,
  type ResortLinkGroupView,
  type ResortLinkItem,
} from "./model";
import { useResortLinkGroups } from "./useResortLinkGroups";

/** 1つの種類で最初に見せる件数。ツアー会社や動画は数十件になることがある */
const INITIAL_LINKS_PER_TYPE = 8;
const SOURCE_NAMES = new Map(
  linkSourcesJson.sources.map(source => [source.id, source.name]),
);

/**
 * 天気タブのリンクと同じデザイン（細い枠線＋背景色＋ホバーで muted）。
 * 数十個並ぶのでサイズだけ小さく (text-xs) し、太さ (600) は天気に揃える
 */
export const resortLinkChipClassName =
  "inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-semibold leading-4 text-primary transition-colors duration-150 hover:bg-muted hover:no-underline";

/** 外部サイト（ツアー会社など）のリンクか。公式と、種類そのものがサイト名のもの（tenki.jp など）は違う */
const isSiteLink = (link: ResortLinkItem) =>
  link.source !== "official" && SOURCE_NAMES.has(link.source);

/** SNSの種類に添えるロゴ（public/social）。X は白の原画を明るい背景で黒く見せる */
const SOCIAL_ICONS: Record<string, { src: string; className?: string }> = {
  x: { src: "x.svg", className: "invert" },
  instagram: { src: "instagram.png" },
  facebook: { src: "facebook.png" },
};

export function TypeIcon({
  type,
  onDark = false,
}: {
  type: string;
  /** 黒い背景に置くとき。X の白い原画をそのまま出す */
  onDark?: boolean;
}) {
  const icon = SOCIAL_ICONS[type];
  if (!icon) return null;
  return (
    <Image
      src={`${BASE_PATH}/social/${icon.src}`}
      alt=""
      aria-hidden="true"
      width={16}
      height={16}
      unoptimized
      className={cn(
        "size-4 shrink-0 object-contain",
        !onDark && icon.className,
      )}
    />
  );
}

const linkKey = (link: ResortLinkItem) =>
  `${link.source}\n${link.label}\n${link.url}`;

function LinkChip({
  link,
  text,
  tooltip,
  className,
  icon,
}: {
  link: ResortLinkItem;
  text: string;
  tooltip?: ReactNode;
  className?: string;
  icon?: ReactNode;
}) {
  // Windy などはスマホならアプリで開く
  const appLink = useAppLink(link.url);
  return (
    <ExternalLinkComponent
      {...appLink}
      tooltip={tooltip}
      className={cn(resortLinkChipClassName, className)}
    >
      {icon}
      <span className="truncate">{text}</span>
    </ExternalLinkComponent>
  );
}

/**
 * 件数の多い種類のリンク（えすぺゆきの動画、外部割引など）。種類名の小見出しの下に、区別の名前のチップを並べる。
 * 補足つきは1行を使い、補足は1行に収める（長ければ省略）
 */
function ManyLinks({ type }: { type: LinkTypeView }) {
  const [expanded, setExpanded] = useState(false);
  const links = ownLinks(type);
  const shown = expanded ? links : links.slice(0, INITIAL_LINKS_PER_TYPE);
  const hidden = links.length - shown.length;
  return (
    <div className="min-w-0">
      <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
        <TypeIcon type={type.type} />
        {type.label}
      </p>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {shown.map((link, index) => {
          const text = link.mergedTypes?.length
            ? mergedLinkName([type.type, ...link.mergedTypes])
            : (link.label ?? `${type.label} ${index + 1}`);
          if (!link.note)
            return <LinkChip key={linkKey(link)} link={link} text={text} />;
          return (
            <span
              key={linkKey(link)}
              className="flex min-w-0 basis-full items-center gap-1.5"
            >
              <LinkChip
                link={link}
                text={text}
                className="max-w-[70%] shrink-0"
              />
              <span className="min-w-0 truncate text-xs text-slate-500">
                {link.note}
              </span>
            </span>
          );
        })}
        {links.length > INITIAL_LINKS_PER_TYPE && (
          <Button
            variant="ghost"
            size="xs"
            className="whitespace-nowrap text-slate-600"
            aria-expanded={expanded}
            onClick={() => setExpanded(value => !value)}
          >
            {expanded ? "たたむ" : `ほか${hidden}件`}
          </Button>
        )}
      </div>
    </div>
  );
}

/** 種類名のボタンで並べられるのは、公式などのリンクが3件まで（多いものは種類名の小見出しの下にまとめる） */
const MAX_NAMED_BUTTONS = 3;

type LinkTypeView = ResortLinkGroupView["types"][number];

/** 公式など、種類名のボタンで出すリンク（外部サイトは会社名のボタンで別に出す） */
const ownLinks = (type: LinkTypeView) =>
  type.links.filter(link => !isSiteLink(link));

/** 種類名のボタン（例: 「コース営業状況」）。押すとそのページを別タブで開く */
function TypeButtons({ type }: { type: LinkTypeView }) {
  const links = ownLinks(type);
  return links.map((link, index) => {
    // 同じページに別の種類もある（料金表にレンタルも載っているなど）ときは、名前を並べたボタン1つ
    if (link.mergedTypes?.length)
      return (
        <LinkChip
          key={linkKey(link)}
          link={link}
          text={mergedLinkName([type.type, ...link.mergedTypes])}
          tooltip={link.note ?? undefined}
          icon={<TypeIcon type={type.type} />}
        />
      );
    // 1件なら種類名だけ。複数なら区別の名前か番号を添える（レンタル（予約）・ゲレンデマップ 2）
    const suffix =
      links.length === 1
        ? ""
        : link.label
          ? `（${link.label}）`
          : index > 0
            ? ` ${index + 1}`
            : "";
    const detail = [link.label, link.note].filter(Boolean).join(" / ");
    return (
      <LinkChip
        key={linkKey(link)}
        link={link}
        text={`${type.label}${suffix}`}
        tooltip={detail || undefined}
        icon={<TypeIcon type={type.type} />}
      />
    );
  });
}

/** 外部サイト（ツアー会社など）のリンクは、会社名のボタン1つ。押すとそのサイトのスキー場ページを開く */
function SiteButtons({ type }: { type: LinkTypeView }) {
  return type.links
    .filter(isSiteLink)
    .map(link => (
      <LinkChip
        key={linkKey(link)}
        link={link}
        text={`${SOURCE_NAMES.get(link.source) ?? link.source}${link.label ? `（${link.label}）` : ""}`}
        tooltip={`${type.label}: ${SOURCE_NAMES.get(link.source) ?? link.source}`}
      />
    ));
}

/**
 * 1グループ分のリンク（見出しなし）。種類名のボタンと会社名のボタンを横に並べ、
 * 公式のリンクが4件以上ある種類だけ、種類名の小見出しの下にまとめる。
 * 比較のリンク集では、グループを行・スキー場を列にした表のマスにそのまま入れる。
 */
export function LinkGroupBody({ group }: { group: ResortLinkGroupView }) {
  const many = (type: LinkTypeView) =>
    ownLinks(type).length > MAX_NAMED_BUTTONS;
  const inline = group.types.filter(type => !many(type));
  const manyTypes = group.types.filter(many);
  return (
    <div className="space-y-2">
      {(inline.length > 0 ||
        group.types.some(type => type.links.some(isSiteLink))) && (
        <div className="flex flex-wrap gap-1.5">
          {inline.map(type => (
            <TypeButtons key={type.type} type={type} />
          ))}
          {group.types.map(type => (
            <SiteButtons key={type.type} type={type} />
          ))}
        </div>
      )}
      {manyTypes.map(type => (
        <ManyLinks key={type.type} type={type} />
      ))}
    </div>
  );
}

/** グループ名の小見出しつきで、全グループを縦に並べる */
export function LinkGroups({ groups }: { groups: ResortLinkGroupView[] }) {
  return (
    <div className="space-y-3">
      {groups.map(group => (
        <section key={group.id} aria-label={group.label}>
          <h3 className="mb-1.5 text-sm font-semibold text-slate-900">
            {group.label}
          </h3>
          <LinkGroupBody group={group} />
        </section>
      ))}
    </div>
  );
}

/**
 * スキー場のリンク一覧。どのスキー場でも同じグループ・同じ並び順で出し、リンクの無い種類は出さない。
 * 営業状況・リフト券のURLは詳細データから、公式ページ・ツアー・SNS（X・Instagram・Facebook はロゴつき）などはタブを開いたときに読む。
 */
export function ResortLinksTab({ resort }: { resort: Resort }) {
  const resorts = useMemo(() => [resort], [resort]);
  const [entry] = useResortLinkGroups(resorts);

  if (!entry || entry.isLoading)
    return <LoadingSpinner className="h-48 bg-transparent" />;
  return (
    <section aria-label="リンク" className="min-w-0">
      <LinkGroups groups={entry.groups} />
      {entry.failed && <LinkLoadFailedNote />}
    </section>
  );
}

/** 概要タブに出す、よく開くリンクの種類（この順に並べる） */
const QUICK_LINK_TYPES = ["officialTop", "news", "x", "instagram", "facebook"];

/**
 * 概要タブに置く、よく開くリンク（公式サイト・お知らせ・X・Instagram・Facebook）の1行。
 * リンク集と同じ読み込み・同じボタンの形で出し、スマホでも1行に収める。
 * 公式サイト・お知らせは1件目だけを名前で、SNS はアカウントごとにロゴだけで出す
 * （名前は aria-label とツールチップに持たせる）。残りはリンク集にある。
 * 読み込み中もボタン1段分の高さを先に取り、届いたときに下の表示が跳ねないようにする。
 */
export function ResortQuickLinks({ resort }: { resort: Resort }) {
  const resorts = useMemo(() => [resort], [resort]);
  const [entry] = useResortLinkGroups(resorts);
  const types = entry?.groups.flatMap(group => group.types) ?? [];
  const links = QUICK_LINK_TYPES.flatMap(type => {
    const view = types.find(item => item.type === type);
    if (!view) return [];
    const own = ownLinks(view);
    const isSocial = Boolean(SOCIAL_ICONS[type]);
    return (isSocial ? own : own.slice(0, 1)).map(link => ({
      link,
      type,
      isSocial,
      name: `${view.label}${isSocial && link.label ? `（${link.label}）` : ""}`,
    }));
  });
  if (entry && !entry.isLoading && links.length === 0) return null;
  return (
    <nav
      aria-label="公式サイト・SNS"
      className="flex min-h-[30px] flex-wrap gap-1"
    >
      {links.map(({ link, type, isSocial, name }) =>
        isSocial ? (
          <ExternalLinkComponent
            key={linkKey(link)}
            href={link.url}
            tooltip={name}
            aria-label={name}
            // ロゴだけで外部サイトと分かるので、矢印は省いて1行に収める
            iconClassName="hidden"
            className={cn(resortLinkChipClassName, "px-1.5")}
          >
            <TypeIcon type={type} />
          </ExternalLinkComponent>
        ) : (
          <LinkChip key={linkKey(link)} link={link} text={name} />
        ),
      )}
    </nav>
  );
}

/** リンクのテーブルを読めなかったときの一言。詳細データが持つリンクは出ている */
export function LinkLoadFailedNote() {
  return (
    <p className="mt-3 text-xs text-slate-500">
      一部のリンクを読み込めませんでした。
    </p>
  );
}
