import type { CommunityMapData, PublicMapEntry } from "./contract";
import type { IconKind } from "./kindIcons";

export type CommunityPeriod = "3d" | "7d" | "season" | "all";

export type ResolvedMapEntry = {
  entry: PublicMapEntry;
  coordinates: [number, number];
  targetOnly: boolean;
};

export type MapEntryGroup = {
  key: string;
  /** 印の分類。まとめるのは同じ分類の投稿だけ */
  category: MarkerCategory;
  coordinates: [number, number];
  posts: ResolvedMapEntry[];
};

export function getPeriodStart(
  period: CommunityPeriod,
  now = new Date(),
): string | undefined {
  if (period === "all") return undefined;
  if (period === "season") {
    const year = Number(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Tokyo",
        year: "numeric",
      }).format(now),
    );
    const month = Number(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Tokyo",
        month: "2-digit",
      }).format(now),
    );
    // シーズンは9月末で区切る（10月1日〜翌9月30日）
    const seasonYear = month >= 10 ? year : year - 1;
    return `${seasonYear}-10-01`;
  }
  const japanDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const [year, month, day] = japanDate.split("-").map(Number);
  const start = new Date(
    Date.UTC(year, month - 1, day - (period === "3d" ? 2 : 6)),
  );
  return start.toISOString().slice(0, 10);
}

