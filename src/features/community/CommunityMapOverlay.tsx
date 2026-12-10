"use client";

import { RefreshCw } from "lucide-react";
import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import { getImageProps } from "next/image";
import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import type { FinalizedResortMapData } from "@/lib/finalizedResortGeojsonShared";
import { BASE_PATH } from "@/shared/utils/basePath";
import { CommunityKindIcon } from "./CommunityKindIcon";
import { CommunityMapPreview } from "./CommunityMapPreview";
import {
  communityComposerUrl,
  requestCommunityComposer,
} from "./composerEvents";
import { ENTRY_KINDS, type PublicMapEntry } from "./contract";
import {
  hasKindIcon,
  type IconKind,
  KIND_ICON_PATHS,
  KIND_ICON_TRANSFORM,
  KIND_ICON_VIEW_BOX,
} from "./kindIcons";
import { communityMapData } from "./mapData";
import {
  COMMUNITY_CLUSTER_DISTANCE,
  COMMUNITY_SPREAD_MIN_ZOOM,
  type CommunityPeriod,
  describeMarker,
  entryAlert,
  groupMapEntries,
  MARKER_CATEGORIES,
  type MapEntryGroup,
  type MarkerAlert,
  type MarkerCategory,
  type MarkerSpec,
  markerStackOrder,
  resolveMapEntries,
  spreadOffsets,
} from "./mapOverlay";
import {
  ALL_COMMUNITY_KINDS,
  type CommunityMapFocus,
  highlightCommunityMapEntry,
  openCommunityMapPosts,
  useCommunityMapFocus,
  useOpenCommunityMapPosts,
} from "./mapPostStore";

export { rememberCommunityPost } from "./mapPostStore";

const PERIODS = {
  "3d": "過去3日",
  "7d": "過去1週間",
  season: "今シーズン",
  all: "全期間",
};

export function CommunityMapControls({
  resortId,
  target,
  enabled,
  available = false,
  onEnabledChange,
  error,
  onRetry,
}: {
  resortId: string;
  /** コース・リフトを選んでいる間の「＋投稿」の対象。詳細の「＋投稿」と同じ始まり方にする */
  target?: { kind: "COURSE" | "LIFT"; id: string };
  enabled: boolean;
  available?: boolean;
  onEnabledChange: (enabled: boolean) => void;
  error?: string | null;
  onRetry?: () => void;
}) {
  const router = useRouter();
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Label
        className={`h-8 gap-1 rounded-md bg-white px-1 text-sm font-semibold whitespace-nowrap text-slate-700 ring-1 ring-border min-[375px]:px-1.5 md:h-8 md:px-1.5 md:text-xs ${available ? "cursor-pointer" : "cursor-default opacity-50"}`}
      >
        <input
          type="checkbox"
          checked={enabled && available}
          disabled={!available}
          onChange={event => onEnabledChange(event.target.checked)}
          className="size-3.5 accent-blue-500"
        />
        投稿
      </Label>
      {error && onRetry && (
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          className="size-7 shrink-0"
          aria-label="投稿の読み込みを再試行"
          title="投稿を読み込めませんでした。再試行"
          onClick={onRetry}
        >
          <RefreshCw className="size-3.5" />
        </Button>
      )}
      <Button
        type="button"
        variant="outline"
        className="h-8 rounded-md border border-slate-300 bg-white px-1 text-sm font-semibold whitespace-nowrap text-slate-700 shadow-sm hover:bg-slate-50 min-[375px]:px-1.5 md:h-8 md:px-1.5 md:text-xs"
        onClick={() => {
          const request = { resortId, target };
          if (!requestCommunityComposer(request))
            router.push(communityComposerUrl(request));
        }}
      >
        ＋投稿
      </Button>
    </div>
  );
}

