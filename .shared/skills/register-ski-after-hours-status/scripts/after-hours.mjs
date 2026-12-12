// 営業時間が終わると公式がコース・リフトを「運休」「閉鎖中」へ戻すスキー場を、
// 本番の実行記録から見つけて台帳と突き合わせる。読むだけで、本番へも台帳へも書かない。
// リポジトリのルートで実行する。使い方は SKILL.md。
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  apiGet,
  listArg,
  loadResorts,
  mapLimit,
  readJson,
  runCli,
  runDir,
  writeJson,
  writeText,
} from "../../maintain-ski-data-weekly/scripts/lib.mjs";

export const LEDGER = "src/private/data/resorts-temporary/latest_status_after_hours.json";
const KINDS = [
  ["COURSES", "courses"],
  ["LIFTS", "lifts"],
];

const symbol = status => {
  const s = String(status ?? "").trim();
  if (/^[○〇◯]/u.test(s)) return "o";
  if (s.startsWith("△")) return "t";
  if (/^[×✕✖]/u.test(s)) return "x";
  return "u";
};
const jst = iso => {
  const d = new Date(Date.parse(iso) + 9 * 3_600_000);
  return { hour: d.getUTCHours(), date: d.toISOString().slice(0, 10), label: d.toISOString().slice(5, 16).replace("T", " ") };
};
/** 朝9時から翌朝9時までを1日として数える（画面の持ち越しと同じ区切り） */
const businessDay = iso => new Date(Date.parse(iso) + 9 * 3_600_000 - 9 * 3_600_000).toISOString().slice(0, 10);
/** 日中 = 9〜14時台、夜 = 18時台〜翌8時台。15〜17時台は営業終了の前後なので数えない */
const slot = hour => (hour >= 9 && hour < 15 ? "day" : hour >= 18 || hour < 9 ? "night" : "edge");

/**
 * o = いま動いている ○、s = 予定の ○（scheduled。運行待ちなど、動かすと決まっているだけ）。
 * 夜に戻すかの判定は o だけで数える（予定の ○ を「夜も動いている」と数えない）。
 */
const counts = data => {
  if (!Array.isArray(data)) return null;
  const c = { o: 0, s: 0, t: 0, x: 0, u: 0, n: 0 };
  for (const item of data) {
    const key = symbol(item?.status);
    c[key === "o" && item?.scheduled === true ? "s" : key]++;
    c.n++;
  }
  return c;
};

/**
 * 実行記録を集める。読んだ回は runs.jsonl に残し、次からは新しい回だけ読む。
 * 直近の回にコースもリフトも無いスキー場は、それより前の回を読まない。
 */
async function collect(dir, { days, ids }) {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "runs.jsonl");
  const cached = new Map(
    existsSync(file)
      ? readFileSync(file, "utf8").split("\n").filter(Boolean).map(line => { const r = JSON.parse(line); return [r.runId, r]; })
      : [],
  );
  const { resorts } = await loadResorts();
  const targets = ids ? resorts.filter(r => ids.includes(r.id)) : resorts;
  const cutoff = Date.now() - days * 24 * 3_600_000;
  const limit = Math.min(100, days * 8 + 4);
  let done = 0;
  return mapLimit(targets, 5, async resort => {
    const out = [];
    try {
      const list = await apiGet(`crawl/runs?resortId=${resort.id}&sourceMode=LIVE&limit=${limit}`);
      const runs = list.runs.filter(run => Date.parse(run.observedAt) > cutoff);
      for (const [index, run] of runs.entries()) {
        let record = cached.get(run.id);
        if (!record) {
          const { run: full } = await apiGet(`crawl/runs?runId=${run.id}&include=categoryData`);
          const cats = Object.fromEntries((full.categories ?? []).map(c => [c.kind, c]));
          record = {
            runId: run.id,
            resortId: resort.id,
            name: resort.name,
            observedAt: run.observedAt,
            outcome: run.outcome,
            courses: counts(cats.COURSES?.data),
            lifts: counts(cats.LIFTS?.data),
          };
          appendFileSync(file, `${JSON.stringify(record)}\n`);
        }
        out.push(record);
        if (index === 0 && !record.courses?.n && !record.lifts?.n) break;
      }
    } catch (error) {
      console.error(`${resort.id}: ${error.message}`);
    }
    if (++done % 50 === 0) console.error(`collected ${done}/${targets.length}`);
    return [resort, out];
  });
}

