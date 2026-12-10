"use client";

import { ChevronLeft, X } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ResortOperatingCounts } from "@/features/home/utils/operatingCounts";
import { cn } from "@/lib/utils";
import type { OperatingPeriodRecord } from "@/server/operating-periods/contract";
import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import { UnderlineTabs } from "@/shared/components/UnderlineTabs";
import { normalizeSearchText } from "@/shared/utils/japaneseSearchText";
import { saveOperatingPeriods } from "./actions";
import {
  formatOperatingDay,
  formatOperatingPeriod,
  isCurrentSeasonPeriod,
  isOperatingByCounts,
  isValidOperatingPeriod,
  type OperatingPeriodRange,
  type OperatingState,
  resolveOperatingState,
} from "./model";
import { OperatingPeriodCalendar } from "./OperatingPeriodCalendar";

export type OperatingStatusAdminResort = {
  id: string;
  name: string;
  prefecture: string;
  searchText: string;
  /** 営業情報クローラーの集計（期間の指定で0にする前の値）。クローラーが無ければ null */
  counts: ResortOperatingCounts | null;
};

type Props = {
  resorts: OperatingStatusAdminResort[];
  initialPeriods: OperatingPeriodRecord[];
  /** 日本時間の今日（YYYY-MM-DD） */
  today: string;
};

const TAB_KEYS = ["specified", "mismatch", "all"] as const;
type TabKey = (typeof TAB_KEYS)[number];

const NO_COUNTS: ResortOperatingCounts = {
  hasMap: false,
  courses: null,
  lifts: null,
};

/** 編集中の1期間。入力欄に合わせて、空は空文字で持つ */
type DraftPeriod = {
  key: string;
  startDate: string;
  endDate: string;
  label: string;
  sourceUrl: string | null;
  evidence: string | null;
  editorKind: string;
};

let draftSequence = 0;
const nextDraftKey = () => `draft-${++draftSequence}`;

const toDraft = (record: OperatingPeriodRecord): DraftPeriod => ({
  key: record.id,
  startDate: record.startDate ?? "",
  endDate: record.endDate ?? "",
  label: record.label ?? "",
  sourceUrl: record.sourceUrl,
  evidence: record.evidence,
  editorKind: record.editorKind,
});

const rangeOf = (draft: DraftPeriod): OperatingPeriodRange => ({
  startDate: draft.startDate || null,
  endDate: draft.endDate || null,
});

/** クローラーが動いている本数を返しているか（本数が1つでも出ている） */
const hasCrawlerStatus = (counts: ResortOperatingCounts | null) =>
  counts !== null &&
  ((counts.courses?.active ?? null) !== null ||
    (counts.lifts?.active ?? null) !== null);

const countText = (counts: ResortOperatingCounts | null) => {
  if (!hasCrawlerStatus(counts)) return "クローラーなし";
  const part = (
    label: string,
    count: ResortOperatingCounts["courses"] | undefined,
  ) => (count ? `${label} ${count.active ?? "不明"}/${count.total}` : null);
  return [part("コース", counts?.courses), part("リフト", counts?.lifts)]
    .filter(Boolean)
    .join("・");
};

const StateBadge = ({ state }: { state: OperatingState }) => (
  <span
    className={cn(
      "shrink-0 rounded px-1.5 py-0.5 text-xs font-bold",
      state.open ? "bg-emerald-600 text-white" : "bg-gray-200 text-gray-700",
    )}
  >
    {state.open ? "営業" : "休業"}
  </span>
);

/**
 * 営業状況の管理。スキー場ごとに「営業する期間」をカレンダーで入れる。
 * 期間を入れたスキー場は、期間の中の日だけ営業・外の日は休業になり、
 * 期間が無いスキー場はクローラーの本数で決まる。
 */