export function CommunityMapFilters({
  period,
  onPeriodChange,
  kinds,
  onKindsChange,
  count,
  loading,
  error,
  onRetry,
  latestObservedOn,
  settings,
  periodCount,
}: {
  period: CommunityPeriod;
  onPeriodChange: (period: CommunityPeriod) => void;
  kinds: PublicMapEntry["kind"][];
  onKindsChange: (kinds: PublicMapEntry["kind"][]) => void;
  count: number;
  periodCount: number;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  latestObservedOn: string | null;
  settings: ReactNode;
}) {
  const chipClass =
    "h-8 min-w-0 flex-1 gap-0.5 rounded-md px-1 text-xs font-semibold whitespace-nowrap md:text-sm";
  return (
    <div
      className="flex w-full min-w-0 flex-col gap-1"
      role="group"
      aria-label="地図の投稿フィルター"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 text-xs font-semibold whitespace-nowrap text-slate-600 md:text-sm">
          滑走日
        </span>
        <Select
          value={period}
          items={PERIODS}
          onValueChange={value => {
            if (value) onPeriodChange(value as CommunityPeriod);
          }}
        >
          <SelectTrigger
            size="sm"
            className="min-w-0 flex-1 bg-white px-2 text-xs data-[size=sm]:h-8 md:text-sm"
            aria-label="投稿の期間"
          >
            <SelectValue className="min-w-0 truncate" />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false} side="top" align="start">
            {Object.entries(PERIODS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span
          role="status"
          className="flex shrink-0 items-center gap-1 text-xs whitespace-nowrap text-slate-600 tabular-nums md:text-sm"
        >
          {loading && <Spinner className="size-3" />}
          {count}件{loading ? "…" : ""}
        </span>
        {settings}
      </div>
      <div
        className="flex min-w-0 items-center gap-1"
        role="group"
        aria-label="投稿の種類"
      >
        <span className="mr-1 shrink-0 text-xs font-semibold whitespace-nowrap text-slate-600 md:text-sm">
          表示項目
        </span>
        {ALL_COMMUNITY_KINDS.map(kind => (
          <Button
            key={kind}
            variant={kinds.includes(kind) ? "default" : "outline"}
            className={chipClass}
            aria-pressed={kinds.includes(kind)}
            onClick={() =>
              onKindsChange(
                kinds.includes(kind)
                  ? kinds.filter(value => value !== kind)
                  : [...kinds, kind],
              )
            }
          >
            {hasKindIcon(kind) && (
              <CommunityKindIcon kind={kind} className="size-4" />
            )}
            {ENTRY_KINDS[kind]}
          </Button>
        ))}
      </div>
      {error ? (
        <div
          className="flex items-center justify-between gap-1 text-xs text-slate-600"
          role="alert"
        >
          <span>{error}</span>
          <Button variant="outline" size="xs" onClick={onRetry}>
            再試行
          </Button>
        </div>
      ) : !loading && count === 0 ? (
        <div
          className="flex items-center justify-between gap-1 text-xs text-slate-600"
          role="status"
        >
          <span>
            {kinds.length === 0
              ? "表示する項目を選んでください"
              : periodCount > 0
                ? "選択中の項目は0件です"
                : "この期間の投稿は0件です"}
          </span>
          {periodCount === 0 && kinds.length > 0 && period !== "all" && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => onPeriodChange("all")}
            >
              期間を広げる
            </Button>
          )}
        </div>
      ) : (period === "all" || period === "season") && latestObservedOn ? (
        <p className="text-xs text-slate-500">
          最新の滑走日：{latestObservedOn.replaceAll("-", "/")}
        </p>
      ) : null}
    </div>
  );
}

/**
 * 投稿の印の重なり順。コース名などのラベル (同じ地図のマーカー) より必ず上に出し、
 * 印どうしはパーク > コブ > コース > リフトの順に上へ出す。
 */
const markerZIndex = (category: MarkerCategory) =>
  String(4 + markerStackOrder(category));
/** 開いている投稿の印。どの印よりも上に出す */
const OPEN_MARKER_Z_INDEX = String(5 + MARKER_CATEGORIES.length);

