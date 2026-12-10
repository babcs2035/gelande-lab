import { z } from "zod";
import {
  TICKET_PARTY_CATEGORIES,
  TICKET_RENTAL_ITEMS,
  TICKET_RENTAL_SPORTS,
} from "@/features/lift-ticket/types";
import { isPassProgramId } from "@/shared/passPrograms";
import { normalizeResortFeatureIds } from "@/shared/resortFeatures";
import type { CompareUrlCodec } from "@/shared/utils/comparePath";
import { resortIdFromUrl } from "@/shared/utils/resortPath";

const id = z.string().min(1).max(200);
export const featureSchema = z.object({
  kind: z.enum(["course", "lift"]),
  id,
  routeId: id.optional(),
});
export const viewportSchema = z.object({
  center: z.object({
    lat: z.number().min(-85).max(85),
    lng: z.number().min(-180).max(180),
  }),
  zoom: z.number().min(4).max(17),
  bearing: z.number().min(-180).max(180).default(0),
});
const duration = z.union([
  z.object({ kind: z.literal("day"), withNight: z.boolean() }),
  z.object({ kind: z.literal("night") }),
  // 選択肢は1〜9時間。以前保存した10時間以上は「1日＋ナイター」に読み替える
  z
    .object({ kind: z.literal("hours"), hours: z.number().positive().max(24) })
    .transform(value =>
      value.hours > 9 ? ({ kind: "day", withNight: true } as const) : value,
    ),
]);
const numeric = z.number().nonnegative().nullable();
export const filtersSchema = z.object({
  keyword: z.string().max(500),
  prefectures: z.array(z.string()).max(47),
  // 以前の保存には無いので false にする
  operatingOnly: z.boolean().default(false),
  // 以前の保存には無いので、選んでいない状態にする
  nightSkiing: z.boolean().default(false),
  earlyMorning: z.boolean().default(false),
  sessionDate: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/u)
    .catch("")
    .default(""),
  yukiMagi: z.boolean(),
  // 以前の保存には無いので空にする。知らないサービスは読み捨てる
  passPrograms: z
    .array(z.string())
    .max(20)
    .default([])
    .transform(ids => ids.filter(isPassProgramId)),
  // 以前の「初級者向け」は読み捨て、EV充電は以前の保存に無いので false にする
  evCharger: z.boolean().default(false),
  // 以前の保存には無いので空にする。知らない施設は読み捨てる
  features: z
    .array(z.string())
    .max(20)
    .default([])
    .transform(ids => normalizeResortFeatureIds(ids)),
  minVertical: numeric,
  minBaseElevation: numeric,
  maxBaseElevation: numeric,
  minTopElevation: numeric,
  maxTopElevation: numeric,
  minCourses: numeric,
  minLifts: numeric,
  // 以前の保存には無いので null にする
  minCourseDistance: numeric.default(null),
  scaleBasis: z.enum(["total", "open"]).default("total"),
  liftTicket: z.object({
    visitDate: z.string(),
    usePreference: z.enum(["full_day", "half_day"]),
    days: z
      .array(z.object({ id, date: z.string(), duration }))
      .max(31)
      .optional(),
    party: z
      .array(
        z.object({
          id,
          category: z.enum(TICKET_PARTY_CATEGORIES),
          age: numeric,
          count: z.number().int().nonnegative(),
          rental: z
            .object({
              sport: z.enum(TICKET_RENTAL_SPORTS),
              items: z.array(z.enum(TICKET_RENTAL_ITEMS)).max(20),
            })
            .nullable()
            .optional(),
        }),
      )
      .max(100),
  }),
  // 以前の保存には無いので null にする
  maxPrice: numeric.default(null),
});
export const homeSessionSchema = z.object({
  version: z.literal(1),
  selectedResortId: id.nullable(),
  selectedFeature: featureSchema.nullable(),
  mobileContentTab: z.enum(["info", "map"]),
  filters: filtersSchema,
  mobileDraftFilters: filtersSchema.optional(),
  isMobileFilterOverlayOpen: z.boolean().optional(),
  selectedCompareIds: z.array(id).max(2000).optional(),
  favoriteCompareIds: z.array(id).max(2000).nullable().optional(),
  compareSource: z
    .union([
      z.object({ kind: z.literal("selection") }),
      z.object({ kind: z.literal("favorites") }),
      z.object({
        kind: z.literal("list"),
        id: z.string().min(1).max(64),
        name: z.string().max(80),
      }),
    ])
    .optional(),
  isCompareOpen: z.boolean().optional(),
  selectedElevationProfilePoint: z
    .object({
      courseName: z.string(),
      coordinate: z.union([
        z.tuple([z.number(), z.number()]),
        z.tuple([z.number(), z.number(), z.number()]),
      ]),
      distance: z.number(),
      elevation: z.number(),
      slope: z.number().nullable(),
    })
    .and(
      z.union([
        z.object({ courseGroupId: id, liftId: z.never().optional() }),
        z.object({ liftId: id, courseGroupId: z.never().optional() }),
      ]),
    )
    .nullable()
    .optional(),
  mobileSearchReturn: z
    .object({
      mobileContentTab: z.enum(["info", "map"]),
      isListSheetOpen: z.boolean(),
      listSheetSnapPoint: z.union([z.number(), z.string(), z.null()]),
      selectedResortId: id.nullable(),
      isCompareOpen: z.boolean(),
    })
    .nullable()
    .optional(),
  hasSearched: z.boolean(),
  isFilterEditorOpen: z.boolean(),
  isListSheetOpen: z.boolean(),
  listSheetSnapPoint: z.union([
    z.number().min(0).max(1),
    z.string().max(30),
    z.null(),
  ]),
});
export type HomeSession = z.infer<typeof homeSessionSchema>;
// 表示設定（tileVariant 等）はグローバルな localStorage（usePersistentMapSettings）
// に一元管理するため、セッションには viewport しか保存しない。以前の保存に
// 設定が残っていても読み捨て、グローバル値を優先する。
export const mapSessionSchema = z.object({
  version: z.literal(1),
  viewport: viewportSchema.nullable(),
  // 以下は非推奨。以前の保存互換のため残すが、読み捨てする
  tileVariant: z.enum(["pale", "photo"]).optional(),
  courseColorMode: z.enum(["difficulty", "slope"]).optional(),
  showOpenOnly: z.boolean().optional(),
  displaySettings: z
    .object({
      showCourses: z.boolean().default(true),
      showLifts: z.boolean().default(true),
      showCourseNames: z.boolean(),
      showLiftNames: z.boolean(),
      showUngroomed: z.boolean(),
      monochrome: z.boolean(),
      courseStatuses: z.object({
        open: z.boolean(),
        limited: z.boolean(),
        closed: z.boolean(),
        unknown: z.boolean(),
      }),
    })
    .optional(),
});
export const HOME_SESSION_KEY = "rusutsu:home:v1";
export const mapSessionKey = (resortId: string | null) =>
  `rusutsu:map:v1:${resortId ?? "overview"}`;

