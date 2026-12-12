// コメントとお知らせの調査・検査の道具。リポジトリのルートで、tsx を付けて実行する。
//   node --import tsx .claude/skills/update-ski-crawler-comment-news/scripts/comment-news.mjs <command>
//
//   status                            全スキー場の進み具合と、次に調べるスキー場
//   prepare --ids a,b --run <dir>     調査の材料を <dir>/brief/<id>.json に、編集前のクローラーを <dir>/before/<id>.ts に置く
//           --next <n>                未着手の先頭 n 件を選ぶ（クローラーのあるスキー場が先）
//   probe --url <url> [--selector css] [--filter 語,語] [--feed <url>]   お知らせの場所を試し読みする
//   probe --notice --url <url> --selector css                            コメントの場所を試し読みする
//   check --ids a,b [--run <dir>] [--crawl]   調査ファイルの形、各場所の試し読み、クローラーとの一致、
//                                             触ってよい範囲（--run）、実際の実行結果（--crawl）を確かめる
// 読み取りは、クローラーと同じ共通部品（crawl_latest/shared/notices.ts）を使う。
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import dotenv from "dotenv";
import { chromium } from "playwright";

if (!existsSync("package.json") || !existsSync("src/private")) {
  throw new Error("リポジトリのルート（rusutsu）で実行してください");
}
// APIの接続先は process.env に入れない。入れると、試し読みで使う共通部品が
// 「本番へ保存する実行」とみなして、終了時に実行記録を本番APIへ送ろうとする。
const apiEnv = {};
for (const file of [".env", ".env.local"]) {
  if (existsSync(file)) Object.assign(apiEnv, dotenv.parse(readFileSync(file)));
}
// 空文字にしておく（消すだけだと、共通部品の先で dotenv が読み直す）。runCrawlLatestBatch の --local-files と同じ。
process.env.API_BASE_URL = "";
process.env.API_BEARER_TOKEN = "";

const FILES_DIR = "src/private/data/comment-news";
const CRAWLER_DIR = "src/private/scripts/crawl_latest/resorts";
const SHARED = "src/private/scripts/crawl_latest/shared/notices.ts";
const DAY_MS = 86_400_000;
/** これより古い項目しか無い一覧は、更新が止まっているとみなす */
const STALE_DAYS = 400;
const COMMENT_KINDS = new Set(["daily", "notice", "overall"]);
const NEWS_KINDS = new Set(["list", "block", "external"]);
const OPERATION_WORDS = /営業|オープン|クローズ|開場|開業|開設|休業|休止|運休|リフト|積雪|滑走|終了|延期|ゲレンデ/u;
/** 編集前後の差分に現れたら、触ってよい範囲を越えた疑いがある語 */
const OUT_OF_SCOPE = /course|lift|weather|status|snow|temperature|wind|NameMap/iu;

const { readNews, readNotice } = await import(pathToFileURL(path.resolve(SHARED)).href);

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) out._.push(a);
    else if (argv[i + 1] && !argv[i + 1].startsWith("--")) out[a.slice(2)] = argv[++i];
    else out[a.slice(2)] = true;
  }
  return out;
}

const readJson = async (file, fallback = null) => (existsSync(file) ? JSON.parse(await readFile(file, "utf8")) : fallback);
const surveyPath = id => path.join(FILES_DIR, `${id}.json`);
const crawlerPath = id => path.join(CRAWLER_DIR, `${id}.ts`);
const crawlerSource = id => (existsSync(crawlerPath(id)) ? readFileSync(crawlerPath(id), "utf8") : null);
const today = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

