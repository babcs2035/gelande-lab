// 調べた「営業する期間」のファイルを、データAPI経由で resort_operating_periods へ反映する。
// 既定は差分の確認だけ。--apply を付けたときだけ書き込む。
//   mise run operating-periods:publish -- <resortId...> [--check | --apply] [--overwrite-human] [--api <baseUrl>]
//
// ファイルは src/private/data/operating-periods/<resortId>.json。
//   { "resortId": "rusutsu", "checkedAt": "2026-12-10",
//     "periods": [{ "startDate": "2026-12-12", "endDate": null, "label": null,
//                   "sourceUrl": "https://…", "evidence": "12/12(土)オープン予定" }] }
// periods を空にすると指定を外し、営業情報クローラーの判定へ戻す。
import { promises as fs } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";
import {
  formatOperatingPeriod,
  isOperatingDay,
} from "../src/features/operating-status/model";
import { normalizeInternalDataApiBaseUrl } from "../src/lib/internalDataApiBaseUrl";
import { fetchBoundedResponse } from "../src/server/boundedResponse";
import {
  OPERATING_PERIODS_MAX_PER_RESORT,
  type OperatingPeriodRecord,
  operatingPeriodInputSchema,
  operatingPeriodListResponseSchema,
  operatingPeriodsWriteResultSchema,
} from "../src/server/operating-periods/contract";
import { skiResortIdSchema } from "../src/server/ski-resorts/adminContract";

dotenv.config({ path: ".env.local", quiet: true });
dotenv.config({ path: ".env", quiet: true });

const USAGE =
  "Usage: mise run operating-periods:publish -- <resortId...> [--check | --apply] [--overwrite-human] [--api <baseUrl>]";
const API_PATH = "/api/admin/operating-periods";
export const OPERATING_PERIOD_FILES_DIR = "src/private/data/operating-periods";

export const operatingPeriodSurveyFileSchema = z.object({
  resortId: skiResortIdSchema,
  /** 公式を見た日（YYYY-MM-DD） */
  checkedAt: z.string().refine(isOperatingDay, "日付を確認してください"),
  periods: z
    .array(operatingPeriodInputSchema)
    .max(OPERATING_PERIODS_MAX_PER_RESORT),
});
export type OperatingPeriodSurveyFile = z.infer<
  typeof operatingPeriodSurveyFileSchema
>;

type PeriodKey = Pick<OperatingPeriodRecord, "startDate" | "endDate" | "label">;
const keyOf = (period: PeriodKey) =>
  `${period.startDate ?? ""}|${period.endDate ?? ""}|${period.label ?? ""}`;
const textOf = (period: PeriodKey) =>
  `${formatOperatingPeriod(period)}${period.label ? ` ${period.label}` : ""}（${period.startDate ?? "以前"}〜${period.endDate ?? "未定"}）`;

async function readTarget(resortId: string) {
  const file = operatingPeriodSurveyFileSchema.parse(
    JSON.parse(
      await fs.readFile(
        path.join(OPERATING_PERIOD_FILES_DIR, `${resortId}.json`),
        "utf8",
      ),
    ),
  );
  if (file.resortId !== resortId)
    throw new Error(`resortId がファイル名と違います: ${file.resortId}`);
  return file;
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
  // 人が管理画面で入れた指定があるスキー場も入れ替える
  let overwriteHuman = false;
  let api = process.env.API_BASE_URL?.trim() ?? "";
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") continue;
    if (arg === "--apply") apply = true;
    else if (arg === "--check") checkOnly = true;
    else if (arg === "--overwrite-human") overwriteHuman = true;
    else if (arg === "--api" && args[i + 1]) api = args[++i];
    else if (!arg.startsWith("--")) resortIds.push(arg);
    else throw new Error(USAGE);
  }
  if (resortIds.length === 0) throw new Error(USAGE);

  if (checkOnly) {
    let invalid = false;
    for (const resortId of resortIds) {
      try {
        const file = await readTarget(resortId);
        console.log(
          `${resortId}: 形式OK ${file.periods.length === 0 ? "指定なし" : file.periods.map(textOf).join("、")}`,
        );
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
  const request = async (init: RequestInit = {}) => {
    const response = await fetchBoundedResponse(
      `${baseUrl}${API_PATH}`,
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
        ? `${baseUrl} に営業期間のAPIがまだありません（デプロイ前）。`
        : `APIがHTTP ${response.status}を返しました。${message}`,
    );
  };

  const current = operatingPeriodListResponseSchema.parse(
    await request(),
  ).periods;
  let failed = false;
  for (const resortId of resortIds) {
    try {
      const file = await readTarget(resortId);
      const now = current.filter(period => period.resortId === resortId);
      const nowKeys = new Set(now.map(keyOf));
      const nextKeys = new Set(file.periods.map(keyOf));
      const added = file.periods.filter(period => !nowKeys.has(keyOf(period)));
      const removed = now.filter(period => !nextKeys.has(keyOf(period)));
      const human = now.filter(period => period.editorKind !== "skill");
      const blocked = human.length > 0 && !overwriteHuman;
      console.log(
        `${resortId}: ファイル ${file.periods.length}件 ／ 今 ${now.length}件（追加 ${added.length}・削除 ${removed.length}・人が入れた指定 ${human.length}）${blocked ? " 人の指定があるので入れ替えません（--overwrite-human で入れ替え）" : ""}`,
      );
      for (const period of added) console.log(`  + ${textOf(period)}`);
      for (const period of removed) console.log(`  - ${textOf(period)}`);
      if (!apply || blocked) continue;
      const result = operatingPeriodsWriteResultSchema.parse(
        await request({
          method: "PUT",
          body: JSON.stringify({
            resortId,
            periods: file.periods,
            editorKind: "skill",
            editorId: "publishOperatingPeriods",
            overwriteHuman,
          }),
        }),
      );
      console.log(
        result.status === "saved"
          ? `  反映しました: ${result.periods.length}件`
          : "  人の指定があるので入れ替えませんでした",
      );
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
