import { z } from "zod";
import { submitCorrection } from "@/features/corrections/actions";
import { usesRemoteDataApi } from "@/lib/internalDataApiClient";
import { prisma } from "@/lib/prisma";
import { withInternalCommunityActor } from "@/server/community/actorContext";
import * as operations from "@/server/community/operations";
import {
  communityAvatarResponse,
  communityPhotoResponse,
} from "@/server/community/photoResponse";
import {
  type CommunityCommand,
  MAX_COMMAND_JSON_BYTES,
  MAX_CORRECTION_MULTIPART_BYTES,
  requestSchema,
} from "@/server/community/remoteContract";
import {
  internalApiError,
  internalApiJson,
  logInternalApiFailure,
  requireInternalApiRequest,
} from "@/server/internalApiHttp";
import {
  RequestBodyError,
  readRequestBytes,
  readRequestJson,
} from "@/server/readRequestBody";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const publicOperations = new Set<CommunityCommand["operation"]>([
  "correction",
  "courses",
  "feed",
  "mapEntries",
  "mapSummary",
  "detail",
  "publicProfile",
  "dayReports",
  "report",
  "react",
  "photo",
  "avatarImage",
]);

async function readCommand(request: Request) {
  const photos = new FormData();
  if (request.headers.get("content-type")?.startsWith("multipart/form-data;")) {
    const bytes = await readRequestBytes(
      request,
      MAX_CORRECTION_MULTIPART_BYTES,
    );
    let form: FormData;
    try {
      form = await new Response(new Uint8Array(bytes), {
        headers: {
          "Content-Type": request.headers.get("content-type") as string,
        },
      }).formData();
    } catch {
      throw new RequestBodyError(
        400,
        "INVALID_BODY",
        "写真の送信形式が不正です。",
      );
    }
    if (
      [...form.keys()].some(
        key =>
          key !== "command" &&
          key !== "photos" &&
          key !== "avatar" &&
          !/^photos:[a-f0-9-]{36}$/i.test(key),
      ) ||
      form.getAll("command").length !== 1
    )
      throw new RequestBodyError(
        422,
        "INVALID_COMMAND",
        "投稿の入力形式が不正です。",
      );
    const text = form.get("command");
    if (
      typeof text !== "string" ||
      Buffer.byteLength(text) > MAX_COMMAND_JSON_BYTES
    )
      throw new RequestBodyError(
        413,
        "PAYLOAD_TOO_LARGE",
        "投稿の入力が大きすぎます。",
      );
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new RequestBodyError(
        400,
        "INVALID_JSON",
        "投稿の入力形式が不正です。",
      );
    }
    const parsed = requestSchema.parse(payload);
    if (
      parsed.command.operation !== "publish" &&
      parsed.command.operation !== "update" &&
      parsed.command.operation !== "correction" &&
      parsed.command.operation !== "avatar"
    )
      throw new RequestBodyError(
        422,
        "INVALID_COMMAND",
        "この操作には写真を送信できません。",
      );
    const files = [...form.entries()].filter(([key]) => key !== "command");
    if (
      files.length > (parsed.command.operation === "correction" ? 3 : 1) ||
      files.some(
        ([key, file]) =>
          !(parsed.command.operation === "correction"
            ? key === "photos"
            : parsed.command.operation === "avatar"
              ? key === "avatar"
              : /^photos:[a-f0-9-]{36}$/i.test(key)) ||
          !(file instanceof File) ||
          !file.size ||
          file.size > 8 * 1024 * 1024,
      )
    )
      throw new RequestBodyError(
        413,
        "PAYLOAD_TOO_LARGE",
        parsed.command.operation === "correction"
          ? "写真は1枚8MB以内、3枚までです。"
          : "写真は1枚8MB以内、投稿ごとに1枚までです。",
      );
    for (const [key, file] of files) photos.append(key, file);
    return { parsed, photos };
  }
  return {
    parsed: requestSchema.parse(
      await readRequestJson(request, MAX_COMMAND_JSON_BYTES),
    ),
    photos,
  };
}