/** 開いている投稿の印を青い枠で囲み、ほかの印より上に出す。 */
function setMarkerHighlight(button: HTMLElement, highlighted: boolean) {
  button.style.boxShadow = highlighted
    ? "0 0 0 2px #f8fafc, 0 0 0 5px #2563eb"
    : "";
  button.style.zIndex = highlighted
    ? OPEN_MARKER_Z_INDEX
    : (button.dataset.zIndex ?? "");
}

const SVG_NS = "http://www.w3.org/2000/svg";

function svgElement(viewBox: string, size: number) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.style.flexShrink = "0";
  return svg;
}

function svgPath(attributes: Record<string, string>) {
  const path = document.createElementNS(SVG_NS, "path");
  for (const [name, value] of Object.entries(attributes))
    path.setAttribute(name, value);
  return path;
}

/** リフト・コブ・パークの絵。色は親の文字色に従う。 */
function kindIconElement(kind: IconKind, size: number) {
  const svg = svgElement(KIND_ICON_VIEW_BOX, size);
  svg.setAttribute("fill", "currentColor");
  svg.append(
    svgPath({ transform: KIND_ICON_TRANSFORM, d: KIND_ICON_PATHS[kind] }),
  );
  return svg;
}

/**
 * 状況の記号。投稿フォームと同じ緑のチェック・黄色の三角・赤の横線で、
 * 色はこの記号にだけ使う (種類は形で示す)。
 */
function statusElement(alert: MarkerAlert | null, size: number) {
  if (alert === "caution") {
    const svg = svgElement("0 0 24 24", size);
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "#111827");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    // 地図のどの色の上でも輪郭が読めるよう、白い縁を付ける
    svg.style.filter =
      "drop-shadow(0 0 1px #fff) drop-shadow(0 0 1px #fff) drop-shadow(0 1px 1.5px rgb(0 0 0 / 0.4))";
    svg.append(
      svgPath({
        d: "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3",
        fill: "#facc15",
      }),
      svgPath({ d: "M12 9v4" }),
      svgPath({ d: "M12 17h.01" }),
    );
    return svg;
  }
  const mark = document.createElement("span");
  mark.className = `flex shrink-0 items-center justify-center rounded-full border-2 border-white shadow-md ${alert === "closed" ? "bg-red-600" : "bg-green-600"}`;
  mark.style.width = `${size}px`;
  mark.style.height = `${size}px`;
  const icon = svgElement("0 0 24 24", Math.round(size * 0.6));
  icon.setAttribute("fill", "none");
  icon.setAttribute("stroke", "#fff");
  icon.setAttribute("stroke-width", alert === "closed" ? "4" : "3.5");
  icon.setAttribute("stroke-linecap", "round");
  icon.setAttribute("stroke-linejoin", "round");
  icon.append(
    svgPath({ d: alert === "closed" ? "M5 12h14" : "M20 6 9 17l-5-5" }),
  );
  mark.append(icon);
  return mark;
}

/** 状況のないコースの投稿を表す点。 */
function neutralDotElement(size: number) {
  const dot = document.createElement("span");
  dot.className =
    "shrink-0 rounded-full border-2 border-white bg-slate-900 shadow-md";
  dot.style.width = `${size}px`;
  dot.style.height = `${size}px`;
  return dot;
}

/** コースの状況の記号。状況のない投稿は点。 */
function courseStatusElement(status: PublicMapEntry["status"]) {
  if (!status) return neutralDotElement(18);
  const alert = entryAlert(status);
  return statusElement(alert, alert === "caution" ? 32 : 28);
}

/** リフト・コブ・パークの印。白い丸にアイコン。 */
function kindMarkElement(kind: IconKind) {
  const mark = document.createElement("span");
  mark.className =
    "flex size-9 items-center justify-center rounded-full bg-white text-slate-900 shadow-md";
  mark.append(kindIconElement(kind, 26));
  return mark;
}

/** 投稿を地図に出していないときに、開いた投稿の場所を示す印。 */
export function communityMarkElement(kind: PublicMapEntry["kind"]) {
  return hasKindIcon(kind) ? kindMarkElement(kind) : neutralDotElement(18);
}