async function api(pathAndQuery) {
  const base = apiEnv.API_BASE_URL?.trim().replace(/\/+$/, "");
  const token = apiEnv.API_BEARER_TOKEN?.trim();
  if (!base || !token) throw new Error(".env.local に API_BASE_URL と API_BEARER_TOKEN が必要です");
  const res = await fetch(`${base}/api/admin/${pathAndQuery}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`データAPI ${pathAndQuery.split("?")[0]}: HTTP ${res.status}`);
  return res.json();
}

/** 公開の単位のスキー場（結合元は除く）と、リンク文書。本番のデータAPIから読むだけ */
async function loadResorts() {
  const [{ resorts }, { document }] = await Promise.all([api("resorts?view=admin"), api("documents?key=SkiResortLinks.json")]);
  return {
    resorts: resorts
      .filter(resort => resort.isActive && !resort.mergedIntoId)
      .map(({ id, nameJa, shortName, prefecture, town, website }) => ({ id, nameJa, shortName, prefecture, town, website })),
    linksDoc: JSON.parse(document.content),
  };
}

const surveyState = id => {
  if (!existsSync(surveyPath(id))) return "todo";
  try {
    const file = JSON.parse(readFileSync(surveyPath(id), "utf8"));
    return file.comment?.result && file.news?.result && file.crawler?.action ? "done" : "partial";
  } catch {
    return "broken";
  }
};

/** 未着手のスキー場。クローラーがあるもの（直すだけで済む）を先にする */
const pendingIds = resorts => {
  const pending = resorts.map(r => r.id).filter(id => surveyState(id) !== "done");
  return [...pending.filter(id => existsSync(crawlerPath(id))), ...pending.filter(id => !existsSync(crawlerPath(id)))];
};

// ---------------------------------------------------------------- status
async function status() {
  const { resorts } = await loadResorts();
  const count = { done: 0, partial: 0, todo: 0, broken: 0, comment: 0, news: 0, neither: 0, created: 0, edited: 0, statusInfo: 0 };
  for (const { id } of resorts) {
    const state = surveyState(id);
    count[state]++;
    if (state !== "done") continue;
    const file = JSON.parse(readFileSync(surveyPath(id), "utf8"));
    if (file.comment.result === "found") count.comment++;
    if (file.news.result === "found") count.news++;
    if (file.comment.result !== "found" && file.news.result !== "found") count.neither++;
    if (file.crawler.action === "created") count.created++;
    if (file.crawler.action === "edited") count.edited++;
    if (file.statusInfo) count.statusInfo++;
  }
  const withCrawler = resorts.filter(r => existsSync(crawlerPath(r.id))).length;
  const readsNews = resorts.filter(r => /readNews\(|crawlNotices\(/u.test(crawlerSource(r.id) ?? "")).length;
  console.log(`全 ${resorts.length} スキー場: 調査済み ${count.done}・途中 ${count.partial}・未着手 ${count.todo}${count.broken ? `・壊れたファイル ${count.broken}` : ""}`);
  console.log(`調査済みの内訳: コメントあり ${count.comment}・お知らせあり ${count.news}・どちらも無い ${count.neither}・クローラーを直した ${count.edited}・新しく作った ${count.created}・営業情報を見つけた（build へ回す） ${count.statusInfo}`);
  console.log(`クローラー: あり ${withCrawler}・お知らせの項目を読む ${readsNews}`);
  const todo = pendingIds(resorts);
  if (todo.length) console.log(`次に調べる: ${todo.slice(0, 12).join(",")}${todo.length > 12 ? ` ほか${todo.length - 12}件` : ""}`);
}

// ---------------------------------------------------------------- prepare
/** クローラーのうち、コメント・お知らせに関わる行（行番号つき） */
const commentNewsLines = source =>
  source
    .split("\n")
    .map((line, index) => `${index + 1}: ${line.trim()}`)
    .filter(line => /comment|news|notice|notPosted/iu.test(line))
    .slice(0, 60);

async function prepare(args) {
  const run = args.run;
  if (!run) throw new Error("--run <dir> が必要です");
  const { resorts, linksDoc } = await loadResorts();
  const byId = new Map(resorts.map(r => [r.id, r]));
  const ids = args.next ? pendingIds(resorts).slice(0, Number(args.next)) : String(args.ids ?? "").split(",").filter(Boolean);
  if (!ids.length) throw new Error("--ids か --next が必要です");
  await mkdir(path.join(run, "brief"), { recursive: true });
  await mkdir(path.join(run, "before"), { recursive: true });
  for (const id of ids) {
    const resort = byId.get(id);
    if (!resort) {
      console.log(`! ${id}: 公開中のスキー場に無い`);
      continue;
    }
    const links = linksDoc[id] ?? {};
    const pick = key => (links[key] ?? []).map(item => item.url);
    const source = crawlerSource(id);
    const before = path.join(run, "before", `${id}.ts`);
    if (source !== null && !existsSync(before)) await copyFile(crawlerPath(id), before);
    const current = await api(`crawl/current?kind=courses&view=conditions&resortId=${id}`).catch(() => null);
    const brief = {
      resortId: id,
      nameJa: resort.nameJa,
      prefecture: resort.prefecture,
      town: resort.town ?? null,
      officialSiteUrls: [...new Set([...pick("officialSiteUrls"), resort.website].filter(Boolean))],
      registeredNewsUrls: pick("newsUrls"),
      crawler: source === null ? null : {
        file: crawlerPath(id),
        urls: [...new Set((source.match(/https?:\/\/[^\s"'`)<>\]]+/gu) ?? []).map(url => url.replace(/[.,;]+$/u, "")))],
        commentNewsLines: commentNewsLines(source),
      },
      productionNow: {
        comment: current?.conditions?.comment?.data?.value ?? current?.conditions?.comment?.data ?? null,
        newsItems: Array.isArray(current?.conditions?.news?.data) ? current.conditions.news.data.length : null,
        newsUrls: current?.conditions?.news?.sourceUrls ?? [],
      },
      previous: await readJson(surveyPath(id)),
      output: surveyPath(id),
    };
    await writeFile(path.join(run, "brief", `${id}.json`), `${JSON.stringify(brief, null, 2)}\n`);
    console.log(`${id}: クローラー ${source === null ? "なし" : "あり"}・本番のコメント ${brief.productionNow.comment ? "あり" : "なし"}・登録済みの一覧 ${brief.registeredNewsUrls.length}`);
  }
  console.log(`材料: ${path.join(run, "brief")}（編集前のクローラー: ${path.join(run, "before")}）`);
}