/** 日本時間の今日（YYYY-MM-DD） */
export function todayInJapan(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function chooseCommunityPeriod(
  latestObservedOn: string | null,
  now = new Date(),
): CommunityPeriod {
  if (!latestObservedOn) return "all";
  if (latestObservedOn >= (getPeriodStart("7d", now) ?? "")) return "7d";
  if (latestObservedOn >= (getPeriodStart("season", now) ?? ""))
    return "season";
  return "all";
}

function validCoordinate(
  point: number[] | undefined,
): point is [number, number] {
  const longitude = point?.[0];
  const latitude = point?.[1];
  return (
    !!point &&
    point.length >= 2 &&
    typeof longitude === "number" &&
    typeof latitude === "number" &&
    Number.isFinite(longitude) &&
    Number.isFinite(latitude) &&
    longitude >= -180 &&
    longitude <= 180 &&
    latitude >= -90 &&
    latitude <= 90
  );
}

function segmentLength(start: [number, number], end: [number, number]) {
  const meanLatitude = ((start[1] + end[1]) / 2) * (Math.PI / 180);
  const longitudeDistance = (end[0] - start[0]) * Math.cos(meanLatitude);
  const latitudeDistance = end[1] - start[1];
  return Math.hypot(longitudeDistance, latitudeDistance);
}

function lineLength(line: number[][]) {
  let length = 0;
  for (let index = 1; index < line.length; index++) {
    const previous = line[index - 1];
    const current = line[index];
    if (!validCoordinate(previous) || !validCoordinate(current)) return 0;
    length += segmentLength(previous, current);
  }
  return length;
}

function lineMidpoint(line: number[][]): [number, number] | null {
  if (line.length < 2 || !line.every(point => validCoordinate(point)))
    return null;
  const total = lineLength(line);
  if (total === 0) {
    const point = line[0];
    return validCoordinate(point) ? [point[0], point[1]] : null;
  }
  let remaining = total / 2;
  for (let index = 1; index < line.length; index++) {
    const start = line[index - 1];
    const end = line[index];
    if (!validCoordinate(start) || !validCoordinate(end)) return null;
    const length = segmentLength(start, end);
    if (remaining <= length) {
      const ratio = length === 0 ? 0 : remaining / length;
      return [
        start[0] + (end[0] - start[0]) * ratio,
        start[1] + (end[1] - start[1]) * ratio,
      ];
    }
    remaining -= length;
  }
  const last = line.at(-1);
  return validCoordinate(last) ? [last[0], last[1]] : null;
}

function targetCoordinates(
  entry: PublicMapEntry,
  data: Pick<CommunityMapData, "courses" | "lifts">,
): [number, number] | null {
  const collection = entry.kind === "COURSE" ? data.courses : data.lifts;
  const targetId = entry.kind === "COURSE" ? entry.courseId : entry.liftId;
  if (!targetId || (entry.kind !== "COURSE" && entry.kind !== "LIFT"))
    return null;
  const target = collection.find(item => item.id === targetId);
  if (!target) return null;
  const lines = target.lines.length ? target.lines : [target.coordinates];
  const longest = lines
    .filter(
      line => line.length >= 2 && line.every(point => validCoordinate(point)),
    )
    .sort((a, b) => lineLength(b) - lineLength(a))[0];
  return longest ? lineMidpoint(longest) : null;
}

export function resolveMapEntries(
  posts: PublicMapEntry[],
  data: Pick<CommunityMapData, "courses" | "lifts">,
): ResolvedMapEntry[] {
  const resolved: ResolvedMapEntry[] = [];
  for (const entry of posts) {
    if (entry.latitude != null || entry.longitude != null) {
      if (
        entry.latitude != null &&
        entry.longitude != null &&
        validCoordinate([entry.longitude, entry.latitude])
      ) {
        resolved.push({
          entry,
          coordinates: [entry.longitude, entry.latitude],
          targetOnly: false,
        });
      }
      continue;
    }
    const coordinates = targetCoordinates(entry, data);
    if (coordinates) resolved.push({ entry, coordinates, targetOnly: true });
  }
  return resolved;
}

function newestFirst(a: ResolvedMapEntry, b: ResolvedMapEntry) {
  return (
    b.entry.observedOn.localeCompare(a.entry.observedOn) ||
    b.entry.id.localeCompare(a.entry.id)
  );
}

function representative(posts: ResolvedMapEntry[]) {
  let chosen: ResolvedMapEntry | undefined;
  for (const post of posts) {
    const hasPreferredPhoto = post.entry.photo && !chosen?.entry.photo;
    const samePhotoStatus = !!post.entry.photo === !!chosen?.entry.photo;
    if (
      !chosen ||
      hasPreferredPhoto ||
      (samePhotoStatus && newestFirst(post, chosen) < 0)
    ) {
      chosen = post;
    }
  }
  if (!chosen)
    throw new Error("Cannot choose a representative from an empty group");
  return chosen;
}

/**
 * 地図の印の分類。まとめるのは同じ分類の投稿だけで、分類が違えば同じ場所でも別の印にする。
 * コースは状況で分け、積雪不足・クローズはその記号、それ以外は写真で出す。
 * 並びは重なったときに上に出す順 (パーク > コブ > コース > リフト)。
 * コースの中では、注意を見落とさないよう記号を写真より上に出す。
 */
export const MARKER_CATEGORIES = [
  "ITEM",
  "MOGUL",
  "COURSE_CLOSED",
  "COURSE_CAUTION",
  "COURSE",
  "LIFT",
] as const;
export type MarkerCategory = (typeof MARKER_CATEGORIES)[number];

export function markerCategory(entry: PublicMapEntry): MarkerCategory {
  if (entry.kind !== "COURSE") return entry.kind;
  if (entry.status === "クローズ") return "COURSE_CLOSED";
  if (entry.status === "積雪不足") return "COURSE_CAUTION";
  return "COURSE";
}

/**
 * 同じ分類の印をまとめる距離 (画面上の px)。アイコン (36px) が重なるときだけまとめる。
 * コースの写真は大きいぶん、その差だけ遠くまでまとめる。
 */
export const COMMUNITY_CLUSTER_DISTANCE = 40;
/**
 * この拡大率以上では、分類の違う印が重なったら少しずらして、どれも押せるようにする。
 * それより引いた縮尺では、重ねたまま優先順に上へ出す。
 */
export const COMMUNITY_SPREAD_MIN_ZOOM = 15;
/** アイコン・記号の印の大きさ。混み具合では変えない */
const MARK_SIZE = 36;
/** コースの写真の印の大きさ。混み具合では変えない */
const PHOTO_SIZE = 44;
/** 印どうしの最小の隙間 */
const MARK_GAP = 4;

type ScreenBox = {
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
};

function overlaps(a: ScreenBox, b: ScreenBox) {
  return (
    Math.abs(a.x - b.x) < a.halfWidth + b.halfWidth &&
    Math.abs(a.y - b.y) < a.halfHeight + b.halfHeight
  );
}

function boxAt(point: { x: number; y: number }, size: number): ScreenBox {
  return { ...point, halfWidth: size / 2, halfHeight: size / 2 };
}

export function groupMapEntries(
  entries: ResolvedMapEntry[],
  project: (coordinates: [number, number]) => { x: number; y: number },
  viewport: { width: number; height: number },
  cellSize = COMMUNITY_CLUSTER_DISTANCE,
): MapEntryGroup[] {
  const margin = 100;
  const targetGroups = new Map<string, ResolvedMapEntry[]>();
  const points: ResolvedMapEntry[] = [];
  for (const item of entries) {
    const screen = project(item.coordinates);
    if (
      !Number.isFinite(screen.x) ||
      !Number.isFinite(screen.y) ||
      screen.x < -margin ||
      screen.x > viewport.width + margin ||
      screen.y < -margin ||
      screen.y > viewport.height + margin
    )
      continue;
    if (item.targetOnly) {
      const id =
        item.entry.kind === "COURSE"
          ? item.entry.courseId
          : item.entry.kind === "LIFT"
            ? item.entry.liftId
            : null;
      if (id) {
        const key = `${markerCategory(item.entry)}:${id}`;
        const targetGroup = targetGroups.get(key);
        if (targetGroup) targetGroup.push(item);
        else targetGroups.set(key, [item]);
        continue;
      }
    }
    points.push(item);
  }

  const clusters: ResolvedMapEntry[][] = [
    ...targetGroups.values(),
    ...points.map(item => [item]),
  ];
  // 新しい投稿から順に中心を決め、同じ分類で中心から近いものだけを集める。
  // 近いもの同士をつないでいくと、コースに沿って並んだ投稿が遠くまで1つになる。
  const clusterPoints = clusters
    .map(cluster => {
      const primary = representative(cluster);
      return {
        cluster,
        primary,
        category: markerCategory(primary.entry),
        screen: project(primary.coordinates),
      };
    })
    .sort((a, b) => newestFirst(a.primary, b.primary));
  const size = Number.isFinite(cellSize) && cellSize > 0 ? cellSize : 40;
  const photoExtra = PHOTO_SIZE - MARK_SIZE;
  const cell = size + photoExtra;
  const reach = (category: MarkerCategory) =>
    category === "COURSE" ? size + photoExtra : size;
  const leaders: {
    category: MarkerCategory;
    screen: { x: number; y: number };
    posts: ResolvedMapEntry[];
  }[] = [];
  const buckets = new Map<string, number[]>();
  for (const { cluster, category, screen } of clusterPoints) {
    if (!Number.isFinite(screen.x) || !Number.isFinite(screen.y)) continue;
    const cellX = Math.floor(screen.x / cell);
    const cellY = Math.floor(screen.y / cell);
    let nearest: number | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (let offsetX = -1; offsetX <= 1; offsetX++)
      for (let offsetY = -1; offsetY <= 1; offsetY++)
        for (const index of buckets.get(
          `${category}:${cellX + offsetX}:${cellY + offsetY}`,
        ) ?? []) {
          const leader = leaders[index];
          if (!leader) continue;
          const distance = Math.hypot(
            screen.x - leader.screen.x,
            screen.y - leader.screen.y,
          );
          if (distance <= reach(category) && distance < nearestDistance) {
            nearest = index;
            nearestDistance = distance;
          }
        }
    const leader = nearest == null ? undefined : leaders[nearest];
    if (leader) {
      leader.posts.push(...cluster);
      continue;
    }
    const bucketKey = `${category}:${cellX}:${cellY}`;
    buckets.set(bucketKey, [...(buckets.get(bucketKey) ?? []), leaders.length]);
    leaders.push({ category, screen, posts: [...cluster] });
  }

  return leaders.map(({ category, posts }) => {
    const ordered = [...posts].sort(newestFirst);
    const primary = representative(ordered);
    const ids = ordered.map(item => item.entry.id).sort();
    return {
      key: JSON.stringify(ids),
      category,
      coordinates: primary.coordinates,
      posts: ordered,
    };
  });
}

/** 状況の記号の種類。積雪不足・減速中は注意、クローズは閉鎖。 */
export type MarkerAlert = "caution" | "closed";

export function entryAlert(
  status: PublicMapEntry["status"],
): MarkerAlert | null {
  if (status === "クローズ") return "closed";
  if (status === "積雪不足" || status === "減速中") return "caution";
  return null;
}

/**
 * 地図の印の描き方。種類は形で示し、色は状況の記号だけに使う。
 * どの印も、同じ分類の投稿をまとめたときは右上に件数を出す。
 */
export type MarkerSpec = {
  /** まとめた投稿の数 (1なら件数を出さない) */
  count: number;
  /** 場所の指定がなく、対象の線の上に置いている */
  approximate: boolean;
} & (
  | {
      /** リフト・コブ・パーク: 写真があっても常にアイコン */
      type: "icon";
      kind: IconKind;
    }
  | {
      /** 写真のあるコース (積雪不足・クローズ以外) */
      type: "photo";
      photoId: string;
    }
  | {
      /** 積雪不足・クローズのコースと、写真のないコース: 状況の記号 */
      type: "status";
      status: PublicMapEntry["status"];
    }
);

export function describeMarker(group: MapEntryGroup): MarkerSpec {
  const first = group.posts[0];
  if (!first) throw new Error("Cannot describe a marker for an empty group");
  const base = {
    count: group.posts.length,
    approximate: group.posts.every(post => post.targetOnly),
  };
  const { kind } = first.entry;
  if (kind !== "COURSE") return { ...base, type: "icon", kind };
  if (group.category === "COURSE") {
    const photo = group.posts.find(post => post.entry.photo)?.entry.photo;
    if (photo) return { ...base, type: "photo", photoId: photo.id };
    // 写真がなければ、オープンを優先して状況の記号にする
    return {
      ...base,
      type: "status",
      status: group.posts.some(post => post.entry.status === "オープン")
        ? "オープン"
        : null,
    };
  }
  return {
    ...base,
    type: "status",
    status: group.category === "COURSE_CLOSED" ? "クローズ" : "積雪不足",
  };
}

function hasPhoto(group: MapEntryGroup) {
  return (
    group.category === "COURSE" && group.posts.some(post => post.entry.photo)
  );
}

/** 印の大きさ。コースの写真は 44px、それ以外は 36px。 */
function markerSize(group: MapEntryGroup) {
  return hasPhoto(group) ? PHOTO_SIZE : MARK_SIZE;
}

const categoryRank = (category: MarkerCategory) =>
  MARKER_CATEGORIES.indexOf(category);

/** 重なったときに上に出す順。パーク > コブ > コース > リフト。 */
export function markerStackOrder(category: MarkerCategory) {
  return MARKER_CATEGORIES.length - categoryRank(category);
}

/**
 * 拡大したときに、分類の違う印が重なっていたら少しずらす量 (画面上の px) を決める。
 * 優先順の高い印 (パーク > コブ > コース > リフト) から置き、重なる印は周りの空いている
 * 向きへ、近い順に少しずつ離して置く。空きが見つからなければ元の位置のまま。
 */
export function spreadOffsets(
  groups: MapEntryGroup[],
  project: (coordinates: [number, number]) => { x: number; y: number },
): Map<string, [number, number]> {
  const order = groups
    .map((group, index) => ({ group, index }))
    .sort((a, b) => {
      const rank =
        categoryRank(a.group.category) - categoryRank(b.group.category);
      const postA = a.group.posts[0];
      const postB = b.group.posts[0];
      return rank || (postA && postB ? newestFirst(postA, postB) : 0);
    });
  const placed: ScreenBox[] = [];
  const offsets = new Map<string, [number, number]>();
  // 右上から時計回りに8方向。近い距離から試す
  const directions = [
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
  ].map(([x, y]) => {
    const length = Math.hypot(x, y);
    return [x / length, y / length] as const;
  });
  for (const { group } of order) {
    const point = project(group.coordinates);
    const size = markerSize(group) + MARK_GAP;
    let chosen: [number, number] = [0, 0];
    const fits = (dx: number, dy: number) =>
      !placed.some(other =>
        overlaps(boxAt({ x: point.x + dx, y: point.y + dy }, size), other),
      );
    if (!fits(0, 0)) {
      search: for (const step of [0.75, 1, 1.5, 2])
        for (const [x, y] of directions) {
          const dx = Math.round(x * size * step);
          const dy = Math.round(y * size * step);
          if (fits(dx, dy)) {
            chosen = [dx, dy];
            break search;
          }
        }
    }
    placed.push(
      boxAt({ x: point.x + chosen[0], y: point.y + chosen[1] }, size),
    );
    if (chosen[0] || chosen[1]) offsets.set(group.key, chosen);
  }
  return offsets;
}
