import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  LIVE_CAMERA_CONTENT_KEYS,
  type LiveCameraAdminSave,
  type LiveCameraAdminSaveResult,
  type LiveCameraHealthResult,
  type LiveCameraHealthWrite,
  type LiveCameraRecord,
  type LiveCameraReplace,
  type LiveCameraReplaceResult,
  liveCameraAdminSaveSchema,
  liveCameraHealthWriteSchema,
  liveCameraReplaceSchema,
  liveCameraSchema,
  UnknownLiveCameraResortError,
} from "./contract";

const SERIALIZABLE_TRANSACTION_ATTEMPTS = 3;

type Row = Prisma.ResortLiveCameraGetPayload<object>;

const toCamera = (row: Row): LiveCameraRecord =>
  liveCameraSchema.parse({
    id: row.id,
    resortId: row.skiResortId,
    name: row.name,
    kind: row.kind,
    url: row.url,
    pageUrl: row.pageUrl,
    embedPolicy: row.embedPolicy,
    policyUrl: row.policyUrl,
    policyQuote: row.policyQuote,
    lat: row.lat,
    lng: row.lng,
    heading: row.heading,
    positionSource: row.positionSource,
    note: row.note,
    sortOrder: row.sortOrder,
    isPublished: row.isPublished,
    editorKind: row.editorKind,
    editorId: row.editorId,
    checkedAt: row.checkedAt?.toISOString() ?? null,
    healthStatus: row.healthStatus,
    healthReason: row.healthReason,
    healthCheckedAt: row.healthCheckedAt?.toISOString() ?? null,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    hiddenAt: row.hiddenAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });

const listOrder = [
  { skiResortId: "asc" },
  { sortOrder: "asc" },
  { createdAt: "asc" },
  { id: "asc" },
] satisfies Prisma.ResortLiveCameraOrderByWithRelationInput[];

/** 指定スキー場のカメラ（非公開の行も含む。公開側は呼び出し元で落とす） */
export async function findLiveCamerasDirect(
  resortIds: readonly string[],
): Promise<LiveCameraRecord[]> {
  if (resortIds.length === 0) return [];
  const rows = await prisma.resortLiveCamera.findMany({
    where: { skiResortId: { in: [...resortIds] } },
    orderBy: listOrder,
  });
  return rows.map(toCamera);
}

/** 管理画面の一覧用。全スキー場分 */
export async function findAllLiveCamerasDirect(): Promise<LiveCameraRecord[]> {
  const rows = await prisma.resortLiveCamera.findMany({ orderBy: listOrder });
  return rows.map(toCamera);
}

