import { z } from "zod";
import { skiResortIdSchema } from "@/server/ski-resorts/adminContract";

/**
 * スキー場のライブカメラ（resort_live_cameras）の保存単位。1カメラ=1行。
 *
 * 書き手は2つ。
 * - 調査スキル: 1スキー場分のカメラを入れ替える。人が直した行と、人が置いた位置は変えない。
 * - 管理画面: 位置を置く・名前や埋め込みの可否を直す・止める。
 */
export const LIVE_CAMERA_KINDS = [
  // YouTube の配信・動画。プレーヤーを埋め込める
  "youtube",
  // 一定間隔で更新される静止画。https なら配信元から直接表示する（http はリンク）
  "image",
  // 配信サービスのプレーヤーページ（iframe 用のURL）。https ならそのまま埋め込む
  "iframe",
  // HLS・MP4 など映像ファイルのURL。いまはリンクで開く
  "video",
  // 映像そのもののURLが取れず、ページでしか見られない
  "page",
] as const;
export type LiveCameraKind = (typeof LIVE_CAMERA_KINDS)[number];

export const LIVE_CAMERA_EMBED_POLICIES = [
  // 埋め込み禁止の明記がない。埋め込む
  "allowed",
  // 規約・ページに「埋め込み・転載・直リンク禁止」などの明記がある。リンクだけにする
  "prohibited",
  // 技術的に埋め込めない（YouTube側で埋め込み無効、画像を直接取れない など）。リンクだけにする
  "unavailable",
] as const;
export type LiveCameraEmbedPolicy = (typeof LIVE_CAMERA_EMBED_POLICIES)[number];

export const LIVE_CAMERA_POSITION_SOURCES = ["source", "manual"] as const;
export const LIVE_CAMERA_EDITOR_KINDS = ["skill", "admin"] as const;

/** 画面に埋め込める種類。ほかの種類は埋め込みの可否に関係なくリンクで開く */
export const LIVE_CAMERA_EMBEDDABLE_KINDS: readonly LiveCameraKind[] = [
  "youtube",
  "image",
  "iframe",
];

/**
 * 点検スキル（check-ski-live-camera-health）の結果。
 * - ok: 見られる（埋め込みが映る・リンク先が開ける）→ 外していれば戻す
 * - gone: 見られないと確かめた（動画が無い・配信が終わった・404・画像の更新が止まった）→ 画面から外す
 * - idle: チャンネルのライブで、いまは配信していないだけ → 外さない（前の状態のまま）
 * - unverified: タイムアウト・拒否・5xx で確かめられなかった → 外さない（前の状態のまま）
 */
export const LIVE_CAMERA_HEALTH_STATUSES = [
  "ok",
  "gone",
  "idle",
  "unverified",
] as const;
export type LiveCameraHealthStatus =
  (typeof LIVE_CAMERA_HEALTH_STATUSES)[number];
export const LIVE_CAMERA_MAX_HEALTH_RESULTS = 2000;
export const LIVE_CAMERA_MAX_PER_RESORT = 60;
export const LIVE_CAMERA_MAX_BODY_BYTES = 512 * 1024;
export const LIVE_CAMERA_MAX_RESORT_IDS = 100;

const urlSchema = z
  .string()
  .trim()
  .max(2_000)
  .refine(value => {
    try {
      const url = new URL(value);
      return (
        (url.protocol === "https:" || url.protocol === "http:") &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }, "http(s) のURLです。");

const optionalUrl = urlSchema.nullish().transform(value => value ?? null);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform(value => value || null);

// 日本の範囲。緯度と経度の入れ違いや、桁の打ち間違いを弾く
const latSchema = z.number().min(20).max(46);
const lngSchema = z.number().min(122).max(154);
/** カメラの向き（度）。北が0で時計回り */
const headingSchema = z.number().min(0).lt(360);

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "youtube-nocookie.com",
  "youtu.be",
]);
export const isYoutubeUrl = (value: string): boolean => {
  try {
    return YOUTUBE_HOSTS.has(
      new URL(value).hostname.replace(/^(www\.|m\.)/u, ""),
    );
  } catch {
    return false;
  }
};

/** スキルと管理画面で共通の、1カメラの中身 */
const cameraContentShape = {
  name: z.string().trim().min(1).max(100),
  kind: z.enum(LIVE_CAMERA_KINDS),
  url: urlSchema,
  pageUrl: optionalUrl,
  embedPolicy: z.enum(LIVE_CAMERA_EMBED_POLICIES),
  policyUrl: optionalUrl,
  policyQuote: optionalText(500),
  lat: latSchema.nullish().transform(value => value ?? null),
  lng: lngSchema.nullish().transform(value => value ?? null),
  heading: headingSchema.nullish().transform(value => value ?? null),
  note: optionalText(500),
};