/**
 * 1種類（コース／リフト）の夜の振る舞い。
 * resets = 日中に ○ があり、夜に ○ が半分以下へ減る日が2日以上
 * keeps  = 日中に ○ があり、夜も ○ が減らない日が2日以上で、減る日が無い
 * mixed  = 減る日と減らない日が混ざる（人が見る）
 * closed = 日中に ○ のある日が無い（営業前・休業中。判定できない）
 * none   = この種類の行が無い
 */
function classifyKind(runs, key) {
  const days = new Map();
  let rows = 0;
  for (const run of runs) {
    const c = run[key];
    if (!c) continue;
    rows += c.n;
    const s = slot(jst(run.observedAt).hour);
    if (s === "edge") continue;
    const day = businessDay(run.observedAt);
    const entry = days.get(day) ?? { day: [], night: [] };
    entry[s].push(c.o);
    days.set(day, entry);
  }
  if (!rows) return { behavior: "none", resetDays: 0, keepDays: 0, detail: [] };
  let resetDays = 0;
  let keepDays = 0;
  let openDays = 0;
  const detail = [];
  for (const [day, { day: dayOpen, night }] of [...days].sort()) {
    if (!dayOpen.length || !night.length) continue;
    const top = Math.max(...dayOpen);
    if (top < 1) continue;
    openDays++;
    const low = Math.min(...night);
    if (low <= top / 2) resetDays++;
    else if (low >= top) keepDays++;
    detail.push(`${day.slice(5)} 日中${top}→夜${low}`);
  }
  const behavior = !openDays
    ? "closed"
    : resetDays >= 2 && keepDays === 0
      ? "resets"
      : keepDays >= 2 && resetDays === 0
        ? "keeps"
        : resetDays + keepDays === 0
          ? "unclear"
          : resetDays && keepDays
            ? "mixed"
            : "unclear";
  return { behavior, resetDays, keepDays, detail };
}

const overall = (courses, lifts) => {
  const b = [courses.behavior, lifts.behavior];
  if (b.includes("resets")) return "resets";
  if (b.includes("mixed")) return "mixed";
  if (b.includes("unclear")) return "unclear";
  if (b.includes("keeps")) return "keeps";
  return "closed";
};

async function check(args) {
  const dir = runDir(args, "after-hours");
  const days = Number(args.days ?? 5);
  const ids = listArg(args.ids);
  const ledger = (await readJson(LEDGER, { resorts: {} })).resorts ?? {};
  const collected = await collect(dir, { days, ids });
  const rows = [];
  for (const [resort, runs] of collected) {
    if (!runs.length) continue;
    const courses = classifyKind(runs, "courses");
    const lifts = classifyKind(runs, "lifts");
    const observed = overall(courses, lifts);
    const registered = ledger[resort.id]?.afterHours ?? null;
    const finding =
      observed === "resets" && registered === "unclear"
        ? "unclear-now-resets"
        : observed === "resets" && registered !== "resets"
          ? "unregistered-resets"
        : observed === "keeps" && registered === "resets"
          ? "registered-but-keeps"
          : (observed === "mixed" || observed === "unclear") && !registered
            ? "needs-review"
            : observed === "keeps" && !registered
              ? "unregistered-keeps"
              : null;
    rows.push({ id: resort.id, name: resort.name, observed, registered, finding, courses, lifts });
  }
  const order = ["unregistered-resets", "registered-but-keeps", "unclear-now-resets", "needs-review", "unregistered-keeps"];
  const findings = rows.filter(r => r.finding).sort((a, b) => order.indexOf(a.finding) - order.indexOf(b.finding) || a.id.localeCompare(b.id));
  await writeJson(path.join(dir, "result.json"), { checkedAt: new Date().toISOString(), days, rows });
  const line = r =>
    `| ${r.name}（${r.id}） | ${r.finding ?? ""} | ${r.registered ?? "未登録"} | コース ${r.courses.behavior}（${r.courses.detail.join("、") || "-"}） | リフト ${r.lifts.behavior}（${r.lifts.detail.join("、") || "-"}） |`;
  const md = [
    `# 営業時間外の状態（直近${days}日）`,
    "",
    `実行記録のあるスキー場 ${rows.length}件: 戻す ${rows.filter(r => r.observed === "resets").length}・戻さない ${rows.filter(r => r.observed === "keeps").length}・混在 ${rows.filter(r => r.observed === "mixed").length}・判定できない ${rows.filter(r => r.observed === "unclear").length}・日中に営業なし ${rows.filter(r => r.observed === "closed").length}`,
    "",
    "## 対応が要るもの",
    "",
    "| スキー場 | 指摘 | 台帳 | コース | リフト |",
    "|---|---|---|---|---|",
    ...findings.map(line),
    "",
    "## 予定の文言",
    "",
    "| スキー場 | 扱い | 文言 | 記録 |",
    "|---|---|---|---|",
    ...Object.entries(ledger)
      .filter(([, e]) => e.scheduled || e.scheduledPending)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, e]) => `| ${id} | ${e.scheduled ? "予定（○＋印）" : "判断待ち（△のまま）"} | ${e.scheduled ?? e.scheduledPending} | ${e.evidence ?? ""} |`),
    "",
    "## 台帳と合っているもの",
    "",
    "| スキー場 | 指摘 | 台帳 | コース | リフト |",
    "|---|---|---|---|---|",
    ...rows.filter(r => !r.finding && r.registered).map(line),
    "",
  ].join("\n");
  await writeText(path.join(dir, "summary.md"), md);
  const tally = {};
  for (const r of findings) tally[r.finding] = (tally[r.finding] ?? 0) + 1;
  console.log(JSON.stringify({ dir, resorts: rows.length, findings: tally }));
}