const serializable = async <T>(
  task: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> => {
  for (
    let attempt = 1;
    attempt <= SERIALIZABLE_TRANSACTION_ATTEMPTS;
    attempt++
  ) {
    try {
      return await prisma.$transaction(task, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 30_000,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034" &&
        attempt < SERIALIZABLE_TRANSACTION_ATTEMPTS
      )
        continue;
      throw error;
    }
  }
  throw new Error("Serializable live camera transaction retry limit exceeded");
};

const assertResortExists = async (resortId: string) => {
  const resort = await prisma.skiResort.findUnique({
    where: { id: resortId },
    select: { id: true },
  });
  if (!resort) throw new UnknownLiveCameraResortError(resortId);
};

const contentDiffers = (
  row: Row,
  camera: Pick<Row, (typeof LIVE_CAMERA_CONTENT_KEYS)[number]>,
) => LIVE_CAMERA_CONTENT_KEYS.some(key => row[key] !== camera[key]);

async function replaceInTransaction(
  transaction: Prisma.TransactionClient,
  write: LiveCameraReplace,
): Promise<LiveCameraReplaceResult> {
  const checkedAt = new Date(write.checkedAt);
  const current = await transaction.resortLiveCamera.findMany({
    where: { skiResortId: write.resortId },
  });
  const byUrl = new Map(current.map(row => [row.url, row]));
  const nextUrls = new Set(write.cameras.map(camera => camera.url));
  // 調査で見つからなくなった自動の行は消す。人が直した行は消さない
  const removed = current.filter(
    row => row.editorKind === "skill" && !nextUrls.has(row.url),
  );
  // URLが変わっただけのカメラは、同じ地点名の行に人が置いた位置と向きを引き継ぐ
  const manualPositionByName = new Map(
    removed
      .filter(row => row.positionSource === "manual" && row.lat !== null)
      .map(row => [row.name, row]),
  );

  const result: LiveCameraReplaceResult = {
    created: 0,
    updated: 0,
    unchanged: 0,
    deleted: removed.length,
    keptHumanEdits: 0,
    keptManualPositions: 0,
  };
  if (removed.length > 0)
    await transaction.resortLiveCamera.deleteMany({
      where: { id: { in: removed.map(row => row.id) } },
    });

  for (const [sortOrder, camera] of write.cameras.entries()) {
    const existing = byUrl.get(camera.url);
    const sourcePosition =
      camera.lat !== null && camera.lng !== null
        ? {
            lat: camera.lat,
            lng: camera.lng,
            heading: camera.heading,
            positionSource: "source",
          }
        : { lat: null, lng: null, heading: null, positionSource: null };
    const content = {
      name: camera.name,
      kind: camera.kind,
      url: camera.url,
      pageUrl: camera.pageUrl,
      embedPolicy: camera.embedPolicy,
      policyUrl: camera.policyUrl,
      policyQuote: camera.policyQuote,
      note: camera.note,
    };
    if (!existing) {
      const carried = manualPositionByName.get(camera.name);
      if (carried) result.keptManualPositions++;
      await transaction.resortLiveCamera.create({
        data: {
          skiResortId: write.resortId,
          ...content,
          ...(carried
            ? {
                lat: carried.lat,
                lng: carried.lng,
                heading: carried.heading,
                positionSource: "manual",
              }
            : sourcePosition),
          sortOrder,
          editorKind: "skill",
          editorId: write.editorId,
          checkedAt,
        },
      });
      result.created++;
      continue;
    }
    if (existing.editorKind !== "skill") {
      result.keptHumanEdits++;
      continue;
    }
    const keepsManual = existing.positionSource === "manual";
    if (keepsManual) result.keptManualPositions++;
    const position = keepsManual
      ? {
          lat: existing.lat,
          lng: existing.lng,
          heading: existing.heading,
          positionSource: existing.positionSource,
        }
      : sourcePosition;
    const changed =
      contentDiffers(existing, content) ||
      existing.lat !== position.lat ||
      existing.lng !== position.lng ||
      existing.heading !== position.heading;
    if (!changed) {
      // 中身が同じ行は更新日時を動かさない（更新日時は「実際に変わった日」）
      await transaction.$executeRaw`
        UPDATE "resort_live_cameras"
        SET "sortOrder" = ${sortOrder}, "checkedAt" = ${checkedAt}
        WHERE "id" = ${existing.id}`;
      result.unchanged++;
      continue;
    }
    await transaction.resortLiveCamera.update({
      where: { id: existing.id },
      data: {
        ...content,
        ...position,
        sortOrder,
        editorId: write.editorId,
        checkedAt,
      },
    });
    result.updated++;
  }
  return result;
}

/**
 * 調査スキルの結果で、1スキー場分のカメラを入れ替える。
 * 人が直した行（editorKind = admin）と、人が置いた位置・向き（positionSource = manual）は変えない。
 */
export async function replaceLiveCamerasDirect(
  input: LiveCameraReplace,
): Promise<LiveCameraReplaceResult> {
  const write = liveCameraReplaceSchema.parse(input);
  await assertResortExists(write.resortId);
  return serializable(transaction => replaceInTransaction(transaction, write));
}

async function saveByAdminInTransaction(
  transaction: Prisma.TransactionClient,
  write: LiveCameraAdminSave,
): Promise<LiveCameraAdminSaveResult> {
  const current = await transaction.resortLiveCamera.findMany({
    where: { skiResortId: write.resortId },
  });
  const currentById = new Map(current.map(row => [row.id, row]));
  const expected = new Map<string, string>();
  for (const camera of write.cameras)
    if (camera.id && camera.expectedUpdatedAt)
      expected.set(camera.id, camera.expectedUpdatedAt);
  for (const camera of write.deleted)
    expected.set(camera.id, camera.expectedUpdatedAt);
  // 画面が読んだ後に増えた行・変わった行・消えた行があれば、上書きせずに止める
  if (
    current.length !== expected.size ||
    [...expected].some(
      ([id, updatedAt]) =>
        currentById.get(id)?.updatedAt.getTime() !==
        new Date(updatedAt).getTime(),
    )
  )
    return { status: "conflict" };

  if (write.deleted.length > 0)
    await transaction.resortLiveCamera.deleteMany({
      where: { id: { in: write.deleted.map(camera => camera.id) } },
    });

  for (const [sortOrder, camera] of write.cameras.entries()) {
    const content = {
      name: camera.name,
      kind: camera.kind,
      url: camera.url,
      pageUrl: camera.pageUrl,
      embedPolicy: camera.embedPolicy,
      policyUrl: camera.policyUrl,
      policyQuote: camera.policyQuote,
      note: camera.note,
    };
    const hasPosition = camera.lat !== null && camera.lng !== null;
    const existing = camera.id ? currentById.get(camera.id) : undefined;
    if (!existing) {
      await transaction.resortLiveCamera.create({
        data: {
          skiResortId: write.resortId,
          ...content,
          lat: camera.lat,
          lng: camera.lng,
          heading: camera.heading,
          positionSource: hasPosition ? "manual" : null,
          isPublished: camera.isPublished,
          sortOrder,
          editorKind: "admin",
          editorId: write.editorId,
        },
      });
      continue;
    }
    const contentChanged =
      contentDiffers(existing, content) ||
      existing.isPublished !== camera.isPublished;
    const positionChanged =
      existing.lat !== camera.lat ||
      existing.lng !== camera.lng ||
      existing.heading !== camera.heading;
    if (!contentChanged && !positionChanged) {
      if (existing.sortOrder !== sortOrder)
        await transaction.$executeRaw`
          UPDATE "resort_live_cameras" SET "sortOrder" = ${sortOrder}
          WHERE "id" = ${existing.id}`;
      continue;
    }
    await transaction.resortLiveCamera.update({
      where: { id: existing.id },
      data: {
        ...content,
        lat: camera.lat,
        lng: camera.lng,
        heading: camera.heading,
        positionSource: positionChanged
          ? hasPosition
            ? "manual"
            : null
          : existing.positionSource,
        isPublished: camera.isPublished,
        sortOrder,
        // 位置・向きを置いただけなら自動更新の行のまま。中身を直したら人の行にして、調査で上書きしない
        ...(contentChanged
          ? { editorKind: "admin", editorId: write.editorId }
          : {}),
      },
    });
  }

  const rows = await transaction.resortLiveCamera.findMany({
    where: { skiResortId: write.resortId },
    orderBy: listOrder,
  });
  return { status: "saved", cameras: rows.map(toCamera) };
}

/** 管理画面からの、1スキー場分の保存（追加・変更・削除・並び替え） */
export async function saveLiveCamerasByAdminDirect(
  input: LiveCameraAdminSave,
): Promise<LiveCameraAdminSaveResult> {
  const write = liveCameraAdminSaveSchema.parse(input);
  try {
    await assertResortExists(write.resortId);
  } catch (error) {
    if (error instanceof UnknownLiveCameraResortError)
      return { status: "unknown_resort" };
    throw error;
  }
  return serializable(transaction =>
    saveByAdminInTransaction(transaction, write),
  );
}

/**
 * 点検スキルの結果を書く。中身（名前・URL など）と人の「掲載」には触れず、更新日時も動かさない。
 * - ok: 外していれば戻し、最後に見られた日時を進める
 * - gone: 画面から外す（外した日時は、外し始めた日のまま）
 * - idle・unverified: 外すかどうかは前の状態のまま。結果と理由だけ残す
 */
export async function applyLiveCameraHealthDirect(
  input: LiveCameraHealthWrite,
): Promise<LiveCameraHealthResult> {
  const write = liveCameraHealthWriteSchema.parse(input);
  const checkedAt = new Date(write.checkedAt);
  return serializable(async transaction => {
    const rows = await transaction.resortLiveCamera.findMany({
      where: { id: { in: write.results.map(result => result.id) } },
      select: { id: true, hiddenAt: true },
    });
    const hiddenById = new Map(rows.map(row => [row.id, row.hiddenAt]));
    const result: LiveCameraHealthResult = {
      hidden: 0,
      restored: 0,
      stillHidden: 0,
      recorded: 0,
      unknownIds: [],
    };
    for (const { id, status, reason } of write.results) {
      if (!hiddenById.has(id)) {
        result.unknownIds.push(id);
        continue;
      }
      const hiddenAt = hiddenById.get(id) ?? null;
      if (status === "ok") {
        if (hiddenAt) result.restored++;
        else result.recorded++;
        await transaction.$executeRaw`
          UPDATE "resort_live_cameras"
          SET "healthStatus" = ${status}, "healthReason" = ${reason},
              "healthCheckedAt" = ${checkedAt}, "lastSeenAt" = ${checkedAt},
              "hiddenAt" = NULL
          WHERE "id" = ${id}`;
      } else if (status === "gone") {
        if (hiddenAt) result.stillHidden++;
        else result.hidden++;
        await transaction.$executeRaw`
          UPDATE "resort_live_cameras"
          SET "healthStatus" = ${status}, "healthReason" = ${reason},
              "healthCheckedAt" = ${checkedAt},
              "hiddenAt" = COALESCE("hiddenAt", ${checkedAt})
          WHERE "id" = ${id}`;
      } else {
        result.recorded++;
        await transaction.$executeRaw`
          UPDATE "resort_live_cameras"
          SET "healthStatus" = ${status}, "healthReason" = ${reason},
              "healthCheckedAt" = ${checkedAt}
          WHERE "id" = ${id}`;
      }
    }
    return result;
  });
}