type CameraContent = {
  kind: LiveCameraKind;
  url: string;
  embedPolicy: LiveCameraEmbedPolicy;
  policyQuote: string | null;
  lat: number | null;
  lng: number | null;
  heading: number | null;
};

const refineCamera = (camera: CameraContent, context: z.RefinementCtx) => {
  if ((camera.lat === null) !== (camera.lng === null))
    context.addIssue({
      code: "custom",
      path: ["lat"],
      message: "緯度と経度は両方入れるか、両方空にします。",
    });
  if (camera.heading !== null && camera.lat === null)
    context.addIssue({
      code: "custom",
      path: ["heading"],
      message: "向きは、位置を置いたカメラにだけ入れます。",
    });
  if (camera.kind === "youtube" && !isYoutubeUrl(camera.url))
    context.addIssue({
      code: "custom",
      path: ["url"],
      message: "種類が YouTube のときは YouTube のURLです。",
    });
  if (camera.kind !== "youtube" && isYoutubeUrl(camera.url))
    context.addIssue({
      code: "custom",
      path: ["kind"],
      message: "YouTube のURLは種類を YouTube にします。",
    });
  if (camera.embedPolicy === "prohibited" && !camera.policyQuote)
    context.addIssue({
      code: "custom",
      path: ["policyQuote"],
      message: "埋め込み禁止にするときは、禁止と書かれている文を入れます。",
    });
};

export const liveCameraSchema = z.strictObject({
  id: z.string(),
  resortId: skiResortIdSchema,
  name: z.string(),
  kind: z.enum(LIVE_CAMERA_KINDS),
  url: z.string(),
  pageUrl: z.string().nullable(),
  embedPolicy: z.enum(LIVE_CAMERA_EMBED_POLICIES),
  policyUrl: z.string().nullable(),
  policyQuote: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  heading: z.number().nullable(),
  positionSource: z.enum(LIVE_CAMERA_POSITION_SOURCES).nullable(),
  note: z.string().nullable(),
  sortOrder: z.number().int(),
  isPublished: z.boolean(),
  editorKind: z.enum(LIVE_CAMERA_EDITOR_KINDS),
  editorId: z.string().nullable(),
  checkedAt: z.string().nullable(),
  // 点検の結果。点検の欄が入る前のサーバーの応答にも合うよう、無ければ null とみなす
  healthStatus: z.enum(LIVE_CAMERA_HEALTH_STATUSES).nullable().default(null),
  healthReason: z.string().nullable().default(null),
  healthCheckedAt: z.string().nullable().default(null),
  lastSeenAt: z.string().nullable().default(null),
  hiddenAt: z.string().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LiveCameraRecord = z.infer<typeof liveCameraSchema>;

const uniqueUrls = (
  cameras: readonly { url: string }[],
  context: z.RefinementCtx,
) => {
  const seen = new Set<string>();
  cameras.forEach((camera, index) => {
    if (seen.has(camera.url))
      context.addIssue({
        code: "custom",
        path: ["cameras", index, "url"],
        message: "同じURLのカメラが重複しています。",
      });
    seen.add(camera.url);
  });
};

/** 調査スキルが書く1カメラ。位置と向きは、配信元のデータに入っていたときだけ付ける */
export const liveCameraSurveyInputSchema = z
  .strictObject(cameraContentShape)
  .superRefine(refineCamera);
export type LiveCameraSurveyInput = z.infer<typeof liveCameraSurveyInputSchema>;

/** 調査スキルによる、1スキー場分の入れ替え */
export const liveCameraReplaceSchema = z
  .strictObject({
    resortId: skiResortIdSchema,
    editorId: z.string().trim().min(1).max(100),
    /** 調べた日（YYYY-MM-DD）か日時 */
    checkedAt: z.union([z.iso.date(), z.iso.datetime({ offset: true })]),
    cameras: z
      .array(liveCameraSurveyInputSchema)
      .max(LIVE_CAMERA_MAX_PER_RESORT),
  })
  .superRefine((write, context) => uniqueUrls(write.cameras, context));
export type LiveCameraReplace = z.infer<typeof liveCameraReplaceSchema>;

export const liveCameraReplaceResultSchema = z.strictObject({
  created: z.number().int(),
  updated: z.number().int(),
  unchanged: z.number().int(),
  deleted: z.number().int(),
  /** 人が直した行だったので変えなかった件数 */
  keptHumanEdits: z.number().int(),
  /** 人が置いた位置・向きを残した（引き継いだ）件数 */
  keptManualPositions: z.number().int(),
});
export type LiveCameraReplaceResult = z.infer<
  typeof liveCameraReplaceResultSchema
>;

/** 管理画面が送る1カメラ。id が null なら新しく足す行 */
export const liveCameraAdminInputSchema = z
  .strictObject({
    id: z.string().min(1).max(100).nullable(),
    /** 読んだときの更新日時。別の保存と重なったことを見つける */
    expectedUpdatedAt: z.iso.datetime({ offset: true }).nullable(),
    ...cameraContentShape,
    isPublished: z.boolean(),
  })
  .superRefine((camera, context) => {
    refineCamera(camera, context);
    if ((camera.id === null) !== (camera.expectedUpdatedAt === null))
      context.addIssue({
        code: "custom",
        path: ["expectedUpdatedAt"],
        message: "既存のカメラには読んだときの更新日時が必要です。",
      });
  });
export type LiveCameraAdminInput = z.infer<typeof liveCameraAdminInputSchema>;

/** 管理画面による、1スキー場分の保存。並び順は cameras の順 */
export const liveCameraAdminSaveSchema = z
  .strictObject({
    resortId: skiResortIdSchema,
    editorId: z.string().trim().min(1).max(100),
    cameras: z
      .array(liveCameraAdminInputSchema)
      .max(LIVE_CAMERA_MAX_PER_RESORT),
    deleted: z
      .array(
        z.strictObject({
          id: z.string().min(1).max(100),
          expectedUpdatedAt: z.iso.datetime({ offset: true }),
        }),
      )
      .max(LIVE_CAMERA_MAX_PER_RESORT),
  })
  .superRefine((write, context) => uniqueUrls(write.cameras, context));
export type LiveCameraAdminSave = z.infer<typeof liveCameraAdminSaveSchema>;

export const liveCameraAdminSaveResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("saved"),
    cameras: z.array(liveCameraSchema),
  }),
  // 読んだ後に別の保存（調査スキルの入れ替えなど）があった
  z.strictObject({ status: z.literal("conflict") }),
  z.strictObject({ status: z.literal("unknown_resort") }),
]);
export type LiveCameraAdminSaveResult = z.infer<
  typeof liveCameraAdminSaveResultSchema