// ---------------------------------------------------------------- probe
/** 共通部品の警告を集めながら実行する */
async function capturingWarnings(task) {
  const warnings = [];
  const original = console.warn;
  console.warn = (...values) => warnings.push(values.join(" "));
  try {
    return { value: await task(), warnings };
  } finally {
    console.warn = original;
  }
}

async function probeNews(page, place) {
  const result = { problems: [], notes: [] };
  const { value, warnings } = await capturingWarnings(() =>
    readNews("probe", page, [{ url: place.url, itemSelector: place.itemSelector || undefined, feedUrl: place.feedUrl || undefined, filter: place.filter?.length ? place.filter : undefined, waitUntil: place.waitUntil || undefined }]),
  );
  const items = value.news;
  const dated = items.filter(item => item.date).map(item => item.date).sort();
  const newest = dated.at(-1) ?? null;
  const age = newest ? Math.round((Date.parse(today()) - Date.parse(newest)) / DAY_MS) : null;
  Object.assign(result, { items: items.length, newest, ageDays: age, samples: items.slice(0, 5) });
  if (items.length === 0) result.problems.push(place.itemSelector ? "項目が1件も取れない（itemSelector・filter を見直す）" : "日付つきの項目が取れない（itemSelector か feedUrl を書く）");
  if (age !== null && age > STALE_DAYS) result.problems.push(`いちばん新しい項目が ${age} 日前（更新が止まっている）`);
  if (items.length > 0 && dated.length === 0) result.notes.push("日付の無い枠（題名とURLの組が変わったかで見る）");
  if (items.some(item => item.title.length > 100)) result.notes.push("題名が長い項目がある（本文まで拾っていないか。項目の見出しを itemSelector にする）");
  if (new Set(items.map(item => item.url)).size < items.length / 2) result.problems.push("同じURLの項目が多い（項目ではなくメニューを拾っている）");
  for (const warning of warnings) if (!/returned no items/u.test(warning)) result.notes.push(warning.replace(/^⚠️\s*/u, ""));
  return result;
}

