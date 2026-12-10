"use client";

import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  MapPin,
  MapPinOff,
  Plus,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { GOOGLE_TILE_LAYERS } from "@/features/slope/constants";
import { cn } from "@/lib/utils";
import {
  isYoutubeUrl,
  LIVE_CAMERA_EMBED_POLICIES,
  LIVE_CAMERA_EMBEDDABLE_KINDS,
  LIVE_CAMERA_KINDS,
  type LiveCameraEmbedPolicy,
  type LiveCameraKind,
  type LiveCameraRecord,
} from "@/server/live-cameras/contract";
import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import { SegmentedControl } from "@/shared/components/SegmentedControl";
import type { MapSkiResort } from "@/types/skiResorts";
import { saveResortLiveCameras } from "./actions";
import {
  type AdminMapTile,
  isGoogleTile,
  LiveCameraAdminMap,
  useAdminGoogleTileUrl,
} from "./LiveCameraAdminMap";
import { LiveCameraImage } from "./LiveCameraPlayer";
import { toLiveCameraView } from "./model";

type AdminResort = {
  id: string;
  name: string;
  prefecture: string;
  isActive: boolean;
  searchName: string;
  latitude: number;
  longitude: number;
  mapResort: MapSkiResort | null;
};

/** 入力中の1カメラ。空の欄は空文字で持ち、保存するときに null に直す */
type DraftCamera = {
  key: string;
  id: string | null;
  expectedUpdatedAt: string | null;
  name: string;
  kind: LiveCameraKind;
  url: string;
  pageUrl: string;
  embedPolicy: LiveCameraEmbedPolicy;
  policyUrl: string;
  policyQuote: string;
  note: string;
  lat: number | null;
  lng: number | null;
  /** 向き（度）。北が0で時計回り。位置を置いたカメラだけ */
  heading: number | null;
  isPublished: boolean;
  /** 点検スキルの結果（読むだけ。保存には送らない） */
  health: CameraHealth;
};

type CameraHealth = Pick<
  LiveCameraRecord,
  "healthStatus" | "healthReason" | "healthCheckedAt" | "hiddenAt"
>;

const NO_HEALTH: CameraHealth = {
  healthStatus: null,
  healthReason: null,
  healthCheckedAt: null,
  hiddenAt: null,
};

const HEALTH_LABEL: Record<string, string> = {
  ok: "映る",
  gone: "映らない",
  idle: "配信していない",
  unverified: "確かめられない",
};

/** 日本時間の M/D */
const monthDay = (iso: string) => {
  const date = new Date(new Date(iso).getTime() + 9 * 3_600_000);
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
};

type Draft = {
  cameras: DraftCamera[];
  deleted: { id: string; expectedUpdatedAt: string }[];
};

type StatusFilter = "unplaced" | "hidden" | "cameras" | "none" | "all";

const KIND_LABEL: Record<LiveCameraKind, string> = {
  youtube: "YouTube",
  image: "静止画",
  iframe: "配信プレーヤー",
  video: "映像ファイル",
  page: "ページのみ",
};
const POLICY_LABEL: Record<LiveCameraEmbedPolicy, string> = {
  allowed: "埋め込む",
  prohibited: "リンクのみ（規約で禁止）",
  unavailable: "リンクのみ（埋め込めない）",
};

let draftSequence = 0;
const newKey = () => `camera-${++draftSequence}`;

const toDraftCamera = (camera: LiveCameraRecord): DraftCamera => ({
  key: camera.id,
  id: camera.id,
  expectedUpdatedAt: camera.updatedAt,
  name: camera.name,
  kind: camera.kind,
  url: camera.url,
  pageUrl: camera.pageUrl ?? "",
  embedPolicy: camera.embedPolicy,
  policyUrl: camera.policyUrl ?? "",
  policyQuote: camera.policyQuote ?? "",
  note: camera.note ?? "",
  lat: camera.lat,
  lng: camera.lng,
  heading: camera.heading,
  isPublished: camera.isPublished,
  health: {
    healthStatus: camera.healthStatus,
    healthReason: camera.healthReason,
    healthCheckedAt: camera.healthCheckedAt,
    hiddenAt: camera.hiddenAt,
  },
});

const draftOf = (cameras: LiveCameraRecord[]): Draft => ({
  cameras: cameras.map(toDraftCamera),
  deleted: [],
});

const hasPosition = (camera: { lat: number | null; lng: number | null }) =>
  camera.lat !== null && camera.lng !== null;