>;

export const liveCameraListResponseSchema = z.strictObject({
  cameras: z.array(liveCameraSchema),
});
export const liveCameraReplaceResponseSchema = z.strictObject({
  result: liveCameraReplaceResultSchema,
});

/** 点検スキルが送る、1回の点検の結果 */
export const liveCameraHealthWriteSchema = z.strictObject({
  /** 点検した日時 */
  checkedAt: z.iso.datetime({ offset: true }),
  results: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(100),
        status: z.enum(LIVE_CAMERA_HEALTH_STATUSES),
        reason: z.string().trim().max(300).nullable(),
      }),
    )
    .min(1)
    .max(LIVE_CAMERA_MAX_HEALTH_RESULTS),
});
export type LiveCameraHealthWrite = z.infer<typeof liveCameraHealthWriteSchema>;

export const liveCameraHealthResultSchema = z.strictObject({
  /** 新しく画面から外した台数 */
  hidden: z.number().int(),
  /** 外していたのを戻した台数 */
  restored: z.number().int(),
  /** 外したまま（続けて見られない）の台数 */
  stillHidden: z.number().int(),
  /** 記録だけ更新した台数 */
  recorded: z.number().int(),
  /** 見つからなかったカメラID（調査で入れ替わった行など） */
  unknownIds: z.array(z.string()),
});
export type LiveCameraHealthResult = z.infer<
  typeof liveCameraHealthResultSchema
>;

/** 存在しないスキー場IDだったときのエラー */
export class UnknownLiveCameraResortError extends Error {
  constructor(readonly resortId: string) {
    super(`Unknown ski resort id: ${resortId}`);
    this.name = "UnknownLiveCameraResortError";
  }
}

/** 中身が同じかの比較に使う項目（位置・向き・公開・並び順は別に比べる） */
export const LIVE_CAMERA_CONTENT_KEYS = [
  "name",
  "kind",
  "url",
  "pageUrl",
  "embedPolicy",
  "policyUrl",
  "policyQuote",
  "note",
] as const;