async function dispatch(
  command: Exclude<CommunityCommand, { operation: "photo" | "avatarImage" }>,
  photos: FormData,
) {
  switch (command.operation) {
    case "correction": {
      const result = await submitCorrection(command.input, photos);
      return result.ok
        ? { ok: true, data: { requestId: result.requestId } }
        : result;
    }
    case "courses":
      return operations.getCommunityCourses(command.resortId);
    case "feed":
      return operations.getCommunityFeed(command.input);
    case "mapEntries":
      return operations.getCommunityMapEntries(command.input);
    case "mapSummary":
      return operations.getCommunityMapSummary(command.resortId);
    case "account":
      return operations.getCommunityAccount();
    case "profile":
      return operations.saveCommunityProfile(command.mode, command.nickname);
    case "publish":
      return operations.publishReport(command.input, photos);
    case "update":
      return operations.updateReport(
        command.input.postId,
        command.input.version,
        command.input.report,
        photos,
        command.input.removePhotoIds,
      );
    case "deletePost":
      return operations.deletePost(command.postId, command.version);
    case "detail":
      return operations.getPostDetail(command.postId);
    case "react":
      return operations.setPostReaction(
        command.postId,
        command.kind,
        command.active,
        command.proof,
      );
    case "myPosts":
      return operations.getMyPosts(command.cursor);
    case "dayReports":
      return operations.getDayReports(command.authorId, command.observedOn);
    case "report":
      return operations.reportCommunityContent(
        command.targetId,
        command.reason,
        command.body,
        command.proof,
      );
    case "publicProfile":
      return operations.getPublicProfile(command.userId);
    case "notifications":
      return operations.getNotifications();
    case "readNotifications":
      return operations.markNotificationsRead();
    case "deleteAccount":
      return operations.deleteCommunityAccount(command.confirm);
    case "avatar":
      return operations.saveCommunityAvatar(photos);
    case "deleteAvatar":
      return operations.deleteCommunityAvatar();
  }
}

export async function POST(request: Request) {
  const denied = requireInternalApiRequest(request);
  if (denied) return denied;
  if (usesRemoteDataApi())
    return internalApiError(
      503,
      "WRONG_SERVER",
      "公開データを保持するサーバーへ接続してください。",
    );
  try {
    const { parsed, photos } = await readCommand(request);
    const {
      command,
      googleAccountId,
      anonymousIdentity,
      reactionIdentity,
      submissionKey,
    } = parsed;
    let userId: string | null = null;
    if (googleAccountId) {
      const account = await prisma.account.findUnique({
        where: {
          provider_providerAccountId: {
            provider: "google",
            providerAccountId: googleAccountId,
          },
        },
        select: { userId: true },
      });
      userId = account?.userId ?? null;
      if (!userId && !publicOperations.has(command.operation))
        return internalApiError(
          403,
          "UNKNOWN_ACTOR",
          "このGoogleアカウントで本番サイトに一度ログインしてください。その後、ローカルから投稿できます。",
        );
    } else if (
      command.operation !== "account" &&
      !publicOperations.has(command.operation)
    ) {
      return internalApiError(
        401,
        "LOGIN_REQUIRED",
        "Googleでログインしてから投稿してください。",
      );
    }
    if (
      (command.operation === "report" && !anonymousIdentity) ||
      (command.operation === "correction" &&
        (!anonymousIdentity || !submissionKey)) ||
      (command.operation === "react" &&
        !userId &&
        (!anonymousIdentity || !reactionIdentity))
    )
      return internalApiError(
        422,
        "MISSING_IDENTITY",
        "送信元の確認に失敗しました。",
      );
    return await withInternalCommunityActor(
      {
        userId,
        anonymousIdentity,
        reactionIdentity,
        ...(command.operation === "correction" ? { submissionKey } : {}),
      },
      async () => {
        if (command.operation === "photo")
          return communityPhotoResponse(command.photoId, command.size);
        if (command.operation === "avatarImage")
          return communityAvatarResponse(command.avatarId);
        return internalApiJson({ result: await dispatch(command, photos) });
      },
    );
  } catch (error) {
    if (error instanceof RequestBodyError)
      return internalApiError(error.status, error.code, error.message);
    if (error instanceof z.ZodError)
      return internalApiError(
        422,
        "INVALID_COMMAND",
        "投稿操作の入力形式が不正です。",
      );
    logInternalApiFailure("Community API failed", error);
    return internalApiError(
      500,
      "INTERNAL_ERROR",
      "投稿データを処理できませんでした。接続先のDB更新状況を確認してください。",
    );
  }
}