async function probeNotice(page, place) {
  const result = { problems: [], notes: [] };
  const { value, warnings } = await capturingWarnings(() => readNotice("probe", page, [{ url: place.url, selector: place.selector, optional: place.optional, waitUntil: place.waitUntil || undefined }]));
  const text = value.comment;
  Object.assign(result, { chars: text?.length ?? 0, text });
  if (!text && !place.optional) result.problems.push("文章が取れない（selector を見直す。告知があるときだけ現れる枠なら optional: true）");
  if (text && text.length >= 1_500) result.problems.push(`文章が ${text.length} 字と長い（告知の文だけを囲む要素に絞る）`);
  if (text && !OPERATION_WORDS.test(text)) result.notes.push("営業に関わる語が見当たらない（営業の告知が出る場所か確かめる）");
  if (text && /こちら|詳しくは|詳細は/u.test(text) && text.length < 40) result.notes.push("案内文だけに見える（リンクの題名が並ぶ枠なら、お知らせの場所として登録する）");
  for (const warning of warnings) result.notes.push(warning.replace(/^⚠️\s*/u, ""));
  return result;
}

const printProbe = (lines, label, place, result) => {
  lines.push(`  ${result.problems.length ? "!" : " "} [${label}:${place.kind ?? "-"}] ${place.url}${place.itemSelector ?? place.selector ? `  ${place.itemSelector ?? place.selector}` : ""}`);
  if (result.items !== undefined) lines.push(`      項目 ${result.items}件・最新 ${result.newest ?? "-"}${result.ageDays !== null ? `（${result.ageDays}日前）` : ""}`);
  for (const sample of result.samples ?? []) lines.push(`      - ${sample.date ?? "日付なし"} ${sample.title.slice(0, 70)}`);
  if (result.chars !== undefined) lines.push(`      文章 ${result.chars}字: ${(result.text ?? "").replace(/\n/gu, " / ").slice(0, 160)}`);
  for (const problem of result.problems) lines.push(`      ! ${problem}`);
  for (const note of result.notes) lines.push(`      ? ${note}`);
};

// ---------------------------------------------------------------- check
const checkShape = (id, file) => {
  const problems = [];
  if (file.resortId !== id) problems.push("resortId がファイル名と違う");
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(file.checkedAt ?? "")) problems.push("checkedAt は YYYY-MM-DD");
  if (!Array.isArray(file.pages) || file.pages.length === 0) problems.push("pages（開いて確かめたページ）が空");
  if (!["found", "none", "image_only"].includes(file.comment?.result)) problems.push("comment.result は found / none / image_only");
  if (!["found", "none"].includes(file.news?.result)) problems.push("news.result は found / none");
  for (const [key, kinds, selectorKey] of [["comment", COMMENT_KINDS, "selector"], ["news", NEWS_KINDS, null]]) {
    const section = file[key] ?? {};
    const places = section.places ?? [];
    if (section.result === "found" && places.length === 0) problems.push(`${key}: found なのに places が空`);
    if (section.result !== "found" && places.length > 0) problems.push(`${key}: found 以外なのに places がある`);
    if (section.result !== "found" && !section.evidence) problems.push(`${key}: 無いと判断した根拠（evidence）が要る`);
    if (places.length > 3) problems.push(`${key}: places は3件まで`);
    for (const place of places) {
      if (!kinds.has(place.kind)) problems.push(`${key}: kind が不正: ${place.kind}`);
      if (!/^https?:\/\//u.test(place.url ?? "")) problems.push(`${key}: url が不正: ${place.url}`);
      if (!place.evidence) problems.push(`${key}: evidence が無い: ${place.url}`);
      if (selectorKey && !place[selectorKey]) problems.push(`${key}: selector が無い: ${place.url}`);
      if (key === "news" && place.kind === "block" && !place.itemSelector) problems.push(`news: 告知の枠には itemSelector が要る: ${place.url}`);
      if (key === "news" && place.kind === "external" && !place.filter?.length && !place.evidence?.includes("専用")) problems.push(`news: 外部の一覧は filter を書く（そのスキー場専用の一覧なら evidence に「専用」と書く）: ${place.url}`);
    }
  }
  if (!["edited", "created", "unchanged", "none"].includes(file.crawler?.action)) problems.push("crawler.action は edited / created / unchanged / none");
  return problems;
};

