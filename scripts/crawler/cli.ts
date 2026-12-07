/** Dedicated crawler host scheduler, runner, and persistent run status CLI. */
import { type ChildProcess, spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import cron from "node-cron";
import { redactSensitiveText } from "@/private/scripts/crawl_latest/shared/diagnostics";

const TIME_ZONE = "Asia/Tokyo";
const LATEST_SCHEDULE = "0 */3 * * *";
const DAILY_SCHEDULE = "30 3 * * *";
const LOCK_BUSY_EXIT_CODE = 75;
const TERMINATION_GRACE_MS = 20_000;
const DRAIN_TIMEOUT_MS = 3 * 60 * 60 * 1_000;
const DRAIN_POLL_MS = 5_000;
const HALF_HOUR_MS = 30 * 60 * 1_000;
const HOURS_25_MS = 25 * 60 * 60 * 1_000;
const STATUS_GRACE_MS = 5 * 60 * 1_000;
const JOBS = [
  "crawl-latest",
  "lift-ticket-source-check",
  "yukimaji",
  "tour-links",
  "ski-areas",
  "gelendes",
  "weathers",
  "forecasts",
  "snow-depths",
  "snow-falls",
  "latest-reports",
  "amedas",
  "pass-programs",
  "weekly",
  "all",
] as const;
type Job = (typeof JOBS)[number];
type RunStatus = "RUNNING" | "SUCCESS" | "FAILED" | "INTERRUPTED";
type RunRecord = {
  job: Job;
  slot: string;
  status: RunStatus;
  startedAt: string;
  finishedAt?: string;
  pid: number;
  exitCode?: number | null;
  reportPath?: string;
  error?: string;
};

const runtimeRoot = path.resolve(
  process.env.CRAWLER_RUNTIME_ROOT ||
    path.join(
      process.env.CRAWLER_ARTIFACT_ROOT || "src/private/data/resorts-temporary",
      "crawler-runtime",
    ),
);
const recordsRoot = path.join(runtimeRoot, "runs");
const locksRoot = path.join(runtimeRoot, "locks");
const reportsRoot = path.join(runtimeRoot, "reports");
const pausePath = path.join(runtimeRoot, "paused");
const activationPath = path.join(runtimeRoot, "activated-at");
const batchScript = path.resolve(
  process.cwd(),
  "scripts/runCrawlLatestBatch.ts",
);
const activeChildren = new Set<ChildProcess>();
let stopping = false;

const isJob = (value: string): value is Job =>
  (JOBS as readonly string[]).includes(value);

const isoSlot = (value: string | undefined): string => {
  if (!value) return new Date().toISOString();
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error(`実行枠には ISO 8601 日時を指定してください: ${value}`);
  }
  return date.toISOString();
};

const slotFileName = (slot: string): string =>
  `${slot.replaceAll(":", "-")}.json`;

const recordPath = (job: Job, slot: string): string =>
  path.join(recordsRoot, job, slotFileName(slot));

const saveRecord = async (record: RunRecord): Promise<void> => {
  const target = recordPath(record.job, record.slot);
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  const temporary = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(record, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  await fs.rename(temporary, target);
};

/** 保存済みの枠を読み，成功した枠の再実行を避ける． */
async function readRecord(job: Job, slot: string): Promise<RunRecord | null> {
  try {
    return JSON.parse(
      await fs.readFile(recordPath(job, slot), "utf8"),
    ) as RunRecord;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return null;
    throw error;
  }
}

const signalProcessTree = (
  child: ChildProcess,
  signal: NodeJS.Signals,
): void => {
  if (process.platform !== "win32" && child.pid) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ESRCH") {
        return;
      }
    }
  }
  child.kill(signal);
};