/** 同じ分類の投稿をまとめた数。印の右上に出す。 */
function countBadgeElement(count: number) {
  const badge = document.createElement("span");
  badge.className =
    "pointer-events-none absolute -top-2 -right-2 h-5 min-w-5 rounded-full border-2 border-white bg-slate-900 px-1 text-center text-[11px] leading-4 font-bold text-white tabular-nums shadow";
  badge.textContent = String(count);
  return badge;
}

/** 場所の指定がない投稿 (対象の線の上に置いた印) を、破線の枠で見分ける。 */
function approximateRingElement() {
  const ring = document.createElement("span");
  ring.className =
    "pointer-events-none absolute -inset-1 rounded-full border-2 border-dashed border-white";
  ring.style.filter = "drop-shadow(0 0 1px #0f172a)";
  return ring;
}

function markerPhotoElement(
  photoId: string,
  size: number,
  className: string,
  onError: () => void,
) {
  const {
    props: { style, ...imageProps },
  } = getImageProps({
    src: `${BASE_PATH}/api/community/photos/${encodeURIComponent(photoId)}?size=map`,
    alt: "",
    width: size,
    height: size,
    loading: "eager",
    unoptimized: true,
    className,
  });
  const image = document.createElement("img");
  image.addEventListener("error", onError, { once: true });
  Object.assign(image.style, style);
  Object.assign(image, imageProps);
  return image;
}

// 位置は MapLibre の maplibregl-marker (position:absolute) に任せる。
// relative などの position を足すと、印が地図の正しい位置からずれる。
const MARKER_BASE_CLASS =
  "flex items-center justify-center rounded-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-blue-600";

/**
 * 印の見た目のクラスを差し替える。MapLibre が付けたクラス (maplibregl-marker など) は残す。
 * 丸ごと書き換えると位置指定が外れ、拡大・縮小や開閉のたびに印がずれる。
 */
function setMarkerClass(button: HTMLElement, className: string) {
  const kept = Array.from(button.classList).filter(name =>
    name.startsWith("maplibregl-"),
  );
  button.className = [...kept, className].join(" ");
}

/**
 * 印を描く。種類は形で示し、色は状況の記号だけに使う。
 * - リフト・コブ・パーク: 白い丸にアイコン (写真は出さない)。
 * - コース: 写真を丸く切り抜いて出す。積雪不足・クローズはその記号だけ。
 * - 同じ分類の投稿をまとめた印は、右上に件数を出す。
 */
function applyMarkerSpec(button: HTMLButtonElement, spec: MarkerSpec) {
  const children: Node[] = [];
  if (spec.type === "photo") {
    // 写真は 44px (写真部分 40px) のまま。混み具合では縮めない
    setMarkerClass(button, `${MARKER_BASE_CLASS} size-11 bg-white shadow-md`);
    children.push(
      markerPhotoElement(
        spec.photoId,
        40,
        "size-10 rounded-full object-cover",
        () =>
          applyMarkerSpec(button, {
            type: "status",
            status: null,
            count: spec.count,
            approximate: spec.approximate,
          }),
      ),
    );
  } else {
    setMarkerClass(button, `${MARKER_BASE_CLASS} size-9`);
    children.push(
      spec.type === "icon"
        ? kindMarkElement(spec.kind)
        : courseStatusElement(spec.status),
    );
  }
  if (spec.approximate) children.push(approximateRingElement());
  if (spec.count > 1) children.push(countBadgeElement(spec.count));
  button.replaceChildren(...children);
}

/**
 * 開いている投稿の印か。写真は消さずに青い枠で囲む。
 * 1日分のページ (`highlightOpen`) は、開いた投稿を含む印を地図を動かした後も囲む。
 */
function isOpenGroup(
  group: MapEntryGroup,
  openKey: string | null,
  openEntryIds: Set<string>,
  highlightOpen: boolean,
  focus: CommunityMapFocus | null,
) {
  // 写真の帯で同じまとまりの別の1枚へ移ったら、囲む印もそちらへ移す
  if (focus) return group.posts.some(post => post.entry.id === focus.entryId);
  return (
    group.key === openKey ||
    (highlightOpen && group.posts.some(post => openEntryIds.has(post.entry.id)))
  );
}

