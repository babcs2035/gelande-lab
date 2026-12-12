"use client";

import { type ReactNode, useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { ResortNewsRecord } from "@/server/resort-news/contract";
import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import { UnderlineTabs } from "@/shared/components/UnderlineTabs";
import { normalizeSearchText } from "@/shared/utils/japaneseSearchText";
import { changeResortNewsStatus, postResortNews } from "./actions";
import {
  buildResortNewsText,
  formatResortNewsPublishedDay,
  isResortNewsBriefTone,
  isResortNewsKind,
  RESORT_NEWS_BODY_MAX,
  RESORT_NEWS_KIND_INPUT_ORDER,
  RESORT_NEWS_REASON_LABELS,
  RESORT_NEWS_REASONS,
  RESORT_NEWS_TEXT_MAX,
  type ResortNewsKind,
  type ResortNewsReason,
  resortNewsKindOf,
  resortNewsReplacedKinds,
} from "./model";
import { ResortNewsLine } from "./ResortNewsLine";
import { buildSourceAccountIndex, sourceAccountKey } from "./sourceAccount";

export type ResortNewsAdminResort = {
  id: string;
  name: string;
  prefecture: string;
  /** 検索に使う文字（名前・略称・ふりがな・ID を正規化して連結したもの） */
  searchText: string;
  /** 出典のURLからこのスキー場を選ぶための鍵（X・Instagram のアカウント、公式サイトのホスト） */
  sourceKeys: string[];
};

type Props = {
  resorts: ResortNewsAdminResort[];
  initialNews: ResortNewsRecord[];
  /** ほかの画面や共有から渡された出典のURL（?url=） */
  initialUrl: string;
  /** 日本時間の今日（YYYY-MM-DD）と、表示時点の時刻。掲載中かどうかの判定に使う */
  today: string;
  now: string;
};

const TAB_KEYS = ["post", "published", "held", "history"] as const;
type TabKey = (typeof TAB_KEYS)[number];

const MAX_SEARCH_RESULTS = 8;
const MAX_HISTORY = 100;

const addDays = (date: string, days: number) =>
  new Date(new Date(`${date}T00:00:00Z`).getTime() + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

const FIELD_LABEL = "text-xs font-semibold text-gray-600";

const ChoiceChip = ({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) => (
  <button
    type="button"
    aria-pressed={selected}
    onClick={onClick}
    className={cn(
      "h-8 cursor-pointer whitespace-nowrap rounded-full border px-3 text-sm font-semibold transition-colors",
      selected
        ? "border-primary bg-primary text-primary-foreground"
        : "border-gray-300 bg-white text-gray-800 hover:bg-gray-100",
    )}
  >
    {children}
  </button>
);

const HISTORY_STATUS_LABELS: Record<string, string> = {
  withdrawn: "取り下げ",
  replaced: "置き換え",
  published: "期限切れ",
  held: "保留",
};

export function ResortNewsAdminClient({
  resorts,
  initialNews,
  initialUrl,
  today,
  now,
}: Props) {
  const resortById = useMemo(
    () => new Map(resorts.map(resort => [resort.id, resort])),
    [resorts],
  );
  const sourceIndex = useMemo(
    () => buildSourceAccountIndex(resorts),
    [resorts],
  );
  const resortIdOfUrl = (url: string) => {
    const key = sourceAccountKey(url);
    return key ? (sourceIndex.get(key) ?? null) : null;
  };

  const [tab, setTab] = useState<TabKey>("post");
  const [news, setNews] = useState(initialNews);
  const [query, setQuery] = useState("");
  const [resortId, setResortId] = useState<string | null>(() =>
    resortIdOfUrl(initialUrl),
  );
  const [kind, setKind] = useState<ResortNewsKind | null>(null);
  const [date, setDate] = useState("");
  const [reason, setReason] = useState<ResortNewsReason | null>(null);
  const [detail, setDetail] = useState("");
  /** 一言を手で書き換えたときの内容。null は自動で組み立てたものを使う */
  const [textOverride, setTextOverride] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [sourceUrl, setSourceUrl] = useState(initialUrl);
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  const selectedResort = resortId ? (resortById.get(resortId) ?? null) : null;
  const definition = kind ? resortNewsKindOf(kind) : null;
  const usesDate = Boolean(definition?.dateLabel);
  const generatedText = kind
    ? buildResortNewsText({
        kind,
        date: usesDate && date ? date : null,
        reason,
        detail,
      })
    : "";
  const text = textOverride ?? generatedText;
  const missing = !selectedResort
    ? "スキー場を選んでください"
    : !definition
      ? "種類を選んでください"
      : definition.dateRequired && !date
        ? `${definition.dateLabel}を入れてください`
        : definition.detailLabel && !detail.trim() && textOverride === null
          ? `${definition.detailLabel}を入れてください`
          : !text.trim()
            ? "一言を入れてください"
            : null;

  const searchResults = useMemo(() => {
    const search = normalizeSearchText(query).trim();
    if (!search) return [];
    return resorts
      .filter(resort => resort.searchText.includes(search))
      .slice(0, MAX_SEARCH_RESULTS);
  }, [query, resorts]);

  const nowTime = new Date(now).getTime();
  const groups = useMemo(() => {
    const published: ResortNewsRecord[] = [];
    const held: ResortNewsRecord[] = [];
    const history: ResortNewsRecord[] = [];
    for (const item of news) {
      if (item.status === "held") held.push(item);
      else if (
        item.status === "published" &&
        new Date(item.expiresAt).getTime() > nowTime
      )
        published.push(item);
      else history.push(item);
    }
    return { published, held, history: history.slice(0, MAX_HISTORY) };
  }, [news, nowTime]);

  const tabLabels: Record<TabKey, string> = {
    post: "投稿",
    published: `掲載中 ${groups.published.length}`,
    held: `保留 ${groups.held.length}`,
    history: "履歴",
  };

  /** 保存した1件を一覧へ反映する。掲載したら、同じ系列の古い掲載は置き換え済みにする */
  const applySaved = (saved: ResortNewsRecord) =>
    setNews(current => {
      const replaced =
        saved.status === "published" && isResortNewsKind(saved.kind)
          ? resortNewsReplacedKinds(saved.kind)
          : [];
      return [
        saved,
        ...current
          .filter(item => item.id !== saved.id)
          .map(item =>
            item.resortId === saved.resortId &&
            item.status === "published" &&
            replaced.some(other => other === item.kind)
              ? { ...item, status: "replaced" }
              : item,
          ),
      ];
    });

  const changeKind = (next: ResortNewsKind) => {
    setKind(next);
    setTextOverride(null);
    const nextDefinition = resortNewsKindOf(next);
    if (!nextDefinition.dateLabel) setDate("");
    if (!nextDefinition.hasReason) setReason(null);
    if (!nextDefinition.detailLabel) setDetail("");
  };

  const changeSourceUrl = (value: string) => {
    setSourceUrl(value);
    // スキー場をまだ選んでいなければ、アカウントや公式サイトから選ぶ
    if (!resortId) {
      const matched = resortIdOfUrl(value);
      if (matched) setResortId(matched);
    }
  };

  const submit = () => {
    if (missing || !selectedResort || !kind) return;
    setMessage(null);
    startTransition(async () => {
      const result = await postResortNews({
        resortId: selectedResort.id,
        kind,
        date: usesDate ? date : "",
        reason,
        text,
        body,
        sourceUrl,
      });
      if (result.status === "error") {
        setMessage({ tone: "error", text: result.message });
        return;
      }
      applySaved(result.news);
      setMessage({
        tone: "ok",
        text: `${selectedResort.name}に掲載しました。`,
      });
      setResortId(null);
      setQuery("");
      setKind(null);
      setDate("");
      setReason(null);
      setDetail("");
      setTextOverride(null);
      setBody("");
      setSourceUrl("");
    });
  };

  const changeStatus = (id: string, status: "published" | "withdrawn") => {
    setMessage(null);
    startTransition(async () => {
      const result = await changeResortNewsStatus({ id, status });
      if (result.status === "error")
        setMessage({ tone: "error", text: result.message });
      else applySaved(result.news);
    });
  };

  const renderItems = (
    items: ResortNewsRecord[],
    actions: (item: ResortNewsRecord) => ReactNode,
  ) =>
    items.length === 0 ? null : (
      <ul className="space-y-2">
        {items.map(item => (
          <li
            key={item.id}
            className="min-w-0 rounded-lg border border-gray-200 bg-white p-2"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm font-bold text-gray-900">
                {resortById.get(item.resortId)?.name ?? item.resortId}
              </span>
              {actions(item)}
            </div>
            {isResortNewsKind(item.kind) ? (
              <ResortNewsLine
                className="mt-1"
                news={{
                  kind: item.kind,
                  text: item.text,
                  briefTone: isResortNewsBriefTone(item.tone)
                    ? item.tone
                    : null,
                  publishedAt: item.publishedAt ?? item.createdAt,
                }}
              />
            ) : (
              <p className="mt-1 truncate text-xs text-gray-700">
                {item.kind} {item.text}
              </p>
            )}
            {item.body && (
              <p className="mt-1 break-words text-xs text-gray-700">
                {item.body}
              </p>
            )}
            <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-gray-500">
              <span className="tabular-nums">
                {formatResortNewsPublishedDay(
                  new Date(
                    new Date(item.expiresAt).getTime() - 1,
                  ).toISOString(),
                )}
                {" まで"}
              </span>
              <span>{item.origin === "auto" ? "自動" : "手入力"}</span>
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
          </li>
        ))}
      </ul>
    );

  return (
    <main className="mx-auto w-full max-w-xl px-3 pb-10">
      <div className="flex items-center gap-2 py-2">
        <h1 className="text-lg font-bold text-gray-900 font-heading">
          ニュース
        </h1>
        {message && (
          <p
            role="status"
            className={cn(
              "min-w-0 flex-1 text-xs font-semibold",
              message.tone === "ok" ? "text-emerald-700" : "text-red-700",
            )}
          >
            {message.text}
          </p>
        )}
      </div>
      <UnderlineTabs
        compact
        tabs={TAB_KEYS.map(key => tabLabels[key])}
        activeTab={tabLabels[tab]}
        onTabChange={label => {
          const next = TAB_KEYS.find(key => tabLabels[key] === label);
          if (next) {
            setTab(next);
            setMessage(null);
          }
        }}
      />

      {tab === "post" && (
        <form
          className="space-y-3 pt-3"
          onSubmit={event => {
            event.preventDefault();
            submit();
          }}
        >
          {selectedResort ? (
            <div className="flex min-w-0 items-center gap-2 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5">
              <span className="min-w-0 flex-1 truncate text-sm font-bold text-gray-900">
                {selectedResort.name}
                <span className="ml-1 text-xs font-normal text-gray-500">
                  {selectedResort.prefecture}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setResortId(null);
                  setQuery("");
                }}
              >
                変更
              </Button>
            </div>
          ) : (
            <div className="space-y-1">
              <Input
                id="resort-news-resort-search"
                type="search"
                aria-label="スキー場を探す"
                placeholder="スキー場を探す"
                autoComplete="off"
                value={query}
                onChange={event => setQuery(event.target.value)}
              />
              {searchResults.length > 0 && (
                <ul className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                  {searchResults.map(resort => (
                    <li
                      key={resort.id}
                      className="border-b border-gray-100 last:border-b-0"
                    >
                      <button
                        type="button"
                        className="flex w-full min-w-0 cursor-pointer items-baseline gap-1 px-2.5 py-2 text-left hover:bg-gray-100"
                        onClick={() => setResortId(resort.id)}
                      >
                        <span className="min-w-0 truncate text-sm font-semibold text-gray-900">
                          {resort.name}
                        </span>
                        <span className="shrink-0 text-xs text-gray-500">
                          {resort.prefecture}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <fieldset className="space-y-1">
            <legend className={FIELD_LABEL}>種類</legend>
            <div className="flex flex-wrap gap-1.5">
              {RESORT_NEWS_KIND_INPUT_ORDER.map(option => (
                <ChoiceChip
                  key={option}
                  selected={kind === option}
                  onClick={() => changeKind(option)}
                >
                  {resortNewsKindOf(option).label}
                </ChoiceChip>
              ))}
            </div>
          </fieldset>

          {definition?.dateLabel && (
            <div className="space-y-1">
              <label htmlFor="resort-news-date" className={FIELD_LABEL}>
                {definition.dateLabel}
              </label>
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <Input
                  id="resort-news-date"
                  type="date"
                  className="w-40"
                  value={date}
                  onChange={event => {
                    setDate(event.target.value);
                    setTextOverride(null);
                  }}
                />
                {(
                  [
                    ["今日", today],
                    ["明日", addDays(today, 1)],
                    ...(definition.dateRequired ? [] : [["なし", ""]]),
                  ] as const
                ).map(([label, value]) => (
                  <ChoiceChip
                    key={label}
                    selected={date === value}
                    onClick={() => {
                      setDate(value);
                      setTextOverride(null);
                    }}
                  >
                    {label}
                  </ChoiceChip>
                ))}
              </div>
            </div>
          )}

          {definition?.hasReason && (
            <fieldset className="space-y-1">
              <legend className={FIELD_LABEL}>理由</legend>
              <div className="flex flex-wrap gap-1.5">
                {RESORT_NEWS_REASONS.map(option => (
                  <ChoiceChip
                    key={option}
                    selected={reason === option}
                    onClick={() => {
                      setReason(reason === option ? null : option);
                      setTextOverride(null);
                    }}
                  >
                    {RESORT_NEWS_REASON_LABELS[option]}
                  </ChoiceChip>
                ))}
              </div>
            </fieldset>
          )}

          {/* 書かないと一言が成り立たない種類だけ欄を出す。ほかは下の一言を直接書き換える */}
          {definition?.detailLabel && (
            <div className="space-y-1">
              <label htmlFor="resort-news-detail" className={FIELD_LABEL}>
                {definition.detailLabel}
              </label>
              <Input
                id="resort-news-detail"
                maxLength={RESORT_NEWS_TEXT_MAX}
                value={detail}
                onChange={event => {
                  setDetail(event.target.value);
                  setTextOverride(null);
                }}
              />
            </div>
          )}

          {kind && (
            <div className="space-y-1">
              <label htmlFor="resort-news-text" className={FIELD_LABEL}>
                一言
              </label>
              <ResortNewsLine news={{ kind, text: text || "…" }} />
              <Input
                id="resort-news-text"
                maxLength={RESORT_NEWS_TEXT_MAX}
                value={text}
                onChange={event => setTextOverride(event.target.value)}
              />
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="resort-news-body" className={FIELD_LABEL}>
              補足
            </label>
            <Textarea
              id="resort-news-body"
              className="min-h-14"
              maxLength={RESORT_NEWS_BODY_MAX}
              placeholder="任意"
              value={body}
              onChange={event => setBody(event.target.value)}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="resort-news-source" className={FIELD_LABEL}>
              出典の URL
            </label>
            <Input
              id="resort-news-source"
              type="url"
              inputMode="url"
              autoComplete="off"
              placeholder="任意"
              value={sourceUrl}
              onChange={event => changeSourceUrl(event.target.value)}
            />
          </div>

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={isPending || missing !== null}
          >
            {isPending ? "投稿中…" : (missing ?? "投稿")}
          </Button>
        </form>
      )}

      {tab === "published" && (
        <div className="pt-3">
          {renderItems(groups.published, item => (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={() => changeStatus(item.id, "withdrawn")}
            >
              取り下げ
            </Button>
          ))}
        </div>
      )}

      {tab === "held" && (
        <div className="pt-3">
          {renderItems(groups.held, item => (
            <span className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                disabled={isPending}
                onClick={() => changeStatus(item.id, "published")}
              >
                掲載
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending}
                onClick={() => changeStatus(item.id, "withdrawn")}
              >
                破棄
              </Button>
            </span>
          ))}
        </div>
      )}

      {tab === "history" && (
        <div className="pt-3">
          {renderItems(groups.history, item => (
            <span className="shrink-0 text-xs font-semibold text-gray-500">
              {HISTORY_STATUS_LABELS[item.status] ?? item.status}
            </span>
          ))}
        </div>
      )}
    </main>
  );
}