/** 時間帯ごとに、公式の文言（備考から時刻・数字を除いたもの）と状態の組を数える。 */
async function labels(args) {
  const ids = listArg(args.ids);
  if (!ids) throw new Error("--ids <resortId,...> を指定してください");
  const dir = runDir(args, "after-hours");
  const days = Number(args.days ?? 3);
  const cutoff = Date.now() - days * 24 * 3_600_000;
  const clean = note =>
    String(note ?? "")
      .replace(/\s+/gu, " ")
      .replace(/\d{1,2}[:：]\d{2}/gu, "H:MM")
      .replace(/\d+(\.\d+)?\s*(cm|m|km|℃|%)/gu, "")
      .trim()
      .slice(0, 40);
  const out = [];
  for (const id of ids) {
    const list = await apiGet(`crawl/runs?resortId=${id}&sourceMode=LIVE&limit=${Math.min(100, days * 8 + 4)}`);
    const runs = list.runs.filter(run => Date.parse(run.observedAt) > cutoff).reverse();
    out.push(`## ${id}`, "");
    let previous = "";
    const details = await mapLimit(runs, 4, async run => (await apiGet(`crawl/runs?runId=${run.id}&include=categoryData`)).run);
    for (const run of details) {
      const lines = [];
      for (const [kind, key] of KINDS) {
        const data = run.categories?.find(c => c.kind === kind)?.data;
        if (!Array.isArray(data)) continue;
        const tally = new Map();
        for (const item of data) {
          const label = `${item.status ?? "不明"}${item.scheduled === true ? "(予定)" : ""} ${args.raw ? String(item.note ?? "").replace(/\s+/gu, " ").slice(0, 60) : clean(item.note)}`.trim();
          tally.set(label, [...(tally.get(label) ?? []), item.name]);
        }
        lines.push(
          `  ${key}: ${[...tally].map(([label, names]) => `「${label}」×${names.length}${args.names ? `（${names.join("、")}）` : ""}`).join(" / ")}`,
        );
      }
      const body = lines.join("\n");
      // 前の回と同じなら時刻だけ並べる
      out.push(body === previous ? `- ${jst(run.observedAt).label} 同上` : `- ${jst(run.observedAt).label}\n${body}`);
      previous = body;
    }
    out.push("");
  }
  const file = path.join(dir, `labels-${ids.length === 1 ? ids[0] : "multi"}.md`);
  await writeText(file, `${out.join("\n")}\n`);
  console.log(out.join("\n"));
  console.error(`saved ${file}`);
}

runCli(import.meta.url, { check, labels });
