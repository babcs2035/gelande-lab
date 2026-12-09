// 一言ニュースの判断ファイルの道具。リポジトリのルートで実行する。
//   sample --ids a,b --run <dir>   本番のいまのコメントから、試し用の変化ファイルを <dir>/changes/ に作る（読むだけ）
//   read --run <dir> --change <changeId> [--url <url>]
//                                  書こうと決めた変化について、元のページ（コメントの変化は sourceUrls、お知らせの変化は --url の記事）と、
//                                  照らし合わせるページ（crossCheck のコース・リフトの出典、お知らせの変化ならコメントの出典）を開き、
//                                  ページ全体の文を <dir>/pages/<changeId>.txt に保存して表示する
//   check --run <dir>              <dir>/briefs/*.json を、対応する <dir>/changes/*.json・<dir>/pages/*.txt と突き合わせて検査する
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import dotenv from "dotenv";

if (!existsSync("package.json") || !existsSync("src/private")) {
  throw new Error("リポジトリのルート（rusutsu）で実行してください");
}
const env = {};
for (const file of [".env", ".env.local"]) {
  if (existsSync(file)) Object.assign(env, dotenv.parse(readFileSync(file)));
}

/** 種類のタグと、ふつうの明暗（src/features/resort-news/model.ts の種類と同じ名前） */
const KINDS = {
  open_planned: "neutral",
  open_confirmed: "bright",
  opened: "bright",
  open_delayed: "dark",
  suspended: "dark",
  resumed: "bright",
  area_expanded: "bright",
  area_closed: "dark",
  close_planned: "neutral",
  close_extended: "bright",
  closed: "neutral",
  price: "bright",
  notice: "neutral",
};
const TITLE_MAX = 22;
/** 1ページから読む文の上限（字）。長いページは先頭からここまで */
const PAGE_TEXT_MAX = 20_000;
/** ページの見出し。同じページの別の場所（#以降だけ違うURL）は同じページとして1回だけ読む */
const pageHeader = url => `=== ${String(url).replace(/#.*$/u, "")} ===`;
const SUMMARY_MAX = 90;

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

