// 調査したライブカメラの収集ファイルを、データAPI経由で resort_live_cameras へ反映する。
// 既定は差分の確認だけ。--apply を付けたときだけ書き込む。
//   mise run live-cameras:publish -- <resortId...> [--check | --apply] [--api <baseUrl>]
import { promises as fs } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import {
  liveCameraSurveyFileSchema,
  surveyFileToReplace,
} from "../src/features/live-cameras/surveyFile";
import { normalizeInternalDataApiBaseUrl } from "../src/lib/internalDataApiBaseUrl";
import { fetchBoundedResponse } from "../src/server/boundedResponse";
import {
  type LiveCameraReplace,
  liveCameraListResponseSchema,
  liveCameraReplaceResponseSchema,
} from "../src/server/live-cameras/contract";

dotenv.config({ path: ".env.local", quiet: true });
dotenv.config({ path: ".env", quiet: true });

const USAGE =
  "Usage: mise run live-cameras:publish -- <resortId...> [--check | --apply] [--api <baseUrl>]";
const API_PATH = "/api/admin/live-cameras";
export const LIVE_CAMERA_FILES_DIR = "src/private/data/live-cameras";

async function readTarget(
  resortId: string,
): Promise<{ write: LiveCameraReplace | null; summary: string }> {
  const file = liveCameraSurveyFileSchema.parse(
    JSON.parse(
      await fs.readFile(
        path.join(LIVE_CAMERA_FILES_DIR, `${resortId}.json`),
        "utf8",
      ),
    ),
  );
  if (file.resortId !== resortId)
    throw new Error(`resortId がファイル名と違います: ${file.resortId}`);
  const count = (policy: string) =>
    file.cameras.filter(camera => camera.embedPolicy === policy).length;
  return {
    write: surveyFileToReplace(file),
    summary:
      file.status === "found"
        ? `${file.cameras.length}台（埋め込み ${count("allowed")}・規約で禁止 ${count("prohibited")}・埋め込めない ${count("unavailable")}・座標あり ${file.cameras.filter(camera => camera.lat !== undefined).length}）`
        : file.status === "none"
          ? "カメラなし"
          : "未確認（反映しない）",
  };
}

const issueText = (error: unknown) =>
  error instanceof Error && "issues" in error && Array.isArray(error.issues)
    ? (error.issues as { path: (string | number)[]; message: string }[])
        .map(issue => `  ${issue.path.join(".")}: ${issue.message}`)
        .join("\n")
    : error instanceof Error
      ? error.message
      : String(error);

async function main() {
  const resortIds: string[] = [];
  let apply = false;
  // --check はファイルの形式だけを見る（APIに繋がない）
  let checkOnly = false;
  let api = process.env.API_BASE_URL?.trim() ?? "";
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") continue;
    if (arg === "--apply") apply = true;
    else if (arg === "--check") checkOnly = true;
    else if (arg === "--api" && args[i + 1]) api = args[++i];
    else if (!arg.startsWith("--")) resortIds.push(arg);
    else throw new Error(USAGE);
  }
  if (resortIds.length === 0) throw new Error(USAGE);

  if (checkOnly) {
    let invalid = false;
    for (const resortId of resortIds) {
      try {
        const { summary } = await readTarget(resortId);
        console.log(`${resortId}: 形式OK ${summary}`);
      } catch (error) {
        invalid = true;
        console.error(`${resortId}: 形式エラー\n${issueText(error)}`);
      }
    }
    if (invalid) process.exitCode = 1;
    return;
  }

  const baseUrl = normalizeInternalDataApiBaseUrl(api);
  const token = process.env.API_BEARER_TOKEN?.trim();
  if (!token)
    throw new Error("API_BEARER_TOKENを.env.localに設定してください。");
  const request = async (suffix: string, init: RequestInit = {}) => {
    const response = await fetchBoundedResponse(
      `${baseUrl}${API_PATH}${suffix}`,
      {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
      },
      { timeoutMs: 60_000 },
    );
    if (response.ok) return response.json();
    const body = await response.json().catch(() => null);
    const message = typeof body?.detail === "string" ? `\n${body.detail}` : "";
    throw new Error(
      response.status === 404
        ? `${baseUrl} にライブカメラのAPIがまだありません（デプロイ前）。`
        : `APIがHTTP ${response.status}を返しました。${message}`,
    );
  };

  let failed = false;
  for (const resortId of resortIds) {
    try {
      const { write, summary } = await readTarget(resortId);
      if (!write) {
        console.log(`${resortId}: ${summary}`);
        continue;
      }
      const current = liveCameraListResponseSchema.parse(
        await request(`?${new URLSearchParams({ resortIds: resortId })}`),
      ).cameras;
      const currentByUrl = new Map(current.map(camera => [camera.url, camera]));
      const nextUrls = new Set(write.cameras.map(camera => camera.url));
      const added = write.cameras.filter(
        camera => !currentByUrl.has(camera.url),
      );
      const removed = current.filter(
        camera => camera.editorKind === "skill" && !nextUrls.has(camera.url),
      );
      const human = current.filter(camera => camera.editorKind !== "skill");
      console.log(
        `${resortId}: ${summary} ／ 今 ${current.length}台（追加 ${added.length}・削除 ${removed.length}・人が直した行 ${human.length}・人が置いた位置 ${current.filter(camera => camera.positionSource === "manual").length}）`,
      );
      for (const camera of added)
        console.log(`  + ${camera.name} [${camera.kind}] ${camera.url}`);
      for (const camera of removed)
        console.log(
          `  - ${camera.name} [${camera.kind}] ${camera.url}${camera.positionSource === "manual" ? "（人が置いた位置あり。同じ地点名の新しいカメラへ引き継ぐ）" : ""}`,
        );
      if (!apply) continue;
      const { result } = liveCameraReplaceResponseSchema.parse(
        await request("", { method: "PUT", body: JSON.stringify(write) }),
      );
      console.log(`  反映しました: ${JSON.stringify(result)}`);
    } catch (error) {
      failed = true;
      console.error(`${resortId}: 失敗\n${issueText(error)}`);
    }
  }
  if (!apply) console.log("確認だけです。反映するには --apply を付けます。");
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename)
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