export function readStorage<T>(key: string, schema: z.ZodType<T>): T | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
export function writeStorage(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 保存が禁止・容量超過でも地図の操作は続けられる。
  }
}

export function resolveHomeSession(
  saved: HomeSession | null,
  url: URL,
  resortIds: Set<string>,
  compareUrl: CompareUrlCodec,
): HomeSession | null {
  if (!saved) return null;
  // URL が履歴の各エントリの正なので、ホームの URL ならスキー場を選ばない。
  const explicit = resortIdFromUrl(url);
  const validId = explicit && resortIds.has(explicit) ? explicit : null;
  const hasDetailUrl = explicit !== null;
  const urlCompareIds = hasDetailUrl ? null : compareUrl.read(url);
  const isUrlCompareOpen = (urlCompareIds?.length ?? 0) > 0;
  return {
    ...saved,
    selectedResortId: validId,
    selectedCompareIds: saved.selectedCompareIds ?? [],
    favoriteCompareIds: isUrlCompareOpen ? urlCompareIds : null,
    // URL の比較を開き直すときだけ、お気に入り・リストの表示を引き継ぐ
    compareSource:
      isUrlCompareOpen && saved.isCompareOpen
        ? saved.compareSource
        : { kind: "selection" },
    isCompareOpen: isUrlCompareOpen,
    isMobileFilterOverlayOpen:
      isUrlCompareOpen || (explicit && explicit !== saved.selectedResortId)
        ? false
        : saved.isMobileFilterOverlayOpen,
    selectedFeature:
      validId && validId === saved.selectedResortId
        ? saved.selectedFeature
        : null,
    mobileContentTab: isUrlCompareOpen
      ? "info"
      : explicit && explicit !== saved.selectedResortId
        ? "info"
        : saved.mobileContentTab,
  };
}

// opener から複製される sessionStorage も、新規ナビゲーションでは採用しない。
// reload / 履歴復帰は同じタブのセッションとして扱う。時間制限は設けない。
let initialized = false;
const isScreenKey = (key: string) =>
  /^rusutsu:(home|map|expanded|detail|scroll|panel):v1(?::|$)/.test(key);
export function initializeTabSession() {
  if (initialized) return;
  initialized = true;
  try {
    for (const key of Object.keys(localStorage)) {
      if (isScreenKey(key)) localStorage.removeItem(key);
    }
  } catch {
    /* 他用途の下書きは触らない。 */
  }
  try {
    const navigation = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (
      navigation?.type === "navigate" &&
      !new URL(window.location.href).searchParams.has("favoriteLogin")
    ) {
      for (const key of Object.keys(sessionStorage)) {
        if (isScreenKey(key)) sessionStorage.removeItem(key);
      }
    }
  } catch {
    /* 保存禁止でも通常表示する。 */
  }
}

export const RESORT_HISTORY_KEY = `${HOME_SESSION_KEY}:resorts`;
const historySchema = z.array(id).max(2);

/** ホームは履歴に数えない。同じスキー場を再訪したら最新へ移す。 */
export function retainResortSession(resortId: string | null) {
  const previous = readStorage(RESORT_HISTORY_KEY, historySchema) ?? [];
  const retained = resortId
    ? [resortId, ...previous.filter(value => value !== resortId)].slice(0, 2)
    : previous;
  writeStorage(RESORT_HISTORY_KEY, retained);
  try {
    for (const key of Object.keys(sessionStorage)) {
      const owner = screenResortId(key);
      if (owner && !retained.includes(owner)) sessionStorage.removeItem(key);
    }
  } catch {
    /* 保存禁止でも操作は続ける。 */
  }
  return retained;
}

function screenResortId(key: string) {
  const normalized = key.replace(/^rusutsu:scroll:v1:/, "");
  const match = /^rusutsu:(?:map|expanded|detail|panel):v1:([^:]+)/.exec(
    normalized,
  );
  return match && !["overview", "null", "loading"].includes(match[1])
    ? match[1]
    : null;
}