async function api(pathAndQuery) {
  const base = env.API_BASE_URL?.trim().replace(/\/+$/, "");
  const token = env.API_BEARER_TOKEN?.trim();
  if (!base || !token) throw new Error(".env.local に API_BASE_URL と API_BEARER_TOKEN が必要です");
  const res = await fetch(`${base}/api/admin/${pathAndQuery}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`データAPI ${pathAndQuery.split("?")[0]}: HTTP ${res.status}`);
  return res.json();
}

/** 営業の状況を短くまとめる（開いている数・閉じている数・開いている名前・更新時刻） */
function summarizeStatus(status) {
  const items = Array.isArray(status?.items) ? status.items : [];
  if (!items.length) return null;
  const count = mark => items.filter(item => item.status === mark).length;
  return {
    total: items.length,
    open: count("○") + count("◯"),
    partial: count("△"),
    closed: count("×") + count("✕"),
    unknown: items.filter(item => !item.status).length,
    openNames: items.filter(item => ["○", "◯", "△"].includes(item.status)).map(item => item.name).slice(0, 30),
    update: items.find(item => item.update)?.update ?? null,
    savedAt: status.time ?? null,
  };
}

/** 書こうと決めたときに照らし合わせる材料。クローラーが最後に保存した営業の状況と、その出典 */
async function buildCrossCheck(resortId, conditions, place) {
  const [courses, lifts] = await Promise.all(
    ["courses", "lifts"].map(kind => api(`crawl/current?kind=${kind}&view=status&resortId=${resortId}`).then(r => r.status).catch(() => null)),
  );
  const comment = conditions?.comment?.data?.value ?? null;
  return {
    courseUrls: courses?.sourceUrls ?? [],
    liftUrls: lifts?.sourceUrls ?? [],
    commentUrls: place === "news" ? (conditions?.comment?.sourceUrls ?? []) : [],
    courses: summarizeStatus(courses),
    lifts: summarizeStatus(lifts),
    comment: place === "news" && comment ? plain(comment).slice(0, 1_000) : null,
  };
}

const half = text => String(text ?? "").replace(/[０-９]/gu, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
/** 文の中の数（日付・件数・長さ）。全角は半角にそろえる */
const numbers = text => half(text).match(/\d+/gu) ?? [];
/** 保存されたコメントに残るHTMLのタグを外し、改行にそろえる */
const plain = text =>
  String(text ?? "")
    .replace(/<br\s*\/?>|<\/p>|<\/li>|<\/div>/giu, "\n")
    .replace(/<[^>]+>/gu, "")
    .replace(/&nbsp;/gu, " ")
    .replace(/&amp;/gu, "&")
    .replace(/[ \t]+/gu, " ")
    .replace(/\n\s*\n+/gu, "\n")
    .trim();
/** 空白と改行を無視して比べるための形 */
const squash = text => half(text).replace(/\s+/gu, "");

async function sample(args) {
  if (!args.run) throw new Error("--run <dir> が必要です");
  const ids = String(args.ids ?? "").split(",").filter(Boolean);
  if (!ids.length) throw new Error("--ids が必要です");
  const { resorts } = await api("resorts?view=admin");
  const byId = new Map(resorts.map(resort => [resort.id, resort]));
  await mkdir(path.join(args.run, "changes"), { recursive: true });
  await mkdir(path.join(args.run, "briefs"), { recursive: true });
  const now = new Date(Date.now() + 9 * 3_600_000).toISOString().replace(/\.\d+Z$/u, "+09:00");
  const stamp = now.slice(0, 16).replace(/[-:]/gu, "");
  for (const id of ids) {
    const resort = byId.get(id);
    if (!resort) {
      console.log(`! ${id}: 公開中のスキー場に無い`);
      continue;
    }
    const { conditions } = await api(`crawl/current?kind=courses&view=conditions&resortId=${id}`);
    const base = { resortId: id, resortName: resort.nameJa, shortName: resort.shortName ?? null, detectedAt: now, published: [] };
    const comment = conditions?.comment?.data?.value ?? null;
    const made = [];
    if (comment) {
      const changeId = `${id}-comment-${stamp}`;
      const crossCheck = await buildCrossCheck(id, conditions, "comment");
      await writeFile(path.join(args.run, "changes", `${changeId}.json`), `${JSON.stringify({ changeId, ...base, place: "comment", sourceUrls: conditions.comment.sourceUrls ?? [], before: null, after: plain(comment), newItems: [], crossCheck }, null, 2)}\n`);
      made.push(`コメント ${comment.length}字`);
    }
    const items = Array.isArray(conditions?.news?.data) ? conditions.news.data.slice(0, 5) : [];
    if (items.length) {
      const changeId = `${id}-news-${stamp}`;
      const crossCheck = await buildCrossCheck(id, conditions, "news");
      await writeFile(path.join(args.run, "changes", `${changeId}.json`), `${JSON.stringify({ changeId, ...base, place: "news", sourceUrls: conditions.news.sourceUrls ?? [], before: null, after: null, newItems: items, crossCheck }, null, 2)}\n`);
      made.push(`お知らせ ${items.length}件`);
    }
    console.log(`${id}: ${made.length ? made.join("・") : "本番にコメントもお知らせの項目も無い"}`);
  }
  console.log(`変化ファイル: ${path.join(args.run, "changes")}`);
}

/** 出典のページを開き、メニューや関係の薄い欄も含めて、画面に出ている文をそのまま保存する */
async function read(args) {
  if (!args.run || !args.change) throw new Error("--run <dir> と --change <changeId> が必要です");
  const changePath = path.join(args.run, "changes", `${args.change}.json`);
  if (!existsSync(changePath)) throw new Error(`変化ファイルが無い: ${changePath}`);
  const change = JSON.parse(readFileSync(changePath, "utf8"));
  const allowed = [...(change.sourceUrls ?? []), ...(change.newItems ?? []).map(item => item.url)];
  const main = args.url ? [String(args.url)] : change.place === "comment" ? (change.sourceUrls ?? []) : [];
  if (!main.length) throw new Error("お知らせの変化は --url <読む項目のURL> が必要です");
  for (const url of main) if (!allowed.includes(url)) throw new Error(`変化ファイルに無いURL: ${url}`);
  // 元のページのあとに、照らし合わせるページ（コース・リフトの出典、お知らせの変化ならコメントの出典）を読む
  const seenPages = new Set();
  const urls = [...main, ...crossCheckUrls(change)].filter(url => {
    const key = pageHeader(url);
    if (seenPages.has(key)) return false;
    seenPages.add(key);
    return true;
  });
  const out = path.join(args.run, "pages", `${args.change}.txt`);
  await mkdir(path.dirname(out), { recursive: true });
  const saved = existsSync(out) ? readFileSync(out, "utf8") : "";
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ locale: "ja-JP" });
    for (const url of urls) {
      if (saved.includes(pageHeader(url))) {
        console.log(`${pageHeader(url)}\n（保存済み。${out} を読む）`);
        continue;
      }
      const page = await context.newPage();
      let text;
      try {
        const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
        if (response && response.status() >= 400) throw new Error(`HTTP ${response.status()}`);
        await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
        text = (await page.locator("body").innerText()).replace(/[ \t]+/gu, " ").replace(/\n\s*\n+/gu, "\n").trim();
      } catch (error) {
        console.log(`! ${url}: 開けない（${String(error.message).split("\n")[0]}）。確かめられないので、この変化は載せない`);
        process.exitCode = 1;
        continue;
      } finally {
        await page.close();
      }
      const cut = text.length > PAGE_TEXT_MAX;
      const block = `${pageHeader(url)}\n${text.slice(0, PAGE_TEXT_MAX)}${cut ? `\n（以下 ${text.length - PAGE_TEXT_MAX} 字を省略）` : ""}\n\n`;
      await appendFile(out, block);
      console.log(block);
    }
  } finally {
    await browser.close();
  }
  console.log(`保存先: ${out}`);
}

/** 照らし合わせのために読むページ */
function crossCheckUrls(change) {
  const cross = change.crossCheck ?? {};
  return [...new Set([...(cross.courseUrls ?? []), ...(cross.liftUrls ?? []), ...(change.place === "news" ? (cross.commentUrls ?? []) : [])])];
}

function checkBrief(change, brief, pagesText) {
  const problems = [];
  const notes = [];
  if (brief.changeId !== change.changeId) problems.push("changeId が変化ファイルと違う");
  if (brief.resortId !== change.resortId) problems.push("resortId が変化ファイルと違う");
  if (typeof brief.publish !== "boolean") problems.push("publish は true / false");
  if (!brief.reason) problems.push("reason（載せる・載せない理由）が無い");
  if (brief.publish !== true) return { problems, notes };

  if (!(brief.kind in KINDS)) problems.push(`kind が不正: ${brief.kind}`);
  if (!["bright", "dark", "neutral"].includes(brief.tone)) problems.push(`tone は bright / dark / neutral: ${brief.tone}`);
  else if (KINDS[brief.kind] && KINDS[brief.kind] !== brief.tone) notes.push(`tone がこの種類のふつう（${KINDS[brief.kind]}）と違う`);

  const title = String(brief.title ?? "");
  const summary = String(brief.summary ?? "");
  if (title.length < 4 || title.length > TITLE_MAX) problems.push(`title は4〜${TITLE_MAX}字（いま ${title.length}字）`);
  if (/[。！!？?（(]/u.test(title)) problems.push("title に句点・感嘆符・かっこを付けない");
  if (summary.length < 10 || summary.length > SUMMARY_MAX) problems.push(`summary は10〜${SUMMARY_MAX}字（いま ${summary.length}字）`);
  if (!summary.endsWith("。") || (summary.match(/。/gu) ?? []).length !== 1) problems.push("summary は一文（「。」は文末の1つだけ）");
  if (/[！!]|とのこと|ついに|待望/u.test(summary)) problems.push("summary に感嘆符・「とのこと」・あおりの語を使わない");
  if (summary.includes(change.resortName)) notes.push("summary でスキー場名を繰り返している");

  const allowed = new Set([...(change.sourceUrls ?? []), ...(change.newItems ?? []).map(item => item.url)]);
  if (!allowed.has(brief.sourceUrl)) problems.push("sourceUrl が変化ファイルの sourceUrls・newItems に無い");
  if (brief.eventDate !== null && !/^\d{4}-\d{2}-\d{2}$/u.test(brief.eventDate ?? "")) problems.push("eventDate は YYYY-MM-DD か null");

  // 書く前に、出典のページ全体を read で読んでいること
  if (!pagesText.includes(pageHeader(brief.sourceUrl))) problems.push("出典のページを読んでいない（read で開いてから書く）");
  if (!change.crossCheck) problems.push("変化ファイルに crossCheck が無い（照らし合わせる材料が無いまま書いている）");
  const unread = crossCheckUrls(change).filter(url => !pagesText.includes(pageHeader(url)));
  if (unread.length) problems.push(`照らし合わせるページを読んでいない: ${unread.join(" ")}`);
  const evidence = String(brief.evidence ?? "");
  const contextText = String(brief.context ?? "");
  if (evidence.length < 8) problems.push("evidence（根拠の原文）が無い");
  // evidence は、変わったコメントか、読んだページのどこかにそのまま（空白・改行の違いは無視）あること
  const original = squash(`${plain(change.after)}\n${pagesText}`);
  if (evidence && !original.includes(squash(evidence))) {
    problems.push("evidence が原文（コメント・読んだページ）に見つからない（要約せず、続いた一節をそのまま抜き出す）");
  }
  if (contextText && !squash(pagesText).includes(squash(contextText))) {
    problems.push("context が読んだページに見つからない（そのまま抜き出す）");
  }
  if (typeof brief.pageCheck !== "string" || brief.pageCheck.length < 8) problems.push("pageCheck（ページのほかの部分と食い違いが無いかを見た結果）が無い");
  // 題名とまとめの数字は、evidence・context（お知らせは項目の題名・日付も可）にあること
  const known = new Set(numbers(`${evidence}\n${contextText}\n${(change.newItems ?? []).map(item => `${item.title} ${item.date ?? ""}`).join("\n")}`));
  const unknown = [...new Set(numbers(`${title} ${summary}`))].filter(value => !known.has(value));
  if (unknown.length) problems.push(`evidence・context に無い数字がある: ${unknown.join("・")}`);
  if (brief.replaces !== null && !(change.published ?? []).some(item => item.kind === brief.replaces)) problems.push("replaces が published に無い");
  return { problems, notes };
}

function check(args) {
  if (!args.run) throw new Error("--run <dir> が必要です");
  const changesDir = path.join(args.run, "changes");
  const briefsDir = path.join(args.run, "briefs");
  const lines = [];
  let bad = 0;
  for (const file of existsSync(changesDir) ? readdirSync(changesDir).filter(name => name.endsWith(".json")).sort() : []) {
    const change = JSON.parse(readFileSync(path.join(changesDir, file), "utf8"));
    const briefPath = path.join(briefsDir, file);
    if (!existsSync(briefPath)) {
      lines.push(`! ${change.changeId}: 判断ファイルが無い`);
      bad++;
      continue;
    }
    let brief;
    try {
      brief = JSON.parse(readFileSync(briefPath, "utf8"));
    } catch {
      lines.push(`! ${change.changeId}: 判断ファイルが JSON として読めない`);
      bad++;
      continue;
    }
    const pagesPath = path.join(args.run, "pages", `${change.changeId}.txt`);
    const { problems, notes } = checkBrief(change, brief, existsSync(pagesPath) ? readFileSync(pagesPath, "utf8") : "");
    bad += problems.length;
    lines.push(`${problems.length ? "!" : " "} ${change.changeId}: ${brief.publish ? `載せる [${brief.kind}・${brief.tone}] ${brief.title} — ${brief.summary}` : `載せない（${brief.reason}）`}`);
    for (const problem of problems) lines.push(`    ! ${problem}`);
    for (const note of notes) lines.push(`    ? ${note}`);
  }
  if (!lines.length) lines.push("変化ファイルが無い");
  console.log(`${lines.join("\n")}\n\n問題 ${bad} 件`);
  process.exitCode = bad ? 1 : 0;
}

const args = parseArgs(process.argv.slice(2));
const command = args._[0];
if (command === "sample") await sample(args);
else if (command === "read") await read(args);
else if (command === "check") check(args);
else {
  console.log("使い方: sample --ids a,b --run <dir> | read --run <dir> --change <changeId> [--url <url>] | check --run <dir>");
  process.exitCode = 1;
}