const spawnAndWait = (
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<number | null> =>
  new Promise(resolve => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      detached: process.platform !== "win32",
      env,
      stdio: "inherit",
    });
    activeChildren.add(child);
    let settled = false;
    const finish = (code: number | null): void => {
      if (settled) return;
      settled = true;
      activeChildren.delete(child);
      resolve(code);
    };
    child.once("error", error => {
      console.error(`子プロセスを起動できませんでした: ${error.message}`);
      finish(null);
    });
    child.once("close", code => finish(code));
  });

const reportPathFor = (job: Job, slot: string): string =>
  path.join(reportsRoot, job, slotFileName(slot));

const isPaused = async (): Promise<boolean> => {
  try {
    await fs.access(pausePath);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
};

/** 最初の有効化以降の枠だけを欠落監視の対象にする． */
async function recordActivation(): Promise<void> {
  await fs.mkdir(runtimeRoot, { recursive: true, mode: 0o700 });
  try {
    await fs.writeFile(activationPath, `${new Date().toISOString()}\n`, {
      flag: "wx",
      mode: 0o600,
    });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST"))
      throw error;
  }
}

/** 一度も定期実行を有効化していなければ null を返す． */
async function readActivation(): Promise<number | null> {
  try {
    const timestamp = Date.parse(
      (await fs.readFile(activationPath, "utf8")).trim(),
    );
    if (!Number.isFinite(timestamp))
      throw new Error("定期実行の有効化日時が不正である．");
    return timestamp;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return null;
    throw error;
  }
}

const executeJob = async (
  job: Job,
  args: string[],
  slot: string,
  startedAt: string,
): Promise<number | null> => {
  if (job === "crawl-latest") {
    if (
      args.some(
        arg =>
          arg === "--local-files" || arg === "--report" || arg === "--list",
      )
    ) {
      throw new Error("このクローラージョブで指定できない引数です．");
    }
    const reportPath = reportPathFor(job, slot);
    await fs.mkdir(path.dirname(reportPath), { recursive: true, mode: 0o700 });
    return spawnAndWait(process.execPath, [
      "--import",
      "tsx",
      batchScript,
      "--remote-api",
      "--report",
      reportPath,
      ...args,
    ]);
  }

  const remoteJobs = await import("./remoteJobs.ts");
  await remoteJobs.runRemoteCrawlerJob(job, args, { slot, startedAt });
  return 0;
};

const runWorker = async (
  job: Job,
  slot: string,
  args: string[],
  whilePaused: boolean,
): Promise<number> => {
  if (!whilePaused && (await isPaused())) {
    console.warn(`配備のため実行を開始しません: ${job}`);
    return LOCK_BUSY_EXIT_CODE;
  }
  const previous = await readRecord(job, slot);
  if (previous?.status === "SUCCESS") {
    console.log(`成功済みのため実行を省略しました． ${job} / ${slot}`);
    return 0;
  }
  const startedAt = new Date().toISOString();
  const record: RunRecord = {
    job,
    slot,
    status: "RUNNING",
    startedAt,
    pid: process.pid,
    ...(job === "crawl-latest" ? { reportPath: reportPathFor(job, slot) } : {}),
  };
  await saveRecord(record);
  console.log(`開始: ${job} / ${slot}`);
  try {
    const exitCode = await executeJob(job, args, slot, startedAt);
    record.status = stopping
      ? "INTERRUPTED"
      : exitCode === 0
        ? "SUCCESS"
        : "FAILED";
    record.exitCode = exitCode;
    record.finishedAt = new Date().toISOString();
    await saveRecord(record);
    console.log(`終了: ${job} / ${record.status} (exit ${exitCode})`);
    return record.status === "SUCCESS" ? 0 : 1;
  } catch (error) {
    record.status = stopping ? "INTERRUPTED" : "FAILED";
    record.exitCode = null;
    record.finishedAt = new Date().toISOString();
    record.error = redactSensitiveText(
      error instanceof Error ? error.message : String(error),
    );
    await saveRecord(record);
    console.error(`失敗: ${job}: ${record.error}`);
    return 1;
  }
};

const runLocked = async (
  job: Job,
  slot: string,
  args: string[],
  whilePaused = false,
): Promise<number> => {
  if (!whilePaused && (await isPaused())) {
    console.warn(`配備のため実行を開始しません: ${job}`);
    return LOCK_BUSY_EXIT_CODE;
  }
  await fs.mkdir(locksRoot, { recursive: true, mode: 0o700 });
  const lockPath = path.join(locksRoot, `${job}.lock`);
  const childArgs = [
    "-n",
    "--no-fork",
    "-E",
    String(LOCK_BUSY_EXIT_CODE),
    lockPath,
    process.execPath,
    "--import",
    "tsx",
    path.resolve("scripts/crawler/cli.ts"),
    "worker",
    job,
    "--slot",
    slot,
    ...(whilePaused ? ["--while-paused"] : []),
    "--",
    ...args,
  ];
  const status = await spawnAndWait("flock", childArgs);
  if (status === LOCK_BUSY_EXIT_CODE) {
    console.warn(`実行中のため開始を省略しました: ${job}`);
    return LOCK_BUSY_EXIT_CODE;
  }
  return status ?? 1;
};

const listRecords = async (): Promise<RunRecord[]> => {
  const result: RunRecord[] = [];
  for (const job of JOBS) {
    const directory = path.join(recordsRoot, job);
    let names: string[];
    try {
      names = await fs.readdir(directory);
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        continue;
      }
      throw error;
    }
    for (const name of names.filter(name => name.endsWith(".json"))) {
      try {
        result.push(
          JSON.parse(
            await fs.readFile(path.join(directory, name), "utf8"),
          ) as RunRecord,
        );
      } catch (error) {
        console.error(
          `状態ファイルを読めません: ${path.join(directory, name)}`,
        );
        throw error;
      }
    }
  }
  return result.sort((left, right) =>
    right.startedAt.localeCompare(left.startedAt),
  );
};

