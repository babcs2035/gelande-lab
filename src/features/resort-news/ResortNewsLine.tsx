import { cn } from "@/lib/utils";
import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import {
  formatResortNewsPublishedDay,
  type ResortNewsBriefTone,
  type ResortNewsTone,
  type ResortNewsView,
  resortNewsKindOf,
} from "./model";

const TONE_CLASSES: Record<ResortNewsTone, { band: string; chip: string }> = {
  stop: { band: "bg-red-50", chip: "bg-red-600" },
  warn: { band: "bg-amber-50", chip: "bg-amber-700" },
  good: { band: "bg-sky-50", chip: "bg-sky-700" },
  plain: { band: "bg-gray-100", chip: "bg-gray-600" },
};

/** AIが書いた一言の明暗を、種類の色分けと同じ色に当てる */
const BRIEF_TONES: Record<ResortNewsBriefTone, ResortNewsTone> = {
  bright: "good",
  dark: "stop",
  neutral: "plain",
};

type Toned = Pick<ResortNewsView, "kind" | "briefTone">;

/** 帯の色。AIの一言は明暗、管理画面の投稿は種類で決まる */
const bandClass = (news: Toned) =>
  TONE_CLASSES[
    news.briefTone
      ? BRIEF_TONES[news.briefTone]
      : resortNewsKindOf(news.kind).tone
  ].band;

const KindChip = ({ news }: { news: Pick<ResortNewsView, "kind"> }) => {
  const kind = resortNewsKindOf(news.kind);
  return (
    <span
      className={cn(
        "shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold text-white",
        TONE_CLASSES[kind.tone].chip,
      )}
    >
      {kind.label}
    </span>
  );
};

/**
 * 一言ニュースの1行（一覧のカード・比較の概要カード・管理画面の見え方の確認）。
 * 雪マジ・EV充電の行と同じ形で、必ず1行に収め、はみ出す分は省略（…）にする。
 */
export const ResortNewsLine = ({
  news,
  className,
}: {
  news: Pick<ResortNewsView, "kind" | "text" | "briefTone"> & {
    publishedAt?: string;
  };
  className?: string;
}) => {
  const day = news.publishedAt
    ? formatResortNewsPublishedDay(news.publishedAt)
    : "";
  return (
    <p
      className={cn(
        "flex min-w-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-xs leading-4",
        bandClass(news),
        className,
      )}
    >
      {!news.briefTone && <KindChip news={news} />}
      <span
        title={news.text}
        className={cn(
          "min-w-0 flex-1 truncate text-xs font-bold leading-tight text-gray-700",
          // ラベルが無い行も、ラベルのある行と同じ高さにそろえる
          news.briefTone && "py-0.5",
        )}
      >
        {news.text}
      </span>
      {day && (
        <span className="shrink-0 text-xs tabular-nums text-gray-500">
          {day}
        </span>
      )}
    </p>
  );
};

/** 詳細の営業状況に出す一言ニュース。一言・補足・掲載日・出典を、掲載中のものだけ2件まで出す */
export const ResortNewsNotices = ({ news }: { news: ResortNewsView[] }) =>
  news.length === 0 ? null : (
    <div className="space-y-1">
      {news.slice(0, 2).map(item => (
        <div
          key={item.id}
          className={cn("min-w-0 rounded-lg px-2 py-1.5", bandClass(item))}
        >
          <p className="flex min-w-0 items-start gap-1.5 text-sm font-semibold leading-5 text-slate-900">
            {!item.briefTone && <KindChip news={item} />}
            <span className="min-w-0 break-words">{item.text}</span>
          </p>
          {item.body && (
            <p className="mt-0.5 break-words text-sm leading-5 text-slate-700">
              {item.body}
            </p>
          )}
          <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-slate-500">
            <span className="tabular-nums">
              {formatResortNewsPublishedDay(item.publishedAt)}
            </span>
            {item.sourceUrl && (
              <ExternalLinkComponent
                href={item.sourceUrl}
                className="font-medium text-primary"
                iconClassName="size-3 shrink-0"
              >
                出典
              </ExternalLinkComponent>
            )}
          </p>
        </div>
      ))}
    </div>
  );