/** 点検で映らないと確かめ、公開の画面から外しているカメラ */
const isHidden = (camera: LiveCameraRecord) =>
  camera.isPublished && camera.hiddenAt !== null;

/** 保存に送る形。比較にも使う（順番＝並び順） */
const payloadOf = (resortId: string, draft: Draft) => ({
  resortId,
  cameras: draft.cameras.map(camera => ({
    id: camera.id,
    expectedUpdatedAt: camera.expectedUpdatedAt,
    name: camera.name.trim(),
    kind: camera.kind,
    url: camera.url.trim(),
    pageUrl: camera.pageUrl.trim() || null,
    embedPolicy: camera.embedPolicy,
    policyUrl: camera.policyUrl.trim() || null,
    policyQuote: camera.policyQuote.trim() || null,
    note: camera.note.trim() || null,
    lat: camera.lat,
    lng: camera.lng,
    // 位置を消したカメラは向きも消す
    heading: hasPosition(camera) ? camera.heading : null,
    isPublished: camera.isPublished,
  })),
  deleted: draft.deleted,
});

const sameDraft = (resortId: string, a: Draft, b: Draft) =>
  JSON.stringify(payloadOf(resortId, a)) ===
  JSON.stringify(payloadOf(resortId, b));

const willEmbed = (camera: DraftCamera) =>
  camera.embedPolicy === "allowed" &&
  LIVE_CAMERA_EMBEDDABLE_KINDS.includes(camera.kind);