/** 開いている投稿のまとまりに入らない印は薄くする */
function setMarkerDimmed(
  button: HTMLElement,
  group: MapEntryGroup,
  focus: CommunityMapFocus | null,
) {
  button.style.opacity =
    focus && !group.posts.some(post => focus.postIds.has(post.entry.postId))
      ? "0.35"
      : "";
}

const CATEGORY_LABELS: Record<MarkerCategory, string> = {
  ITEM: ENTRY_KINDS.ITEM,
  MOGUL: ENTRY_KINDS.MOGUL,
  COURSE_CLOSED: `${ENTRY_KINDS.COURSE}（クローズ）`,
  COURSE_CAUTION: `${ENTRY_KINDS.COURSE}（積雪不足）`,
  COURSE: ENTRY_KINDS.COURSE,
  LIFT: ENTRY_KINDS.LIFT,
};

function markerElement(group: MapEntryGroup, onClick: () => void) {
  const { entry, targetOnly } = group.posts[0];
  const count = group.posts.length;
  const label = CATEGORY_LABELS[group.category];
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.communityMarker = group.category;
  button.dataset.zIndex = markerZIndex(group.category);
  button.setAttribute(
    "aria-label",
    count === 1
      ? `${entry.targetName}・${label}・1件の投稿`
      : `${label}・${count}件の投稿`,
  );
  button.title = `${entry.targetName} · 滑走日 ${entry.observedOn}${targetOnly ? " · 対象全体の投稿" : ""}`;
  button.style.zIndex = button.dataset.zIndex;
  applyMarkerSpec(button, describeMarker(group));
  button.addEventListener("click", event => {
    event.stopPropagation();
    onClick();
  });
  return button;
}

const NO_OFFSET: [number, number] = [0, 0];

