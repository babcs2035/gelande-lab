import { z } from "zod";
import {
  LIVE_CAMERA_EMBED_POLICIES,
  LIVE_CAMERA_KINDS,
  type LiveCameraReplace,
  liveCameraReplaceSchema,
} from "@/server/live-cameras/contract";
import { skiResortIdSchema } from "@/server/ski-resorts/adminContract";

/**
 * 調査スキル（collect-ski-live-cameras）が書く収集ファイルの形。
 * 1スキー場×1ファイル（src/private/data/live-cameras/<resortId>.json）。
 * DBに入れる項目のほかに、調べたページ・規約の調査結果・位置の根拠を残す。
 */
const urlSchema = z
  .string()
  .max(2_000)
  .refine(value => {
    try {
      return ["https:", "http:"].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  }, "http(s) のURLです。");
const text = (max: number) => z.string().trim().min(1).max(max);

const surveyCameraSchema = z
  .strictObject({
    name: text(100),
    kind: z.enum(LIVE_CAMERA_KINDS),
    url: urlSchema,
    pageUrl: urlSchema,
    embedPolicy: z.enum(LIVE_CAMERA_EMBED_POLICIES),
    /** prohibited の根拠（禁止の文と、その文があるページ） */
    policyUrl: urlSchema.optional(),
    policyQuote: text(500).optional(),
    /** unavailable の理由（埋め込み無効、画像を直接取れない など） */
    unavailableReason: text(300).optional(),
    /** 配信元のデータに座標が入っていたときだけ書く。名前からの推定は書かない */
    lat: z.number().optional(),
    lng: z.number().optional(),
    /** カメラの向き（度、北が0で時計回り）。配信元のデータに向きが入っていたときだけ書く */
    heading: z.number().min(0).lt(360).optional(),
    /** 座標・向きの出どころ（どのページの、どのデータか） */
    positionEvidence: text(300).optional(),
    /** 管理画面で位置を置く人への手がかり（映っている場所・向き）など */
    note: text(500).optional(),
  })
  .superRefine((camera, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: "custom", path: [path], message });
    if (camera.embedPolicy === "prohibited") {
      if (!camera.policyQuote) issue("policyQuote", "禁止の文を書きます。");
      if (!camera.policyUrl)
        issue("policyUrl", "禁止の文があるページを書きます。");
    } else if (camera.policyQuote || camera.policyUrl)
      issue("policyQuote", "禁止の根拠は prohibited のときだけ書きます。");
    if (camera.embedPolicy === "unavailable" && !camera.unavailableReason)
      issue("unavailableReason", "埋め込めない理由を書きます。");
    if ((camera.lat === undefined) !== (camera.lng === undefined))
      issue("lat", "緯度と経度は両方書きます。");
    if (camera.heading !== undefined && camera.lat === undefined)
      issue("heading", "向きは座標と一緒に書きます。");
    if (camera.lat !== undefined && !camera.positionEvidence)
      issue("positionEvidence", "座標の出どころを書きます。");
  });

export const liveCameraSurveyFileSchema = z
  .strictObject({
    resortId: skiResortIdSchema,
    /** 調べた日 */
    checkedAt: z.iso.date(),
    /** found: カメラあり / none: 調べたが無い / unchecked: 調べきれていない（反映しない） */
    status: z.enum(["found", "none", "unchecked"]),
    /** 実際に開いて確かめたページ（公式サイトのトップ、カメラのページなど） */
    searchedPages: z.array(urlSchema).max(40),
    /** 埋め込みを禁じる規定があるかの調査結果 */
    policy: z
      .strictObject({
        /** 読んだページ（サイトポリシー・利用規約・カメラのページの注意書きなど） */
        checkedUrls: z.array(urlSchema).max(20),
        /** prohibited は、埋め込み・直リンク・他サイトでの表示を禁じる明記があったとき */
        embed: z.enum(["allowed", "prohibited"]),
        url: urlSchema.optional(),
        quote: text(500).optional(),
        /**
         * 「無断転載を禁じます」のような一般の文。埋め込みの禁止とは扱わないが、
         * 後から方針を変えられるよう残す
         */
        generalClause: z
          .strictObject({ url: urlSchema, quote: text(500) })
          .optional(),
      })
      .superRefine((policy, context) => {
        if (policy.embed === "prohibited" && !(policy.url && policy.quote))
          context.addIssue({
            code: "custom",
            path: ["quote"],
            message: "禁止の文と、その文があるページを書きます。",
          });
      }),
    cameras: z.array(surveyCameraSchema).max(60),
    notes: z.array(text(500)).max(20).default([]),
  })
  .superRefine((file, context) => {
    const issue = (path: (string | number)[], message: string) =>
      context.addIssue({ code: "custom", path, message });
    if ((file.status === "found") !== file.cameras.length > 0)
      issue(["status"], "found はカメラが1台以上あるときだけです。");
    if (file.status === "unchecked" && file.notes.length === 0)
      issue(["notes"], "調べきれなかった理由を書きます。");
    if (file.status !== "unchecked" && file.searchedPages.length === 0)
      issue(["searchedPages"], "開いて確かめたページを書きます。");
    if (file.status === "found" && file.policy.checkedUrls.length === 0)
      issue(["policy", "checkedUrls"], "規定を探して読んだページを書きます。");
    file.cameras.forEach((camera, index) => {
      // サイト全体で禁止なら、そのサイトのカメラを埋め込みにしない
      if (
        file.policy.embed === "prohibited" &&
        camera.embedPolicy === "allowed"
      )
        issue(
          ["cameras", index, "embedPolicy"],
          "サイトの規定で禁止なので prohibited にします。",
        );
    });
  });
export type LiveCameraSurveyFile = z.infer<typeof liveCameraSurveyFileSchema>;

export const LIVE_CAMERA_SURVEY_EDITOR_ID = "collect-ski-live-cameras";

/** 収集ファイルを、DBへ入れ替える形に直す。調べきれていないファイルは反映しない（null） */
export function surveyFileToReplace(
  file: LiveCameraSurveyFile,
): LiveCameraReplace | null {
  if (file.status === "unchecked") return null;
  return liveCameraReplaceSchema.parse({
    resortId: file.resortId,
    editorId: LIVE_CAMERA_SURVEY_EDITOR_ID,
    checkedAt: file.checkedAt,
    cameras: file.cameras.map(camera => ({
      name: camera.name,
      kind: camera.kind,
      url: camera.url,
      pageUrl: camera.pageUrl,
      embedPolicy: camera.embedPolicy,
      policyUrl: camera.policyUrl ?? null,
      policyQuote: camera.policyQuote ?? null,
      lat: camera.lat ?? null,
      lng: camera.lng ?? null,
      heading: camera.heading ?? null,
      note:
        [camera.note, camera.unavailableReason].filter(Boolean).join(" ／ ") ||
        null,
    })),
  });
}