export function LiveCamerasAdminClient({
  resorts,
  initialCameras,
  googleMapsApiKey,
}: {
  resorts: AdminResort[];
  initialCameras: LiveCameraRecord[];
  googleMapsApiKey: string | null;
}) {
  const [saved, setSaved] = useState<Record<string, LiveCameraRecord[]>>(() => {
    const byResort: Record<string, LiveCameraRecord[]> = {};
    for (const camera of initialCameras) {
      const cameras = byResort[camera.resortId] ?? [];
      cameras.push(camera);
      byResort[camera.resortId] = cameras;
    }
    return byResort;
  });
  const [query, setQuery] = useState("");
  const [prefecture, setPrefecture] = useState("");
  const [filter, setFilter] = useState<StatusFilter>(() =>
    initialCameras.some(camera => !hasPosition(camera)) ? "unplaced" : "all",
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  // 背景はスキー場を移っても保つ（Google のセッションも使い回す）
  const [mapTile, setMapTile] = useState<AdminMapTile>("photo");
  const googleTileUrl = useAdminGoogleTileUrl(googleMapsApiKey, mapTile);

  const search = query.normalize("NFKC").toLowerCase().trim();
  const filtered = useMemo(
    () =>
      resorts.filter(resort => {
        const cameras = saved[resort.id] ?? [];
        if (prefecture && resort.prefecture !== prefecture) return false;
        if (filter === "unplaced" && cameras.every(hasPosition)) return false;
        if (filter === "hidden" && !cameras.some(isHidden)) return false;
        if (filter === "cameras" && cameras.length === 0) return false;
        if (filter === "none" && cameras.length > 0) return false;
        return `${resort.name} ${resort.searchName} ${resort.id}`
          .normalize("NFKC")
          .toLowerCase()
          .includes(search);
      }),
    [resorts, saved, prefecture, filter, search],
  );
  const counts = useMemo(() => {
    const all = Object.values(saved).flat();
    return {
      cameras: all.length,
      unplaced: all.filter(camera => !hasPosition(camera)).length,
      linkOnly: all.filter(camera => camera.embedPolicy !== "allowed").length,
      hidden: all.filter(isHidden).length,
      unpublished: all.filter(camera => !camera.isPublished).length,
    };
  }, [saved]);
  const dirtyCount = Object.keys(drafts).length;
  useEffect(() => {
    if (!dirtyCount) return;
    const listener = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", listener);
    return () => window.removeEventListener("beforeunload", listener);
  }, [dirtyCount]);

  const selected = resorts.find(resort => resort.id === selectedId) ?? null;
  const selectedIndex = filtered.findIndex(resort => resort.id === selectedId);
  const next = filtered[selectedIndex + 1] ?? null;

  return (
    <main className="flex h-dvh min-h-0 flex-col bg-gray-50">
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b bg-white px-4 py-2">
        <h1 className="text-lg font-bold">ライブカメラ</h1>
        <p className="flex flex-wrap text-xs text-gray-600">
          {[
            `${counts.cameras}台`,
            `位置なし ${counts.unplaced}台`,
            `リンクのみ ${counts.linkOnly}台`,
            `映らない ${counts.hidden}台`,
            `非公開 ${counts.unpublished}台`,
          ].map((text, index) => (
            <span key={text} className="whitespace-nowrap">
              {index > 0 && "・"}
              {text}
            </span>
          ))}
        </p>
        {dirtyCount > 0 && (
          <p role="status" className="text-xs font-semibold text-amber-700">
            未保存 {dirtyCount}件
          </p>
        )}
        <Link
          href="/admin"
          className="ml-auto text-sm underline"
          onNavigate={event => {
            if (
              dirtyCount &&
              !window.confirm("未保存の入力があります。破棄して戻りますか？")
            )
              event.preventDefault();
          }}
        >
          管理画面へ
        </Link>
      </header>
      <div className="grid min-h-0 flex-1 md:grid-cols-[280px_minmax(0,1fr)]">
        <aside
          className={cn(
            "flex min-h-0 min-w-0 flex-col border-r bg-white",
            selected && "hidden md:flex",
          )}
        >
          <div className="space-y-2 border-b p-3">
            <Input
              type="search"
              placeholder="スキー場名・別名・ID"
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
            <div className="grid grid-cols-2 gap-2">
              <NativeSelect
                className="w-full"
                aria-label="状態"
                value={filter}
                onChange={event =>
                  setFilter(event.target.value as StatusFilter)
                }
              >
                <NativeSelectOption value="unplaced">
                  位置なし
                </NativeSelectOption>
                <NativeSelectOption value="hidden">映らない</NativeSelectOption>
                <NativeSelectOption value="cameras">
                  カメラあり
                </NativeSelectOption>
                <NativeSelectOption value="none">カメラなし</NativeSelectOption>
                <NativeSelectOption value="all">すべて</NativeSelectOption>
              </NativeSelect>
              <NativeSelect
                className="w-full"
                aria-label="都道府県"
                value={prefecture}
                onChange={event => setPrefecture(event.target.value)}
              >
                <NativeSelectOption value="">全都道府県</NativeSelectOption>
                {[...new Set(resorts.map(resort => resort.prefecture))]
                  .filter(Boolean)
                  .map(value => (
                    <NativeSelectOption key={value} value={value}>
                      {value}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
            </div>
            <p className="text-xs text-gray-500">{filtered.length}件</p>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {filtered.map(resort => {
              const cameras = saved[resort.id] ?? [];
              const unplaced = cameras.filter(
                camera => !hasPosition(camera),
              ).length;
              const hidden = cameras.filter(isHidden).length;
              return (
                <li key={resort.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(resort.id)}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-2 border-b px-3 py-2 text-left hover:bg-blue-50",
                      resort.id === selectedId && "bg-blue-50",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {resort.name}
                        {!resort.isActive && (
                          <span className="ml-1 text-xs text-gray-400">
                            非公開
                          </span>
                        )}
                      </span>
                      <span className="flex items-center gap-1.5 text-xs whitespace-nowrap text-gray-500">
                        {resort.prefecture}
                        {hidden > 0 && (
                          <span className="font-semibold text-rose-700">
                            映らない {hidden}
                          </span>
                        )}
                        {unplaced > 0 && (
                          <span className="font-semibold text-amber-700">
                            位置なし {unplaced}
                          </span>
                        )}
                      </span>
                    </span>
                    {drafts[resort.id] && (
                      <span className="shrink-0 text-xs font-semibold text-amber-700">
                        未保存
                      </span>
                    )}
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
                        cameras.length
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-gray-100 text-gray-500",
                      )}
                    >
                      {cameras.length}台
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>
        <section
          className={cn("min-h-0 min-w-0", !selected && "hidden md:block")}
        >
          {selected ? (
            <ResortEditor
              key={selected.id}
              resort={selected}
              saved={saved[selected.id] ?? []}
              draft={drafts[selected.id]}
              next={next}
              mapTile={mapTile}
              googleTileUrl={googleTileUrl}
              canUseGoogle={googleMapsApiKey !== null}
              onMapTileChange={setMapTile}
              onBack={() => setSelectedId(null)}
              onNext={() => next && setSelectedId(next.id)}
              onDraftChange={draft =>
                setDrafts(current => {
                  const copy = { ...current };
                  if (draft) copy[selected.id] = draft;
                  else delete copy[selected.id];
                  return copy;
                })
              }
              onSaved={cameras =>
                setSaved(current => ({ ...current, [selected.id]: cameras }))
              }
            />
          ) : (
            <p className="p-8 text-sm text-gray-500">
              左の一覧からスキー場を選んでください。
            </p>
          )}
        </section>
      </div>
    </main>
  );
}

function ResortEditor({
  resort,
  saved,
  draft: storedDraft,
  next,
  mapTile,
  googleTileUrl,
  canUseGoogle,
  onMapTileChange,
  onBack,
  onNext,
  onDraftChange,
  onSaved,
}: {
  resort: AdminResort;
  saved: LiveCameraRecord[];
  draft: Draft | undefined;
  next: AdminResort | null;
  mapTile: AdminMapTile;
  /** undefined = Google 以外 / 取得中、null = 取得に失敗した */
  googleTileUrl: string | null | undefined;
  canUseGoogle: boolean;
  onMapTileChange: (tile: AdminMapTile) => void;
  onBack: () => void;
  onNext: () => void;
  onDraftChange: (draft: Draft | null) => void;
  onSaved: (cameras: LiveCameraRecord[]) => void;
}) {
  const savedDraft = useMemo(() => draftOf(saved), [saved]);
  const draft = storedDraft ?? savedDraft;
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();
  const [placingKey, setPlacingKey] = useState<string | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const isDirty = storedDraft !== undefined;

  const update = (nextDraft: Draft) => {
    setMessage(null);
    onDraftChange(
      sameDraft(resort.id, nextDraft, savedDraft) ? null : nextDraft,
    );
  };
  const changeCamera = (key: string, patch: Partial<DraftCamera>) =>
    update({
      ...draft,
      cameras: draft.cameras.map(camera =>
        camera.key === key ? { ...camera, ...patch } : camera,
      ),
    });
  const turn = (key: string, heading: number) => changeCamera(key, { heading });
  const place = (key: string, lat: number, lng: number) => {
    changeCamera(key, { lat, lng });
    if (placingKey !== key) return;
    // 続けて置けるよう、次の位置なしのカメラへ進む
    const rest = draft.cameras.filter(
      camera => camera.key !== key && !hasPosition(camera),
    );
    setPlacingKey(rest[0]?.key ?? null);
  };
  const addCamera = () => {
    const key = newKey();
    update({
      ...draft,
      cameras: [
        ...draft.cameras,
        {
          key,
          id: null,
          expectedUpdatedAt: null,
          name: "",
          kind: "youtube",
          url: "",
          pageUrl: "",
          embedPolicy: "allowed",
          policyUrl: "",
          policyQuote: "",
          note: "",
          lat: null,
          lng: null,
          heading: null,
          isPublished: true,
          health: NO_HEALTH,
        },
      ],
    });
    setOpenKey(key);
  };
  const removeCamera = (camera: DraftCamera) => {
    if (placingKey === camera.key) setPlacingKey(null);
    update({
      cameras: draft.cameras.filter(item => item.key !== camera.key),
      deleted:
        camera.id && camera.expectedUpdatedAt
          ? [
              ...draft.deleted,
              { id: camera.id, expectedUpdatedAt: camera.expectedUpdatedAt },
            ]
          : draft.deleted,
    });
  };
  const moveCamera = (index: number, offset: -1 | 1) => {
    const cameras = [...draft.cameras];
    const target = index + offset;
    if (target < 0 || target >= cameras.length) return;
    [cameras[index], cameras[target]] = [cameras[target], cameras[index]];
    update({ ...draft, cameras });
  };

  const save = () =>
    startTransition(async () => {
      const result = await saveResortLiveCameras(payloadOf(resort.id, draft));
      if (result.status === "error") {
        setMessage({ tone: "error", text: result.message });
        return;
      }
      onSaved(result.cameras);
      onDraftChange(null);
      setPlacingKey(null);
      setMessage({ tone: "ok", text: "保存しました。" });
    });

  const placing = draft.cameras.find(camera => camera.key === placingKey);
  const savedById = new Map(saved.map(camera => [camera.id, camera]));

  return (
    <div className="grid h-full min-h-0 grid-cols-1 grid-rows-[minmax(0,45dvh)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-1">
      <div className="relative min-h-0 border-b lg:border-r lg:border-b-0">
        {resort.mapResort ? (
          <LiveCameraAdminMap
            key={resort.id}
            resort={resort.mapResort}
            cameras={draft.cameras.map((camera, index) => ({
              key: camera.key,
              number: index + 1,
              name: camera.name,
              lat: camera.lat,
              lng: camera.lng,
              heading: camera.heading,
            }))}
            placingKey={placingKey}
            activeKey={openKey}
            tile={mapTile}
            googleTileUrl={googleTileUrl}
            onPlace={place}
            onTurn={turn}
            onActivate={setOpenKey}
          />
        ) : (
          <p className="p-8 text-sm text-gray-500">
            非公開のスキー場は地図を出せません。緯度・経度を数値で入れてください。
          </p>
        )}
        {resort.mapResort && (
          <div className="absolute top-2 left-2 z-[780] flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-2">
            <SegmentedControl
              ariaLabel={option => `地図の背景を${option.label}にする`}
              value={mapTile}
              onChange={onMapTileChange}
              options={[
                { value: "photo", label: "航空写真" },
                { value: "pale", label: "標準" },
                ...(canUseGoogle
                  ? [
                      {
                        value: "googleSatellite" as const,
                        label: GOOGLE_TILE_LAYERS.googleSatellite.label,
                      },
                      {
                        value: "googleHybrid" as const,
                        label: GOOGLE_TILE_LAYERS.googleHybrid.label,
                      },
                    ]
                  : []),
              ]}
            />
            {isGoogleTile(mapTile) && googleTileUrl === null && (
              <p
                role="alert"
                className="rounded-md bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow"
              >
                Google の地図を読み込めませんでした
              </p>
            )}
            {placing && (
              <p
                role="status"
                className="rounded-md bg-amber-500 px-2.5 py-1.5 text-xs font-semibold text-white shadow"
              >
                地図を押して「{placing.name || "名前なし"}」を置く
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex min-h-0 flex-col bg-white">
        <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-2">
          <Button
            type="button"
            variant="link"
            size="sm"
            className="px-0 md:hidden"
            onClick={onBack}
          >
            一覧へ
          </Button>
          <h2 className="min-w-0 truncate text-base font-bold">
            {resort.name}
          </h2>
          <span className="text-xs text-gray-500">{resort.id}</span>
          <ExternalLinkComponent
            href={`https://www.google.com/search?q=${encodeURIComponent(`${resort.name} ライブカメラ`)}`}
            className="ml-auto text-xs underline"
          >
            検索
          </ExternalLinkComponent>
        </div>

        <ol className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
          {draft.cameras.map((camera, index) => (
            <CameraRow
              key={camera.key}
              camera={camera}
              number={index + 1}
              count={draft.cameras.length}
              savedCamera={camera.id ? savedById.get(camera.id) : undefined}
              isOpen={openKey === camera.key}
              isPlacing={placingKey === camera.key}
              canUseMap={resort.mapResort !== null}
              onToggleOpen={() =>
                setOpenKey(openKey === camera.key ? null : camera.key)
              }
              onTogglePlacing={() =>
                setPlacingKey(placingKey === camera.key ? null : camera.key)
              }
              onChange={patch => changeCamera(camera.key, patch)}
              onMove={offset => moveCamera(index, offset)}
              onRemove={() => removeCamera(camera)}
            />
          ))}
          {draft.cameras.length === 0 && (
            <li className="text-sm text-gray-500">
              このスキー場のカメラはまだありません。
            </li>
          )}
        </ol>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-3 py-2">
          <Button type="button" variant="outline" size="sm" onClick={addCamera}>
            <Plus aria-hidden="true" />
            カメラを追加
          </Button>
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
          <div className="ml-auto flex items-center gap-2">
            {next && !isDirty && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onNext}
              >
                次へ
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={!isDirty || isPending}
              onClick={save}
            >
              {isPending ? "保存中" : "保存"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CameraRow({
  camera,
  number,
  count,
  savedCamera,
  isOpen,
  isPlacing,
  canUseMap,
  onToggleOpen,
  onTogglePlacing,
  onChange,
  onMove,
  onRemove,
}: {
  camera: DraftCamera;
  number: number;
  count: number;
  /** 保存済みの同じカメラ（静止画の確認に使う） */
  savedCamera: LiveCameraRecord | undefined;
  isOpen: boolean;
  isPlacing: boolean;
  canUseMap: boolean;
  onToggleOpen: () => void;
  onTogglePlacing: () => void;
  onChange: (patch: Partial<DraftCamera>) => void;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
}) {
  const placed = hasPosition(camera);
  const label = `${number}番`;
  // 映らないと点検で外したカメラも、管理画面では映像を確かめられるよう出す
  const preview = savedCamera
    ? toLiveCameraView({ ...savedCamera, hiddenAt: null })
    : null;
  const { health } = camera;
  const changeUrl = (url: string) =>
    onChange({
      url,
      // YouTube のURLを貼ったら種類を合わせる
      ...(isYoutubeUrl(url.trim())
        ? { kind: "youtube" as const }
        : camera.kind === "youtube"
          ? { kind: "image" as const }
          : {}),
    });
  return (
    <li
      className={cn(
        "rounded-lg border",
        isPlacing
          ? "border-amber-500 ring-2 ring-amber-200"
          : isOpen
            ? "border-sky-500"
            : "border-gray-200",
        !camera.isPublished && "bg-gray-50",
      )}
    >
      <div className="flex items-center gap-1.5 p-2">
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white",
            placed ? "bg-sky-600" : "bg-gray-400",
          )}
        >
          {number}
        </span>
        <Input
          aria-label={`${label}の地点名`}
          value={camera.name}
          placeholder="地点名（山頂など）"
          className="h-8 min-w-0 flex-1"
          onChange={event => onChange({ name: event.target.value })}
        />
        {canUseMap && (
          <Button
            type="button"
            size="sm"
            variant={isPlacing ? "default" : placed ? "outline" : "secondary"}
            aria-pressed={isPlacing}
            onClick={onTogglePlacing}
          >
            <MapPin aria-hidden="true" />
            {isPlacing ? "選択中" : placed ? "置き直す" : "置く"}
          </Button>
        )}
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={`${label}の詳細を${isOpen ? "閉じる" : "開く"}`}
          aria-expanded={isOpen}
          onClick={onToggleOpen}
        >
          <ChevronDown
            className={cn("transition-transform", isOpen && "rotate-180")}
            aria-hidden="true"
          />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 pb-2 text-xs whitespace-nowrap text-gray-600">
        <span className="rounded bg-gray-100 px-1.5 py-0.5 font-semibold">
          {KIND_LABEL[camera.kind]}
        </span>
        <span
          className={cn(
            "rounded px-1.5 py-0.5 font-semibold",
            willEmbed(camera)
              ? "bg-emerald-100 text-emerald-800"
              : "bg-slate-200 text-slate-700",
          )}
        >
          {willEmbed(camera) ? "埋め込み" : "リンクのみ"}
        </span>
        {!camera.isPublished && (
          <span className="rounded bg-gray-200 px-1.5 py-0.5 font-semibold">
            非公開
          </span>
        )}
        {camera.isPublished && health.hiddenAt && (
          <span
            className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-800"
            title={health.healthReason ?? undefined}
          >
            映らない
          </span>
        )}
        {placed ? (
          <span className="min-w-0 truncate font-mono">
            {camera.lat?.toFixed(4)}, {camera.lng?.toFixed(4)}
            {camera.heading !== null && ` ・${Math.round(camera.heading)}°`}
          </span>
        ) : (
          <span className="font-semibold text-amber-700">位置なし</span>
        )}
        {camera.url.trim() && (
          <ExternalLinkComponent
            href={camera.url.trim()}
            className="ml-auto shrink-0 underline"
          >
            映像
          </ExternalLinkComponent>
        )}
      </div>

      {isOpen && (
        <div className="space-y-2 border-t p-2">
          {preview?.embed?.type === "image" && (
            <LiveCameraImage
              camera={preview}
              refresh={false}
              className="overflow-hidden rounded-md"
            />
          )}
          <Field label="映像・画像のURL">
            <Input
              aria-label={`${label}の映像・画像のURL`}
              value={camera.url}
              placeholder="https://www.youtube.com/watch?v=…"
              className="h-8"
              onChange={event => changeUrl(event.target.value)}
            />
          </Field>
          <Field label="掲載ページ">
            <Input
              aria-label={`${label}の掲載ページ`}
              value={camera.pageUrl}
              placeholder="任意"
              className="h-8"
              onChange={event => onChange({ pageUrl: event.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="種類">
              <NativeSelect
                className="w-full"
                aria-label={`${label}の種類`}
                value={camera.kind}
                onChange={event =>
                  onChange({ kind: event.target.value as LiveCameraKind })
                }
              >
                {LIVE_CAMERA_KINDS.map(kind => (
                  <NativeSelectOption key={kind} value={kind}>
                    {KIND_LABEL[kind]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field label="見せ方">
              <NativeSelect
                className="w-full"
                aria-label={`${label}の見せ方`}
                value={camera.embedPolicy}
                onChange={event =>
                  onChange({
                    embedPolicy: event.target.value as LiveCameraEmbedPolicy,
                  })
                }
              >
                {LIVE_CAMERA_EMBED_POLICIES.map(policy => (
                  <NativeSelectOption key={policy} value={policy}>
                    {POLICY_LABEL[policy]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </div>
          {camera.embedPolicy === "prohibited" && (
            <>
              <Field label="禁止と書かれている文">
                <Textarea
                  aria-label={`${label}の禁止と書かれている文`}
                  value={camera.policyQuote}
                  className="min-h-14"
                  onChange={event =>
                    onChange({ policyQuote: event.target.value })
                  }
                />
              </Field>
              <Field label="その文があるページ">
                <Input
                  aria-label={`${label}の禁止の文があるページ`}
                  value={camera.policyUrl}
                  placeholder="任意"
                  className="h-8"
                  onChange={event =>
                    onChange({ policyUrl: event.target.value })
                  }
                />
              </Field>
            </>
          )}
          <div className="grid grid-cols-3 gap-2">
            <Field label="緯度">
              <Input
                aria-label={`${label}の緯度`}
                inputMode="decimal"
                value={camera.lat ?? ""}
                className="h-8 font-mono"
                onChange={event =>
                  onChange({ lat: numberOrNull(event.target.value) })
                }
              />
            </Field>
            <Field label="経度">
              <Input
                aria-label={`${label}の経度`}
                inputMode="decimal"
                value={camera.lng ?? ""}
                className="h-8 font-mono"
                onChange={event =>
                  onChange({ lng: numberOrNull(event.target.value) })
                }
              />
            </Field>
            <Field label="向き（北0°）">
              <Input
                aria-label={`${label}の向き`}
                inputMode="numeric"
                value={camera.heading ?? ""}
                placeholder="任意"
                disabled={!placed}
                className="h-8 font-mono"
                onChange={event =>
                  onChange({ heading: headingOrNull(event.target.value) })
                }
              />
            </Field>
          </div>
          <Field label="メモ">
            <Input
              aria-label={`${label}のメモ`}
              value={camera.note}
              placeholder="任意"
              className="h-8"
              onChange={event => onChange({ note: event.target.value })}
            />
          </Field>
          {camera.id && (
            <Field label="点検">
              <p
                className={cn(
                  "text-sm",
                  health.hiddenAt ? "text-rose-800" : "text-gray-700",
                )}
              >
                {health.healthStatus && health.healthCheckedAt
                  ? [
                      `${HEALTH_LABEL[health.healthStatus] ?? health.healthStatus}（${monthDay(health.healthCheckedAt)}）`,
                      health.hiddenAt &&
                        `${monthDay(health.hiddenAt)}から画面に出していない`,
                      health.healthReason,
                    ]
                      .filter(Boolean)
                      .join("・")
                  : "未点検"}
              </p>
            </Field>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="mr-auto flex cursor-pointer items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={camera.isPublished}
                onChange={event =>
                  onChange({ isPublished: event.target.checked })
                }
              />
              公開する
            </label>
            {placed && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  onChange({ lat: null, lng: null, heading: null })
                }
              >
                <MapPinOff aria-hidden="true" />
                位置を消す
              </Button>
            )}
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`${label}を上へ`}
              disabled={number === 1}
              onClick={() => onMove(-1)}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`${label}を下へ`}
              disabled={number === count}
              onClick={() => onMove(1)}
            >
              <ArrowDown aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`${label}を削除`}
              className="text-red-700"
              onClick={onRemove}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

const numberOrNull = (value: string): number | null => {
  const number = Number(value);
  return value.trim() !== "" && Number.isFinite(number) ? number : null;
};

/** 向きの入力。360 以上や負の値は 0〜359 に回す */
const headingOrNull = (value: string): number | null => {
  const number = numberOrNull(value);
  return number === null ? null : ((number % 360) + 360) % 360;
};

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs font-semibold text-gray-600">{label}</span>
      {children}
    </div>
  );
}