export function CommunityMapOverlay({
  map,
  resortId,
  enabled,
  posts,
  mapData,
  filterKey,
  highlightOpen = false,
}: {
  map: MapLibreMap;
  resortId: string;
  enabled: boolean;
  posts: PublicMapEntry[];
  mapData: FinalizedResortMapData | null;
  filterKey: string;
  /** 開いている投稿を含む印を枠で囲む（1日分の現地レポートのページ） */
  highlightOpen?: boolean;
}) {
  const { open, hosted } = useOpenCommunityMapPosts(resortId);
  const focus = useCommunityMapFocus(resortId);
  const focusRef = useRef(focus);
  const markersRef = useRef(
    new Map<string, { marker: Marker; group: MapEntryGroup }>(),
  );
  const openKeyRef = useRef<string | null>(null);
  // 開いている投稿。地図を動かして印を作り直したあとも同じ印を囲む
  const openEntryIds = useRef(new Set<string>());
  const [previewSize, setPreviewSize] = useState({ height: 320, small: false });
  useEffect(() => {
    const updateSize = () => {
      const canvas = map.getCanvas();
      const panel = canvas
        .closest("[data-map-presentation]")
        ?.querySelector("[data-map-bottom-panel]");
      const toolbarHeight = panel?.getBoundingClientRect().height ?? 48;
      const small = canvas.clientHeight < 320;
      setPreviewSize({
        small,
        height: Math.max(
          134,
          Math.min(
            window.innerHeight * 0.5,
            canvas.clientHeight - toolbarHeight - (small ? 24 : 72),
          ),
        ),
      });
    };
    updateSize();
    map.on("resize", updateSize);
    const observer = new ResizeObserver(updateSize);
    observer.observe(map.getContainer());
    return () => {
      map.off("resize", updateSize);
      observer.disconnect();
    };
  }, [map]);
  const resolved = useMemo(
    () => resolveMapEntries(posts, communityMapData("", [0, 0], mapData)),
    [posts, mapData],
  );
  const close = useCallback(
    () => openCommunityMapPosts(resortId, null),
    [resortId],
  );
  // フィルターの変更・レイヤー終了時だけ閉じ、後続ページの到着や
  // 地図の作り直し（スマホで詳細を開くと地図が縮む）では閉じない。
  const previousFilterKey = useRef(filterKey);
  useEffect(() => {
    if (previousFilterKey.current !== filterKey || !enabled) close();
    previousFilterKey.current = filterKey;
  }, [close, enabled, filterKey]);
  useEffect(() => {
    if (!enabled) return;
    const markers = markersRef.current;
    const render = () => {
      const canvas = map.getCanvas();
      const groups = groupMapEntries(
        resolved,
        point => map.project(point),
        { width: canvas.clientWidth, height: canvas.clientHeight },
        COMMUNITY_CLUSTER_DISTANCE,
      );
      const project = (point: [number, number]) => map.project(point);
      // 拡大したときだけ、分類の違う印が重なっていたらずらして、どれも押せるようにする
      const offsets =
        map.getZoom() >= COMMUNITY_SPREAD_MIN_ZOOM
          ? spreadOffsets(groups, project)
          : new Map<string, [number, number]>();
      const keys = new Set(groups.map(group => group.key));
      for (const [key, { marker }] of markers)
        if (!keys.has(key)) {
          marker.remove();
          markers.delete(key);
        }
      for (const group of groups) {
        const offset = offsets.get(group.key) ?? NO_OFFSET;
        const existing = markers.get(group.key);
        if (existing) {
          existing.marker.setOffset(offset);
          continue;
        }
        const element = markerElement(group, () => {
          openCommunityMapPosts(resortId, {
            key: group.key,
            posts: group.posts.map(post => post.entry),
          });
          if (group.posts.length === 1)
            highlightCommunityMapEntry(resortId, group.posts[0].entry);
        });
        setMarkerHighlight(
          element,
          isOpenGroup(
            group,
            openKeyRef.current,
            openEntryIds.current,
            highlightOpen,
            focusRef.current,
          ),
        );
        setMarkerDimmed(element, group, focusRef.current);
        markers.set(group.key, {
          group,
          marker: new Marker({ element, anchor: "center", offset })
            .setLngLat(group.coordinates)
            .addTo(map),
        });
      }
    };
    render();
    map.on("moveend", render);
    map.on("resize", render);
    map.on("click", close);
    return () => {
      map.off("moveend", render);
      map.off("resize", render);
      map.off("click", close);
      for (const { marker } of markers.values()) marker.remove();
      markers.clear();
    };
  }, [enabled, map, resolved, close, resortId, highlightOpen]);
  // 開いた投稿の印を青い枠で囲む。写真は消さない。
  useEffect(() => {
    openKeyRef.current = open?.key ?? null;
    openEntryIds.current = new Set(open?.posts.map(post => post.id));
    focusRef.current = focus;
    for (const { marker, group } of markersRef.current.values()) {
      setMarkerHighlight(
        marker.getElement(),
        isOpenGroup(
          group,
          openKeyRef.current,
          openEntryIds.current,
          highlightOpen,
          focus,
        ),
      );
      setMarkerDimmed(marker.getElement(), group, focus);
    }
  }, [open, highlightOpen, focus]);
  // スキー場詳細が出ていれば、そちらがコース詳細と同じ場所に出す
  if (!enabled || !open || hosted) return null;
  return (
    <div
      className={
        previewSize.small
          ? "absolute top-2 left-12 z-[770] max-w-[calc(100%-3.5rem)]"
          : "absolute top-14 left-2 z-[770] max-w-[calc(100%-1rem)]"
      }
    >
      <CommunityMapPreview
        key={open.key}
        posts={open.posts}
        dayPosts={open.day}
        onSelect={entry => highlightCommunityMapEntry(resortId, entry)}
        onClose={close}
        className="w-[min(320px,calc(100vw-1.5rem))] max-w-full rounded-lg border shadow-xl"
        style={{ maxHeight: previewSize.height }}
      />
    </div>
  );
}