const scheduledSlotsSince = (
  since: Date,
  until: Date,
): Array<{
  job: Job;
  slot: string;
}> => {
  const due: Array<{ job: Job; slot: string }> = [];
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const fields = (date: Date): Record<string, string> =>
    Object.fromEntries(
      formatter
        .formatToParts(date)
        .filter(part => part.type !== "literal")
        .map(part => [part.type, part.value]),
    );

  for (
    let time = Math.ceil(since.getTime() / HALF_HOUR_MS) * HALF_HOUR_MS;
    time <= until.getTime();
    time += HALF_HOUR_MS
  ) {
    const date = new Date(time);
    const local = fields(date);
    const hour = Number(local.hour);
    const isLatestSlot = local.minute === "00" && hour % 3 === 0;
    const isDailySlot = local.minute === "30" && hour === 3;
    if (isLatestSlot)
      due.push({ job: "crawl-latest", slot: date.toISOString() });
    if (isDailySlot) {
      for (const job of [
        "lift-ticket-source-check",
        "yukimaji",
        "tour-links",
      ] as const) {
        due.push({ job, slot: date.toISOString() });
      }
    }
  }
  return due;
};

const showStatus = async (): Promise<void> => {
  const activation = await readActivation();
  console.log(
    `scheduler=${(await isPaused()) ? "PAUSED" : activation == null ? "NOT_STARTED" : "ACTIVE"}`,
  );
  const records = await listRecords();
  const present = new Set(
    records.map(record => `${record.job}\t${record.slot}`),
  );
  for (const record of records) {
    if (record.status === "RUNNING") {
      try {
        process.kill(record.pid, 0);
      } catch (error) {
        if (
          error instanceof Error &&
          "code" in error &&
          error.code === "ESRCH"
        ) {
          record.status = "INTERRUPTED";
          record.finishedAt = new Date().toISOString();
          record.error = "状態確認時に実行プロセスが存在しませんでした。";
        } else {
          throw error;
        }
      }
    }
    console.log(
      `${record.job}\t${record.slot}\t${record.status}\t` +
        `${record.startedAt}\t${record.finishedAt ?? ""}`,
    );
  }
  const due =
    activation === null
      ? []
      : scheduledSlotsSince(
          new Date(Math.max(Date.now() - HOURS_25_MS, activation)),
          new Date(Date.now() - STATUS_GRACE_MS),
        );
  for (const slot of due) {
    if (!present.has(`${slot.job}\t${slot.slot}`)) {
      console.log(`${slot.job}\t${slot.slot}\tMISSED\t\t`);
    }
  }
  if (records.length === 0 && due.length === 0) {
    console.log("実行記録はありません。");
  }
};