export function OperatingStatusAdminClient({
  resorts,
  initialPeriods,
  today,
}: Props) {
  const [periods, setPeriods] = useState(initialPeriods);
  const [tab, setTab] = useState<TabKey>("specified");
  const [query, setQuery] = useState("");
  const [resortId, setResortId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<DraftPeriod[]>([]);
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  const periodsByResort = useMemo(() => {
    const byResort = new Map<string, OperatingPeriodRecord[]>();
    for (const period of periods) {
      const items = byResort.get(period.resortId) ?? [];
      items.push(period);
      byResort.set(period.resortId, items);
    }
    return byResort;
  }, [periods]);

  const rows = useMemo(
    () =>
      resorts.map(resort => {
        const resortPeriods = (periodsByResort.get(resort.id) ?? []).filter(
          period => isCurrentSeasonPeriod(period, today),
        );
        const state = resolveOperatingState(
          resortPeriods,
          resort.counts ?? NO_COUNTS,
          today,
        );
        return {
          resort,
          periods: resortPeriods,
          state,
          // 期間の指定とクローラーの本数が食い違う（公式の古い表示、早いオープン、指定の入れ忘れ）
          mismatch:
            state.basis === "period" &&
            hasCrawlerStatus(resort.counts) &&
            state.open !== isOperatingByCounts(resort.counts ?? NO_COUNTS),
        };
      }),
    [periodsByResort, resorts, today],
  );

  const specified = rows.filter(row => row.periods.length > 0);
  const mismatched = rows.filter(row => row.mismatch);
  const tabLabels: Record<TabKey, string> = {
    specified: `期間あり ${specified.length}`,
    mismatch: `食い違い ${mismatched.length}`,
    all: "すべて",
  };
  const search = normalizeSearchText(query).trim();
  const visibleRows = (
    search
      ? rows
      : tab === "specified"
        ? specified
        : tab === "mismatch"
          ? mismatched
          : rows
  ).filter(row => !search || row.resort.searchText.includes(search));

  const selected = resortId
    ? (rows.find(row => row.resort.id === resortId) ?? null)
    : null;
  const savedDrafts = useMemo(
    () => (resortId ? (periodsByResort.get(resortId) ?? []).map(toDraft) : []),
    [periodsByResort, resortId],
  );
  const isDirty =
    drafts.length !== savedDrafts.length ||
    drafts.some((draft, index) => {
      const saved = savedDrafts[index];
      return (
        !saved ||
        draft.startDate !== saved.startDate ||
        draft.endDate !== saved.endDate ||
        draft.label !== saved.label
      );
    });
  const invalid = drafts.some(draft => !isValidOperatingPeriod(rangeOf(draft)));
  const draftState = selected
    ? resolveOperatingState(
        drafts.map(rangeOf).filter(isValidOperatingPeriod),
        selected.resort.counts ?? NO_COUNTS,
        today,
      )
    : null;

  const openResort = (id: string) => {
    setResortId(id);
    setDrafts((periodsByResort.get(id) ?? []).map(toDraft));
    setMessage(null);
  };
  const closeResort = () => {
    setResortId(null);
    setDrafts([]);
  };
  const updateDraft = (key: string, patch: Partial<DraftPeriod>) =>
    setDrafts(current =>
      current.map(draft =>
        draft.key === key
          ? // 日付や呼び名を人が直した期間は、人の指定として保存する
            { ...draft, ...patch, editorKind: "admin" }
          : draft,
      ),
    );
  const save = (nextDrafts: DraftPeriod[]) => {
    if (!selected) return;
    const id = selected.resort.id;
    startTransition(async () => {
      const result = await saveOperatingPeriods({
        resortId: id,
        periods: nextDrafts.map(draft => ({
          ...rangeOf(draft),
          label: draft.label,
          sourceUrl: draft.sourceUrl,
          evidence: draft.evidence,
        })),
      });
      if (result.status === "error") {
        setMessage({ tone: "error", text: result.message });
        return;
      }
      setPeriods(current => [
        ...current.filter(period => period.resortId !== id),
        ...result.periods,
      ]);
      setDrafts(result.periods.map(toDraft));
      setMessage({ tone: "ok", text: "保存しました" });
    });
  };

  return (
    <main className="mx-auto w-full max-w-xl px-3 pb-10">
      <div className="flex items-center gap-2 py-2">
        {selected && (
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="一覧へ戻る"
            onClick={closeResort}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
        )}
        <h1 className="min-w-0 truncate text-lg font-bold text-gray-900 font-heading">
          {selected ? selected.resort.name : "営業状況"}
        </h1>
        {selected && draftState && <StateBadge state={draftState} />}
        {message && (
          <p
            role="status"
            className={cn(
              "min-w-0 flex-1 text-right text-xs font-semibold",
              message.tone === "ok" ? "text-emerald-700" : "text-red-700",
            )}
          >
            {message.text}
          </p>
        )}
      </div>

      {selected ? (
        <div className="space-y-3">
          <p className="text-xs font-semibold text-gray-600">
            {countText(selected.resort.counts)}
          </p>
          <OperatingPeriodCalendar
            periods={drafts.map(rangeOf).filter(isValidOperatingPeriod)}
            today={today}
            onAdd={period =>
              setDrafts(current => [
                ...current,
                {
                  key: nextDraftKey(),
                  startDate: period.startDate ?? "",
                  endDate: period.endDate ?? "",
                  label: "",
                  sourceUrl: null,
                  evidence: null,
                  editorKind: "admin",
                },
              ])
            }
          />
          {drafts.length > 0 && (
            <ul className="space-y-1.5">
              {drafts.map(draft => (
                <li key={draft.key} className="space-y-1">
                  <div className="flex min-w-0 items-center gap-1">
                    <Input
                      type="date"
                      aria-label="営業を始める日"
                      value={draft.startDate}
                      max={draft.endDate || undefined}
                      className="h-9 min-w-0 flex-1 bg-white px-1.5 text-sm"
                      onChange={event =>
                        updateDraft(draft.key, {
                          startDate: event.target.value,
                        })
                      }
                    />
                    <span className="shrink-0 text-sm text-gray-600">〜</span>
                    <Input
                      type="date"
                      aria-label="営業する最後の日"
                      value={draft.endDate}
                      min={draft.startDate || undefined}
                      className="h-9 min-w-0 flex-1 bg-white px-1.5 text-sm"
                      onChange={event =>
                        updateDraft(draft.key, { endDate: event.target.value })
                      }
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label="この期間を消す"
                      onClick={() =>
                        setDrafts(current =>
                          current.filter(item => item.key !== draft.key),
                        )
                      }
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Input
                      type="text"
                      aria-label="期間の呼び名（プレ営業など）"
                      placeholder="呼び名 任意"
                      maxLength={40}
                      value={draft.label}
                      className="h-8 min-w-0 flex-1 bg-white text-sm"
                      onChange={event =>
                        updateDraft(draft.key, { label: event.target.value })
                      }
                    />
                    {draft.editorKind === "skill" && (
                      <span className="shrink-0 rounded bg-violet-100 px-1.5 py-0.5 text-xs font-semibold text-violet-800">
                        AI
                      </span>
                    )}
                    {draft.sourceUrl && (
                      <ExternalLinkComponent
                        href={draft.sourceUrl}
                        aria-label="出典を開く"
                        className="flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-gray-100"
                      ></ExternalLinkComponent>
                    )}
                  </div>
                  {draft.evidence && (
                    <p className="text-xs leading-snug text-gray-600">
                      {draft.evidence}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center gap-2">
            <Button
              type="button"
              disabled={isPending || !isDirty || invalid}
              onClick={() => save(drafts)}
            >
              保存
            </Button>
            {savedDrafts.length > 0 && (
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={() => save([])}
              >
                期間を全部外す
              </Button>
            )}
          </div>
        </div>
      ) : (
        <>
          <Input
            type="search"
            aria-label="スキー場を探す"
            placeholder="スキー場を探す"
            autoComplete="off"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
          <UnderlineTabs
            compact
            tabs={TAB_KEYS.map(key => tabLabels[key])}
            activeTab={tabLabels[tab]}
            onTabChange={label => {
              const next = TAB_KEYS.find(key => tabLabels[key] === label);
              if (next) setTab(next);
            }}
          />
          <ul className="divide-y divide-gray-100">
            {visibleRows.map(row => (
              <li key={row.resort.id}>
                <button
                  type="button"
                  className="flex w-full min-w-0 cursor-pointer items-center gap-2 py-2 text-left hover:bg-gray-50"
                  onClick={() => openResort(row.resort.id)}
                >
                  <StateBadge state={row.state} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-gray-900">
                      {row.resort.name}
                      <span className="ml-1 text-xs font-normal text-gray-500">
                        {row.resort.prefecture}
                      </span>
                    </span>
                    <span className="block truncate text-xs text-gray-600">
                      {row.periods.length > 0
                        ? row.periods
                            .map(
                              period =>
                                `${formatOperatingPeriod(period)}${period.label ? ` ${period.label}` : ""}`,
                            )
                            .join("、")
                        : "期間なし"}
                      {" ／ "}
                      {countText(row.resort.counts)}
                    </span>
                  </span>
                  {!row.state.open && row.state.nextStartDate && (
                    <span className="shrink-0 text-xs font-semibold text-gray-700">
                      {formatOperatingDay(row.state.nextStartDate)} から
                    </span>
                  )}
                  {row.mismatch && (
                    <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800">
                      食い違い
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {visibleRows.length === 0 && (
            <p className="py-6 text-center text-sm text-gray-600">
              {search
                ? "見つかりません"
                : tab === "mismatch"
                  ? "食い違いはありません"
                  : "期間を入れたスキー場はまだありません"}
            </p>
          )}
        </>
      )}
    </main>
  );
}