/** 調査ファイルとクローラーのソースが合っているか */
const checkCrawler = (id, file) => {
  const problems = [];
  const source = crawlerSource(id);
  const wants = file.comment?.result === "found" || file.news?.result === "found";
  if (wants && source === null) problems.push("読む場所があるのにクローラーが無い（crawlNotices で作る）");
  if (!wants && file.crawler?.action === "created") problems.push("読む場所が無いのにクローラーを作っている");
  if (source === null) return problems;
  // 取得を共有部品（shared/<名前>.ts）に任せているクローラーは、共有部品の側で読んでいればよい
  const sharedSource = [...source.matchAll(/from "\.\.\/shared\/((?!utils|type|notices)[^"]+)"/gu)]
    .map(match => path.join(path.dirname(crawlerPath(id)), "..", "shared", `${match[1]}.ts`))
    .filter(shared => existsSync(shared))
    .map(shared => readFileSync(shared, "utf8"))
    .join("\n");
  if (file.news?.result === "found" && !/readNews\(|crawlNotices\(/u.test(`${source}\n${sharedSource}`)) problems.push("クローラーがお知らせの項目を読んでいない（readNews を足す）");
  for (const place of [...(file.news?.places ?? []), ...(file.comment?.places ?? [])]) {
    if (!source.includes(place.url.replace(/#.*$/u, "")) && !/shared\//u.test(source.match(/from "\.\.\/shared\/(?!utils|type|notices)[^"]+"/u)?.[0] ?? "")) {
      problems.push(`調査ファイルのURLがクローラーに無い: ${place.url}`);
    }
  }
  if (/\bcomment\s*=\s*null\b/u.test(source) && file.comment?.result === "found") problems.push("コメントの場所があるのに comment = null のまま");
  return problems;
};

/** 編集前後の差分のうち、コース・リフト・天気に触れていそうな行 */
const scopeViolations = (id, run) => {
  const before = path.join(run, "before", `${id}.ts`);
  if (!existsSync(before) || !existsSync(crawlerPath(id))) return [];
  const diff = spawnSync("diff", ["-U0", before, crawlerPath(id)], { encoding: "utf8" }).stdout ?? "";
  return diff
    .split("\n")
    .filter(line => /^[+-](?![+-])/u.test(line))
    .filter(line => OUT_OF_SCOPE.test(line) && !/comment|news|notice/iu.test(line))
    .map(line => line.slice(0, 140));
};

/** クローラーを手元で1回実行し、結果を読んでから消す */
async function crawlOnce(id, file) {
  const problems = [];
  const notes = [];
  const output = spawnSync("node", ["--import", "tsx", "scripts/runCrawlLatestBatch.ts", "--local-files", "--resort", id], { encoding: "utf8", timeout: 600_000 });
  const log = `${output.stdout ?? ""}${output.stderr ?? ""}`;
  const saved = /Saved: (\S+\.json)/u.exec(log)?.[1];
  for (const line of log.split("\n").filter(line => /⚠️/u.test(line)).slice(0, 8)) notes.push(line.replace(/^\[[^\]]+\]\s*/u, "").slice(0, 160));
  if (!saved || !existsSync(saved)) return { problems: [`実行が失敗した: ${log.split("\n").filter(Boolean).slice(-3).join(" | ").slice(0, 300)}`], notes, summary: null };
  const result = JSON.parse(await readFile(saved, "utf8"));
  await rm(saved);
  const news = Array.isArray(result.news) ? result.news : null;
  if (file.news?.result === "found" && !news?.length) problems.push("お知らせの項目が結果に入っていない");
  if (file.news?.result !== "found" && news?.length) problems.push("調査ファイルは お知らせ無し なのに項目が入っている");
  const required = (file.comment?.places ?? []).some(place => !place.optional);
  if (file.comment?.result === "found" && required && !result.comment && !result.notPosted?.comment) problems.push("コメントが結果に入っていない");
  const summary = `コメント ${result.comment ? `${result.comment.length}字「${result.comment.replace(/\n/gu, " / ").slice(0, 60)}」` : "なし"}・お知らせ ${news?.length ?? "未対応"}件・コース ${result.courses?.length ?? 0}・リフト ${result.lifts?.length ?? 0}・天気 ${Object.keys(result.weather ?? {}).length}地点`;
  return { problems, notes, summary };
}

async function check(args, context) {
  const ids = String(args.ids ?? "").split(",").filter(Boolean);
  if (!ids.length) throw new Error("--ids が必要です");
  const lines = [];
  let bad = 0;
  const page = await context.newPage();
  for (const id of ids) {
    const file = await readJson(surveyPath(id));
    if (!file) {
      lines.push(`! ${id}: 調査ファイルが無い`);
      bad++;
      continue;
    }
    const problems = [...checkShape(id, file), ...checkCrawler(id, file)];
    lines.push(`${problems.length ? "!" : " "} ${id}: コメント ${file.comment?.result}・お知らせ ${file.news?.result}・クローラー ${file.crawler?.action}${file.statusInfo ? "・営業情報あり（build へ）" : ""}`);
    for (const problem of problems) lines.push(`  ! ${problem}`);
    bad += problems.length;
    for (const place of file.comment?.places ?? []) {
      const result = await probeNotice(page, place);
      bad += result.problems.length;
      printProbe(lines, "コメント", place, result);
    }
    for (const place of file.news?.places ?? []) {
      const result = await probeNews(page, place);
      bad += result.problems.length;
      printProbe(lines, "お知らせ", place, result);
    }
    if (args.run) {
      const violations = scopeViolations(id, args.run);
      for (const line of violations) lines.push(`  ! コース・リフト・天気に触れた疑いのある行: ${line}`);
      bad += violations.length;
    }
    if (args.crawl && crawlerSource(id) !== null) {
      const crawl = await crawlOnce(id, file);
      bad += crawl.problems.length;
      if (crawl.summary) lines.push(`    実行結果: ${crawl.summary}`);
      for (const problem of crawl.problems) lines.push(`  ! ${problem}`);
      for (const note of crawl.notes) lines.push(`  ? ${note}`);
    }
  }
  const text = `${lines.join("\n")}\n\n問題 ${bad} 件\n`;
  console.log(text);
  if (args.run) {
    await mkdir(path.join(args.run, "check"), { recursive: true });
    await writeFile(path.join(args.run, "check", `${ids.join("_").slice(0, 80)}.txt`), text);
  }
  process.exitCode = bad ? 1 : 0;
}

const args = parseArgs(process.argv.slice(2));
const command = args._[0];
if (command === "status") await status();
else if (command === "prepare") await prepare(args);
else if (command === "probe" || command === "check") {
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: "ja-JP" });
  try {
    if (command === "check") await check(args, context);
    else {
      if (!args.url) throw new Error("--url が必要です");
      const page = await context.newPage();
      const lines = [];
      if (args.notice) {
        if (!args.selector) throw new Error("--notice には --selector が必要です");
        const place = { url: args.url, selector: args.selector, waitUntil: args.wait === "dom" ? "domcontentloaded" : undefined };
        printProbe(lines, "コメント", place, await probeNotice(page, place));
      } else {
        const place = { url: args.url, itemSelector: args.selector, feedUrl: args.feed, filter: args.filter ? String(args.filter).split(",") : [], waitUntil: args.wait === "dom" ? "domcontentloaded" : undefined };
        printProbe(lines, "お知らせ", place, await probeNews(page, place));
      }
      console.log(lines.join("\n"));
    }
  } finally {
    await browser.close();
  }
} else {
  console.log("使い方: status | prepare --ids a,b|--next n --run <dir> | probe --url <url> [--selector css] [--filter 語,語] [--feed url] [--wait dom] | probe --notice --url <url> --selector css [--wait dom] | check --ids a,b [--run <dir>] [--crawl]");
  process.exitCode = 1;
}