const pauseJobs = async (): Promise<void> => {
  await fs.mkdir(runtimeRoot, { recursive: true, mode: 0o700 });
  await fs.writeFile(pausePath, `${new Date().toISOString()}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  console.log("新しいクローラージョブを停止しました。");
};

const hasActiveLocks = async (): Promise<boolean> => {
  await fs.mkdir(locksRoot, { recursive: true, mode: 0o700 });
  for (const job of JOBS) {
    if (job === "all") continue;
    const result = await spawnAndWait("flock", [
      "-n",
      "-E",
      String(LOCK_BUSY_EXIT_CODE),
      path.join(locksRoot, `${job}.lock`),
      "true",
    ]);
    if (result === LOCK_BUSY_EXIT_CODE) return true;
    if (result !== 0) throw new Error(`flockで状態を確認できません: ${job}`);
  }
  return false;
};

const drainJobs = async (): Promise<void> => {
  await pauseJobs();
  const deadline = Date.now() + DRAIN_TIMEOUT_MS;
  while (await hasActiveLocks()) {
    if (Date.now() >= deadline) {
      throw new Error("実行中のジョブが時間内に終了しませんでした。");
    }
    await new Promise(resolve => setTimeout(resolve, DRAIN_POLL_MS));
  }
  console.log("実行中のクローラージョブはありません。");
};

const resumeJobs = async (): Promise<void> => {
  await recordActivation();
  try {
    await fs.unlink(pausePath);
  } catch (error) {
    if (
      !(error instanceof Error && "code" in error && error.code === "ENOENT")
    ) {
      throw error;
    }
  }
  console.log("クローラージョブを再開しました。");
};

const runScheduled = async (job: Job, due: Date): Promise<void> => {
  try {
    const code = await runLocked(job, due.toISOString(), []);
    if (code !== 0)
      console.error(`定期実行を完了できませんでした． ${job} (${code})`);
  } catch (error) {
    console.error(`定期実行を開始できませんでした． ${job}`, error);
  }
};

const runAll = async (slot: string, args: string[]): Promise<number> => {
  const sequence: Job[] = [
    "ski-areas",
    "gelendes",
    "weathers",
    "forecasts",
    "snow-depths",
    "snow-falls",
    "latest-reports",
    "yukimaji",
    "amedas",
  ];
  for (const job of sequence) {
    const code = await runLocked(job, slot, args);
    if (code !== 0) return code;
  }
  return 0;
};

const startSchedule = async (): Promise<void> => {
  if (
    process.env.CRAWLER_START_PAUSED === "true" &&
    (await readActivation()) === null
  )
    await pauseJobs();
  if (!(await isPaused())) await recordActivation();
  const tasks = [
    cron.schedule(
      LATEST_SCHEDULE,
      context => runScheduled("crawl-latest", context.date),
      {
        name: "crawl-latest",
        noOverlap: true,
        timezone: TIME_ZONE,
      },
    ),
    ...(["lift-ticket-source-check", "yukimaji", "tour-links"] as const).map(
      job =>
        cron.schedule(
          DAILY_SCHEDULE,
          context => runScheduled(job, context.date),
          {
            name: job,
            noOverlap: true,
            timezone: TIME_ZONE,
          },
        ),
    ),
  ];
  const nextRuns = tasks
    .map(
      task => `${task.name}: ${task.getNextRun()?.toISOString() ?? "unknown"}`,
    )
    .join("\n");
  console.log(`スケジューラーを開始しました (${TIME_ZONE})。\n${nextRuns}`);

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal}を受信しました。新しい定期実行を停止します。`);
    for (const task of tasks) task.stop();
    if (activeChildren.size === 0) return;
    const children = [...activeChildren];
    for (const child of children) signalProcessTree(child, "SIGTERM");
    const timer = setTimeout(() => {
      for (const child of children) {
        if (activeChildren.has(child)) signalProcessTree(child, "SIGKILL");
      }
    }, TERMINATION_GRACE_MS);
    timer.unref();
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
};

const installRunSignalHandlers = (): void => {
  const handleSignal = (signal: NodeJS.Signals): void => {
    stopping = true;
    if (activeChildren.size === 0) return;
    const children = [...activeChildren];
    for (const child of children) signalProcessTree(child, signal);
    const timer = setTimeout(() => {
      for (const child of children) {
        if (activeChildren.has(child)) signalProcessTree(child, "SIGKILL");
      }
    }, TERMINATION_GRACE_MS);
    timer.unref();
  };
  process.once("SIGINT", () => handleSignal("SIGINT"));
  process.once("SIGTERM", () => handleSignal("SIGTERM"));
};

const main = async (): Promise<void> => {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "--help" || command === "-h" || !command) {
    console.log(
      "使い方: node --import tsx scripts/crawler/cli.ts schedule | status | run <job> [--slot <ISO>] [-- <arguments>]",
    );
    return;
  }
  if (command === "schedule") {
    await startSchedule();
    return;
  }
  if (command === "status") {
    await showStatus();
    return;
  }
  if (command === "activated") {
    process.exitCode = (await readActivation()) === null ? 1 : 0;
    return;
  }
  if (command === "check") {
    const { checkCrawlerApi } = await import("./remoteJobs.ts");
    await checkCrawlerApi();
    return;
  }
  if (command === "pause") {
    await pauseJobs();
    return;
  }
  if (command === "drain") {
    await drainJobs();
    return;
  }
  if (command === "resume") {
    await resumeJobs();
    return;
  }
  if (command === "run" || command === "worker") {
    installRunSignalHandlers();
    const [jobName, ...jobArgs] = rest;
    if (!jobName || !isJob(jobName)) {
      throw new Error(`ジョブ名が不正です: ${jobName ?? ""}`);
    }
    let slotValue: string | undefined;
    let whilePaused = false;
    const args: string[] = [];
    let passthrough = false;
    for (let index = 0; index < jobArgs.length; index += 1) {
      const argument = jobArgs[index];
      if (passthrough) {
        args.push(argument ?? "");
      } else if (argument === "--") {
        passthrough = true;
      } else if (argument === "--slot") {
        slotValue = jobArgs[index + 1];
        if (!slotValue) throw new Error("--slotには ISO 8601 日時が必要です。");
        index += 1;
      } else if (argument === "--while-paused") {
        whilePaused = true;
      } else {
        throw new Error(`不明な引数です: ${argument ?? ""}`);
      }
    }
    const slot = isoSlot(slotValue);
    if (slot > new Date().toISOString())
      throw new Error("未来の実行枠は指定できない．");
    if (whilePaused && jobName === "all")
      throw new Error("停止中は個別ジョブを指定する．");
    const exitCode =
      jobName === "all"
        ? await runAll(slot, args)
        : command === "worker"
          ? await runWorker(jobName, slot, args, whilePaused)
          : await runLocked(jobName, slot, args, whilePaused);
    process.exitCode = exitCode;
    return;
  }
  throw new Error(
    "使い方: node --import tsx scripts/crawler/cli.ts schedule | status | run <job> [--slot <ISO>] [-- <arguments>]",
  );
};

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
