// 一言ニュースの判断ファイルの道具。リポジトリのルートで実行する。
//   sample --ids a,b --run <dir>   本番のいまのコメントから、試し用の変化ファイルを <dir>/changes/ に作る（読むだけ）
//          --local                 本番APIを使わず、クローラーを手元で1回ずつ動かして作る（本番へは何も送らない。いまの期間は [] として作る）
//   read --run <dir> --change <changeId> [--url <url>]
//                                  書こうと決めた変化について、元のページ（コメントの変化は sourceUrls、お知らせの変化は --url の記事）と、
//                                  照らし合わせるページ（crossCheck のコース・リフトの出典、お知らせの変化ならコメントの出典）を開き、
//                                  ページ全体の文を <dir>/pages/<changeId>.txt に保存して表示する。
//                                  --url には、同じ公式サイトのほかのページ（トップ・お知らせ・営業案内）も指定できる（読んだ分が足される）
//   check --run <dir>              <dir>/briefs/*.json を、対応する <dir>/changes/*.json・<dir>/pages/*.txt と突き合わせて検査する
//   periods --run <dir>            検査を通った判断の operatingPeriods（知らせのあとの営業する期間）を、本番のいまの期間と比べ、
//                                  変わるスキー場だけ src/private/data/operating-periods/<resortId>.json に書く（本番へは書かない。
//                                  反映は mise run operating-periods:publish）
//           --local                本番APIを使わず、変化ファイルの期間をいまの期間として書く（本番との違いは、反映の前に publish の差分で見る）
//   pull --run <dir> [--limit n] [--detect]
//                                  本番の変化の箱（見回りが見つけた、判断待ちの変化）を <dir>/changes/ に変化ファイルとして置く。
//                                  公式SNS（Instagram・Facebook・Threads）の投稿は、本文を <dir>/pages/<changeId>.txt に先に入れる（投稿のページは開かない）。
//                                  --detect は、読む前に本番で比べ直しを1回走らせる
//   push --run <dir> [--dry]       検査を通った判断を本番へ返す。載せる判断は一言ニュースを掲載し、営業する期間を書き、変化を判断済みにする。
//                                  検査の問題が残る判断・判断の無い変化は返さない（箱に残り、次の回にまた出てくる）
//   status                         箱の件数と、公式SNS（Instagram・Facebook・Threads）の取得の様子
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { appendFile, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import dotenv from "dotenv";

if (!existsSync("package.json") || !existsSync("src/private")) {
  throw new Error("リポジトリのルート（rusutsu）で実行してください");
}
const env = {};
for (const file of [".env", ".env.local"]) {
  if (existsSync(file)) Object.assign(env, dotenv.parse(readFileSync(file)));
}
// 手元の確認用サーバーで試すときだけ、接続先を環境変数で差し替える（ふだんは .env.local の本番API）
if (process.env.BRIEF_API_BASE_URL) Object.assign(env, { API_BASE_URL: process.env.BRIEF_API_BASE_URL, API_BEARER_TOKEN: process.env.BRIEF_API_BEARER_TOKEN ?? "" });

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
/** 営業する期間を動かす種類（オープン・休止・再開・終了）。ほかの種類は期間に触れない */
const PERIOD_KINDS = new Set(["open_planned", "open_confirmed", "opened", "open_delayed", "suspended", "resumed", "close_planned", "close_extended", "closed"]);
/** 営業する期間の調査ファイルの置き場（scripts/publishOperatingPeriods.ts が読む） */
const PERIODS_DIR = "src/private/data/operating-periods";
/** 1スキー場の期間の数と、呼び名の長さ（src/server/operating-periods/contract.ts と同じ） */
const PERIODS_MAX = 40;
const PERIOD_LABEL_MAX = 40;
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

async function apiPost(pathAndQuery, body) {
  const base = env.API_BASE_URL?.trim().replace(/\/+$/, "");
  const token = env.API_BEARER_TOKEN?.trim();
  if (!base || !token) throw new Error(".env.local に API_BASE_URL と API_BEARER_TOKEN が必要です");
  const res = await fetch(`${base}/api/admin/${pathAndQuery}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(300_000),
  });
  if (!res.ok) throw new Error(`データAPI ${pathAndQuery}: HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`);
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
function buildCrossCheck({ conditions, courses, lifts }, place) {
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

const DAY_MS = 86_400_000;
/** 実在する日付の YYYY-MM-DD か */
const isDay = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
/** 日本時間の日付 */
const jstDay = time => new Date(new Date(time).getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
const addDays = (day, count) => new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);
/** 今季の始まり（直近の9月1日）と、期間が今季のものか。src/features/operating-status/model.ts と同じ決まり */
const seasonStart = today => `${Number(today.slice(0, 4)) - (today.slice(5) >= "09-01" ? 0 : 1)}-09-01`;
const inSeason = (period, today) => (period.endDate ?? period.startDate ?? "") >= seasonStart(today);
const periodKey = period => `${period.startDate ?? ""}|${period.endDate ?? ""}|${period.label ?? ""}`;
const monthDay = day => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
/** 「12/12〜」「〜3/31」「12/5〜12/6」「12/5」 */
const periodText = period => {
  const { startDate: start, endDate: end } = period;
  const range = start && end ? (start === end ? monthDay(start) : `${monthDay(start)}〜${monthDay(end)}`) : start ? `${monthDay(start)}〜` : `〜${monthDay(end)}`;
  return period.label ? `${range} ${period.label}` : range;
};
const periodsText = periods => (periods.length ? periods.map(periodText).join("、") : "指定なし");
/** いまの期間から、知らせのあとの期間への差分 */
function periodDiff(now, next) {
  const nowKeys = new Set(now.map(periodKey));
  const nextKeys = new Set(next.map(periodKey));
  return { added: next.filter(period => !nowKeys.has(periodKey(period))), removed: now.filter(period => !nextKeys.has(periodKey(period))) };
}
const diffText = ({ added, removed }) => [...added.map(period => `+ ${periodText(period)}`), ...removed.map(period => `- ${periodText(period)}`)].join(" ／ ");

/** 本番APIから、変化ファイルの材料を読む */
async function remoteSource() {
  const [{ resorts }, { periods: savedPeriods }] = await Promise.all([api("resorts?view=admin"), api("operating-periods")]);
  return {
    resorts,
    periodsOf: id => savedPeriods.filter(period => period.resortId === id),
    async load(id) {
      const [{ conditions }, courses, lifts] = await Promise.all([
        api(`crawl/current?kind=courses&view=conditions&resortId=${id}`),
        ...["courses", "lifts"].map(kind => api(`crawl/current?kind=${kind}&view=status&resortId=${id}`).then(r => r.status).catch(() => null)),
      ]);
      return { conditions, courses, lifts };
    },
  };
}

/** 本番APIを使わず、手元の台帳と、クローラーを手元で1回動かした結果から、同じ形の材料を作る */
function localSource() {
  const status = (items, sourceUrls, time) => (Array.isArray(items) && items.length ? { items, sourceUrls: sourceUrls ?? [], time } : null);
  return {
    resorts: JSON.parse(readFileSync("src/private/data/SkiResorts.json", "utf8")).resorts.filter(resort => resort.isActive && !resort.mergedIntoId),
    periodsOf: () => [],
    async load(id) {
      // --local-files は API の設定を空にして動くので、本番へは何も送らない。保存された結果は読んだら消す
      const run = spawnSync("node", ["--import", "tsx", "scripts/runCrawlLatestBatch.ts", "--local-files", "--resort", id], { encoding: "utf8", timeout: 600_000 });
      const saved = /Saved: (\S+\.json)/u.exec(`${run.stdout ?? ""}${run.stderr ?? ""}`)?.[1];
      if (!saved || !existsSync(saved)) throw new Error(`クローラーを手元で動かせない: ${`${run.stdout ?? ""}${run.stderr ?? ""}`.split("\n").filter(Boolean).slice(-2).join(" | ").slice(0, 200)}`);
      const result = JSON.parse(readFileSync(saved, "utf8"));
      await rm(saved);
      return {
        conditions: {
          comment: result.comment ? { data: { value: result.comment }, sourceUrls: result.commentUrl ?? [] } : null,
          news: Array.isArray(result.news) ? { data: result.news, sourceUrls: result.newsUrl ?? [] } : null,
        },
        courses: status(result.courses, result.courseUrl, result.time),
        lifts: status(result.lifts, result.liftUrl, result.time),
      };
    },
  };
}

async function sample(args) {
  if (!args.run) throw new Error("--run <dir> が必要です");
  const ids = String(args.ids ?? "").split(",").filter(Boolean);
  if (!ids.length) throw new Error("--ids が必要です");
  const source = args.local ? localSource() : await remoteSource();
  const byId = new Map(source.resorts.map(resort => [resort.id, resort]));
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
    let loaded;
    try {
      loaded = await source.load(id);
    } catch (error) {
      console.log(`! ${id}: ${error.message}`);
      continue;
    }
    const { conditions } = loaded;
    // いまの今季の営業する期間（オープン・休止・終了の一言を書くときに、ここから動かす）
    const operatingPeriods = source
      .periodsOf(id)
      .filter(period => inSeason(period, now.slice(0, 10)))
      .map(({ startDate, endDate, label, editorKind }) => ({ startDate, endDate, label, editorKind }));
    const base = { resortId: id, resortName: resort.nameJa, shortName: resort.shortName ?? null, detectedAt: now, firstLook: true, published: [], operatingPeriods };
    const comment = conditions?.comment?.data?.value ?? null;
    const made = [];
    if (comment) {
      const changeId = `${id}-comment-${stamp}`;
      const crossCheck = buildCrossCheck(loaded, "comment");
      await writeFile(path.join(args.run, "changes", `${changeId}.json`), `${JSON.stringify({ changeId, ...base, place: "comment", sourceUrls: conditions.comment.sourceUrls ?? [], before: null, after: plain(comment), newItems: [], crossCheck }, null, 2)}\n`);
      made.push(`コメント ${comment.length}字`);
    }
    const items = Array.isArray(conditions?.news?.data) ? conditions.news.data.slice(0, 5) : [];
    if (items.length) {
      const changeId = `${id}-news-${stamp}`;
      const crossCheck = buildCrossCheck(loaded, "news");
      await writeFile(path.join(args.run, "changes", `${changeId}.json`), `${JSON.stringify({ changeId, ...base, place: "news", sourceUrls: conditions.news.sourceUrls ?? [], before: null, after: null, newItems: items, crossCheck }, null, 2)}\n`);
      made.push(`お知らせ ${items.length}件`);
    }
    console.log(`${id}: ${made.length ? made.join("・") : `${args.local ? "クローラーの結果" : "本番"}にコメントもお知らせの項目も無い`}`);
  }
  if (args.local) console.log("いまの営業する期間は読めていない（[] として作った）。反映の前に periods が本番のいまの期間と比べる");
  console.log(`変化ファイル: ${path.join(args.run, "changes")}`);
}

/** 出典のページを開き、メニューや関係の薄い欄も含めて、画面に出ている文をそのまま保存する */
async function read(args) {
  if (!args.run || !args.change) throw new Error("--run <dir> と --change <changeId> が必要です");
  const changePath = path.join(args.run, "changes", `${args.change}.json`);
  if (!existsSync(changePath)) throw new Error(`変化ファイルが無い: ${changePath}`);
  const change = JSON.parse(readFileSync(changePath, "utf8"));
  const listed = [...(change.sourceUrls ?? []), ...(change.newItems ?? []).map(item => item.url)];
  const siteHosts = new Set([...listed, ...crossCheckUrls(change)].map(hostOf));
  const extra = args.url ? [String(args.url)] : [];
  const main = change.place === "comment" ? [...(change.sourceUrls ?? []), ...extra] : extra;
  // 本文つきの項目（公式SNSの投稿）だけの変化は、--url なしで照らし合わせるページだけを読む
  const hasTextItems = (change.newItems ?? []).some(item => item.text);
  if (!main.length && !hasTextItems) throw new Error("お知らせの変化は --url <読む項目のURL> が必要です");
  for (const url of extra) if (!listed.includes(url) && (!hostOf(url) || !siteHosts.has(hostOf(url)))) throw new Error(`変化ファイルに無く、同じ公式サイトのページでもないURL: ${url}`);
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
        const tidy = raw => raw.replace(/[ \t]+/gu, " ").replace(/\n\s*\n+/gu, "\n").trim();
        text = tidy(await page.locator("body").innerText());
        // ページの中の枠（iframe）に入っているお知らせ・営業状況も読む。同じ公式サイトの枠だけ（地図・動画・広告の枠は読まない）
        for (const frame of page.frames()) {
          if (frame === page.mainFrame() || hostOf(frame.url()) !== hostOf(url)) continue;
          const inner = tidy(await frame.locator("body").innerText({ timeout: 5_000 }).catch(() => ""));
          if (inner) text += `\n--- ページの中の枠 ${frame.url()} ---\n${inner}`;
        }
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

/** URL のサイト（www. の有無は同じサイトとして扱う） */
function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./u, "");
  } catch {
    return null;
  }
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
  if (brief.publish !== true) {
    // 載せない判断でも、ページを読んで営業する期間を書くことがある（初めて見るスキー場は必ず）
    const periodLine = checkPeriods(change, brief, pagesText, new Set(), problems, notes);
    return { problems, notes, periodLine };
  }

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
  const periodLine = checkPeriods(change, brief, pagesText, known, problems, notes);
  return { problems, notes, periodLine };
}

/**
 * 営業する期間（operatingPeriods）の検査。差分を1行で返す（期間を書いていない判断は null）。
 * 書くのは、オープン・休止・再開・終了の一言と、初めて見るスキー場（firstLook）。ほかの判断でも、ページを読んで分かったなら書ける。
 */
function checkPeriods(change, brief, pagesText, known, problems, notes) {
  const next = brief.operatingPeriods ?? null;
  const required = change.firstLook === true ? "初めて見るスキー場は、載せなくてもページを読み、いまの営業の姿に合わせて書く" : brief.publish === true && PERIOD_KINDS.has(brief.kind) ? "オープン・休止・再開・終了の一言は、知らせのあとの期間を全部書く" : null;
  if (next === null && !required) return null;
  const now = change.operatingPeriods;
  if (!Array.isArray(now)) {
    problems.push("変化ファイルに operatingPeriods（いまの営業する期間）が無い");
    return null;
  }
  if (!Array.isArray(next)) {
    problems.push(`operatingPeriods が無い（${required ?? "配列で書く"}。変わらなければ、いまの期間をそのまま。期間が無いなら []）`);
    return null;
  }
  // 期間を書く判断は、載せないときも、元のページと照らし合わせるページを読んでいること
  const unread = [...new Set([...(change.place === "comment" ? (change.sourceUrls ?? []) : []), ...crossCheckUrls(change)].map(pageHeader))].filter(header => !pagesText.includes(header));
  if (brief.publish !== true && unread.length) problems.push(`期間を書く前に読むページを読んでいない（read で開く）: ${unread.map(header => header.replace(/^=== | ===$/gu, "")).join(" ")}`);
  if (change.firstLook === true && (typeof brief.operatingCheck !== "string" || brief.operatingCheck.length < 8)) {
    problems.push("operatingCheck（いまの営業の姿: 今季もう開いたか・いま滑れるか・止まっているならいつまで・これから開く日）が無い");
  }
  if (next.length > PERIODS_MAX) problems.push(`operatingPeriods は${PERIODS_MAX}件まで`);
  const today = jstDay(change.detectedAt);
  const from = seasonStart(today);
  const until = addDays(`${Number(from.slice(0, 4)) + 1}-09-01`, -1);
  const nowKeys = new Set(now.map(periodKey));
  const nowDays = new Set(now.flatMap(period => [period.startDate, period.endDate]));
  const original = squash(`${plain(change.after)}\n${pagesText}`);
  let valid = true;
  for (const [index, period] of next.entries()) {
    const at = `operatingPeriods[${index}]`;
    const { startDate = null, endDate = null, label = null, evidence = null, sourceUrl = null } = period ?? {};
    const before = problems.length;
    if ([startDate, endDate].some(day => day !== null && !isDay(day))) problems.push(`${at}: 日付は YYYY-MM-DD か null`);
    else if (startDate === null && endDate === null) problems.push(`${at}: 始まりの日か終わりの日のどちらかを入れる`);
    else if (startDate !== null && endDate !== null && startDate > endDate) problems.push(`${at}: 始まりの日が終わりの日より後`);
    if (label !== null && (typeof label !== "string" || !label.trim() || label.length > PERIOD_LABEL_MAX)) problems.push(`${at}: label は${PERIOD_LABEL_MAX}字までの呼び名か null`);
    if (problems.length > before) {
      valid = false;
      continue;
    }
    if (nowKeys.has(periodKey(period))) continue;
    // 足した・動かした期間には、根拠の原文と出典が要る。期間に付けていなければ、一言の evidence・context と sourceUrl を使う
    // 始まりの日と終わりの日が別の知らせに書いてあるときは、2つの一節を「…」でつないで書ける（それぞれが原文にあること）
    const pieces = typeof evidence === "string" ? evidence.split(/\s*…+\s*/u).filter(Boolean) : [];
    if (evidence !== null && (typeof evidence !== "string" || evidence.length < 4 || !pieces.length || pieces.some(piece => piece.length < 4 || !original.includes(squash(piece))))) {
      problems.push(`${at}: evidence が原文（コメント・読んだページ）に見つからない（続いた一節をそのまま抜き出す。離れた2か所は「…」でつなぐ）`);
    }
    if (evidence === null && brief.publish !== true) problems.push(`${at}: evidence（その日付が書いてある原文の一節）が無い`);
    const source = sourceUrl ?? (brief.publish === true ? brief.sourceUrl : null);
    if (!source) problems.push(`${at}: sourceUrl（その日付が書いてあるページ）が無い`);
    else if (!(change.sourceUrls ?? []).includes(source) && !pagesText.includes(pageHeader(source))) problems.push(`${at}: sourceUrl のページを読んでいない`);
    const dayNumbers = new Set((typeof evidence === "string" ? numbers(evidence) : [...known]).map(Number));
    // 原文に書いてある日か。「本日」は見つけた日。月を書かない告知（「19日より」）は、見つけた月の日として読む
    const written = day =>
      day === today || (dayNumbers.has(Number(day.slice(8))) && (dayNumbers.has(Number(day.slice(5, 7))) || day.slice(0, 7) === today.slice(0, 7)));
    // 休止は「休止の始まり」の前の日が終わり、再開は「休止の終わり」の次の日が始まりになるので、隣の日も見る
    for (const [day, neighbor] of [[startDate, -1], [endDate, 1]]) {
      if (day === null || nowDays.has(day)) continue;
      if (day < from || day > until) problems.push(`${at}: ${day} が今季（${from}〜${until}）の外（年と、昨季の告知でないかを確かめる）`);
      else if (!written(day) && !written(addDays(day, neighbor))) problems.push(`${at}: ${day} が根拠の原文に無い（原文に日付が無いなら動かさず、いまの期間のままにする）`);
    }
  }
  if (!valid) return null;
  if (new Set(next.map(periodKey)).size !== next.length) problems.push("operatingPeriods に同じ期間が2つある");
  const sorted = [...next].sort((a, b) => (a.startDate ?? "").localeCompare(b.startDate ?? ""));
  if (sorted.some((period, index) => index > 0 && (period.startDate === null || sorted[index - 1].endDate === null || period.startDate <= sorted[index - 1].endDate))) {
    notes.push("operatingPeriods の期間どうしが重なっている");
  }
  // 期間で決まる今日の営業・休業を、クローラーが最後に見たコース・リフトと見比べる（夜は公式が全部を閉じた表示に戻すことがあるので、目安）
  const counts = [change.crossCheck?.courses, change.crossCheck?.lifts].filter(Boolean);
  if (next.length && counts.length) {
    const running = counts.some(count => count.open + count.partial > 0);
    const openToday = next.some(period => (period.startDate ?? "") <= today && today <= (period.endDate ?? "9999"));
    if (openToday && !running) notes.push("期間では今日は営業だが、クローラーが見たコース・リフトは全部閉じている（営業時間のあとの表示でないかを確かめる）");
    if (!openToday && running) notes.push("期間では今日は休業だが、クローラーが見たコース・リフトに動いているものがある");
  }
  const diff = periodDiff(now, next);
  const human = now.some(period => period.editorKind !== "skill") ? "（人が入れた期間がある。反映は管理画面で）" : "";
  return diff.added.length || diff.removed.length ? `期間: ${diffText(diff)}${human}` : `期間: 変わらない（${periodsText(next)}）`;
}

/** 変化ファイルと判断ファイルの組を順に読み、検査する */
function loadJudgments(run) {
  const changesDir = path.join(run, "changes");
  const out = [];
  for (const file of existsSync(changesDir) ? readdirSync(changesDir).filter(name => name.endsWith(".json")).sort() : []) {
    const change = JSON.parse(readFileSync(path.join(changesDir, file), "utf8"));
    const briefPath = path.join(run, "briefs", file);
    if (!existsSync(briefPath)) {
      out.push({ change, brief: null, missing: "判断ファイルが無い" });
      continue;
    }
    let brief;
    try {
      brief = JSON.parse(readFileSync(briefPath, "utf8"));
    } catch {
      out.push({ change, brief: null, missing: "判断ファイルが JSON として読めない" });
      continue;
    }
    const pagesPath = path.join(run, "pages", `${change.changeId}.txt`);
    out.push({ change, brief, ...checkBrief(change, brief, existsSync(pagesPath) ? readFileSync(pagesPath, "utf8") : "") });
  }
  return out;
}

function check(args) {
  if (!args.run) throw new Error("--run <dir> が必要です");
  const lines = [];
  let bad = 0;
  for (const { change, brief, missing, problems, notes, periodLine } of loadJudgments(args.run)) {
    if (!brief) {
      lines.push(`! ${change.changeId}: ${missing}`);
      bad++;
      continue;
    }
    bad += problems.length;
    lines.push(`${problems.length ? "!" : " "} ${change.changeId}: ${brief.publish ? `載せる [${brief.kind}・${brief.tone}] ${brief.title} — ${brief.summary}` : `載せない（${brief.reason}）`}`);
    if (periodLine) lines.push(`    ${periodLine}`);
    for (const problem of problems) lines.push(`    ! ${problem}`);
    for (const note of notes) lines.push(`    ? ${note}`);
  }
  if (!lines.length) lines.push("変化ファイルが無い");
  console.log(`${lines.join("\n")}\n\n問題 ${bad} 件`);
  process.exitCode = bad ? 1 : 0;
}

/** 検査を通った判断の営業する期間を、本番のいまの期間と比べて、変わるスキー場の調査ファイルを書く */
async function periods(args) {
  if (!args.run) throw new Error("--run <dir> が必要です");
  const targets = new Map();
  let bad = 0;
  for (const { change, brief, problems } of loadJudgments(args.run)) {
    if (!brief || !Array.isArray(brief.operatingPeriods)) continue;
    if (problems.length) {
      console.log(`! ${change.changeId}: 検査の問題が残っている（check で直してから）`);
      bad++;
      continue;
    }
    const same = targets.get(change.resortId);
    if (same && diffText(periodDiff(same.brief.operatingPeriods, brief.operatingPeriods))) {
      console.log(`! ${change.resortId}: ${same.change.changeId} と ${change.changeId} が違う期間を書いている（どちらも、両方の知らせのあとの期間にそろえる）`);
      same.conflict = true;
      bad++;
      continue;
    }
    if (!same) targets.set(change.resortId, { change, brief });
  }
  if (!targets.size) {
    console.log("営業する期間を書いた判断は無い");
    process.exitCode = bad ? 1 : 0;
    return;
  }
  // --local は本番を読まず、変化ファイルが持っているいまの期間で代える（出典は分からないので空）
  const saved = args.local
    ? [...targets].flatMap(([resortId, { change }]) => change.operatingPeriods.map(period => ({ ...period, resortId, sourceUrl: null, evidence: null })))
    : (await api("operating-periods")).periods;
  const today = jstDay(Date.now());
  const written = [];
  for (const [resortId, { change, brief, conflict }] of targets) {
    if (conflict) continue;
    const now = saved.filter(period => period.resortId === resortId);
    const nowSeason = now.filter(period => inSeason(period, today));
    if (diffText(periodDiff(change.operatingPeriods, nowSeason))) {
      console.log(`! ${resortId}: 変化ファイルを作ったあとに、本番の期間が変わっている（いま ${periodsText(nowSeason)}）。いまの期間に、この知らせの分を管理画面 /admin/operating-status で足す`);
      bad++;
      continue;
    }
    const diff = periodDiff(nowSeason, brief.operatingPeriods);
    if (!diff.added.length && !diff.removed.length) {
      console.log(`  ${resortId}: 変わらない（${periodsText(nowSeason)}）`);
      continue;
    }
    if (now.some(period => period.editorKind !== "skill")) {
      console.log(`? ${resortId}: ${diffText(diff)}\n    人が入れた期間があるので、ファイルは書かない。管理画面 /admin/operating-status で直す（${brief.title ?? brief.reason}）`);
      continue;
    }
    // 変わらない期間と、前のシーズンの期間は、出典ごとそのまま残す。動かした期間の出典は、期間に付けた出典と根拠（無ければ、この一言のもの）
    const byKey = new Map(now.map(period => [periodKey(period), period]));
    const row = ({ startDate = null, endDate = null, label = null }, source) => ({ startDate, endDate, label, sourceUrl: source.sourceUrl ?? null, evidence: source.evidence ? String(source.evidence).slice(0, 2_000) : null });
    const file = {
      resortId,
      checkedAt: today,
      periods: [...now.filter(period => !inSeason(period, today)).map(period => row(period, period)), ...brief.operatingPeriods.map(period => row(period, byKey.get(periodKey(period)) ?? { sourceUrl: period.sourceUrl ?? brief.sourceUrl, evidence: period.evidence ?? brief.evidence }))],
    };
    await mkdir(PERIODS_DIR, { recursive: true });
    await writeFile(path.join(PERIODS_DIR, `${resortId}.json`), `${JSON.stringify(file, null, 2)}\n`);
    console.log(`  ${resortId}: ${diffText(diff)}`);
    written.push(resortId);
  }
  if (written.length) {
    console.log(`\n書いたファイル: ${written.map(id => path.join(PERIODS_DIR, `${id}.json`)).join(" ")}`);
    if (args.local) console.log("本番のいまの期間とは比べていない。本番APIが戻ったら、下の差分を見てから反映する");
    console.log(`本番との差分: mise run operating-periods:publish -- ${written.join(" ")}`);
    console.log(`反映:         mise run operating-periods:publish -- ${written.join(" ")} --apply`);
  }
  process.exitCode = bad ? 1 : 0;
}

/** 本番の変化の箱から、判断待ちの変化を変化ファイルにする */
async function pull(args) {
  if (!args.run) throw new Error("--run <dir> が必要です");
  if (args.detect) {
    const detected = await apiPost("news-watch", { action: "detect" });
    console.log(`比べ直し: ${detected.checked} か所を見て、新しい変化 ${detected.created} 件・足した変化 ${detected.merged} 件`);
  }
  const limit = Number(args.limit) > 0 ? Math.floor(Number(args.limit)) : 20;
  const [{ changes }, { periods: savedPeriods }, { news }] = await Promise.all([api(`news-watch?view=pending&limit=${limit}`), api("operating-periods"), api("resort-news?view=active")]);
  for (const dir of ["changes", "briefs", "pages"]) await mkdir(path.join(args.run, dir), { recursive: true });
  const today = jstDay(Date.now());
  for (const box of changes) {
    const changeId = `${box.resortId}-${box.place}-${box.changeId.slice(-8)}`;
    const changePath = path.join(args.run, "changes", `${changeId}.json`);
    const briefPath = path.join(args.run, "briefs", `${changeId}.json`);
    const before = existsSync(changePath) ? JSON.parse(readFileSync(changePath, "utf8")) : null;
    if (before?.revision === box.revision) {
      console.log(`  ${changeId}: 取り込み済み`);
      continue;
    }
    // 読んだあとに材料が足された変化は、前の判断を捨てて読み直す
    if (before && existsSync(briefPath)) await rm(briefPath);
    const [{ conditions }, courses, lifts] = await Promise.all([
      api(`crawl/current?kind=courses&view=conditions&resortId=${box.resortId}`).catch(() => ({ conditions: null })),
      ...["courses", "lifts"].map(kind => api(`crawl/current?kind=${kind}&view=status&resortId=${box.resortId}`).then(r => r.status).catch(() => null)),
    ]);
    const change = {
      changeId,
      boxId: box.changeId,
      revision: box.revision,
      resortId: box.resortId,
      resortName: box.resortName,
      shortName: box.shortName,
      detectedAt: new Date(new Date(box.detectedAt).getTime() + 9 * 3_600_000).toISOString().replace(/\.\d+Z$/u, "+09:00"),
      firstLook: box.firstLook,
      // いま掲載中の一言（同じ知らせを重ねて書かない。書き直すときは replaces に種類を入れる）
      published: news.filter(item => item.resortId === box.resortId && item.status === "published").map(({ kind, text, body, date, publishedAt }) => ({ kind, title: text, summary: body, eventDate: date, publishedAt })),
      operatingPeriods: savedPeriods
        .filter(period => period.resortId === box.resortId && inSeason(period, today))
        .map(({ startDate, endDate, label, editorKind }) => ({ startDate, endDate, label, editorKind })),
      place: box.place,
      sourceUrls: box.sourceUrls,
      before: box.before,
      after: box.after,
      newItems: box.newItems,
      crossCheck: buildCrossCheck({ conditions, courses, lifts }, box.place),
    };
    await writeFile(changePath, `${JSON.stringify(change, null, 2)}\n`);
    // 公式SNSの投稿は、APIで取った本文が原文。投稿のページは開かず、読んだページとして先に入れる
    const pagesPath = path.join(args.run, "pages", `${changeId}.txt`);
    const saved = existsSync(pagesPath) ? readFileSync(pagesPath, "utf8") : "";
    for (const item of box.newItems.filter(item => item.text && !saved.includes(pageHeader(item.url)))) {
      await appendFile(pagesPath, `${pageHeader(item.url)}\n（公式${SOCIAL_LABELS[item.source] ?? "Instagram"}の投稿 ${item.date ?? ""}）\n${item.text}\n\n`);
    }
    const posts = Object.entries(SOCIAL_LABELS)
      .map(([source, label]) => [label, box.newItems.filter(item => item.source === source).length])
      .filter(([, count]) => count > 0)
      .map(([label, count]) => `${label} ${count}件`)
      .join("・");
    console.log(`${before ? "~" : "+"} ${changeId}: ${box.firstLook ? "初めて見る・" : ""}${box.place === "comment" ? "コメント" : "お知らせ"}${box.newItems.length ? `・項目 ${box.newItems.length}件` : ""}${posts ? `（${posts}）` : ""}${before ? "（材料が足されたので読み直す）" : ""}`);
  }
  if (!changes.length) console.log("判断待ちの変化は無い");
  console.log(`変化ファイル: ${path.join(args.run, "changes")}`);
}

/** 検査を通った判断を本番へ返す */
async function push(args) {
  if (!args.run) throw new Error("--run <dir> が必要です");
  const pushedDir = path.join(args.run, "pushed");
  await mkdir(pushedDir, { recursive: true });
  let bad = 0;
  for (const { change, brief, missing, problems } of loadJudgments(args.run)) {
    if (!change.boxId) continue;
    const donePath = path.join(pushedDir, `${change.changeId}.json`);
    if (existsSync(donePath)) continue;
    if (!brief) {
      console.log(`? ${change.changeId}: ${missing}（箱に残す）`);
      continue;
    }
    if (problems.length) {
      console.log(`! ${change.changeId}: 検査の問題が ${problems.length} 件残っている（check で直してから）`);
      bad++;
      continue;
    }
    const label = brief.publish ? `載せる [${brief.kind}] ${brief.title}` : "載せない";
    if (args.dry) {
      console.log(`  ${change.changeId}: ${label}${Array.isArray(brief.operatingPeriods) ? `・期間 ${periodsText(brief.operatingPeriods)}` : ""}（--dry なので送らない）`);
      continue;
    }
    const result = await apiPost("news-watch", {
      action: "judge",
      changeId: change.boxId,
      revision: change.revision,
      judgment: brief,
      basePeriods: Array.isArray(brief.operatingPeriods) ? (change.operatingPeriods ?? []).map(({ startDate, endDate, label: name }) => ({ startDate, endDate, label: name ?? null })) : null,
    });
    if (result.status === "stale") {
      console.log(`! ${change.changeId}: 読んだあとに材料が足された。pull で読み直して判断し直す`);
      bad++;
      continue;
    }
    if (result.status !== "saved") {
      console.log(`? ${change.changeId}: ${result.status === "already_done" ? "すでに判断済み" : "箱に無い"}`);
      await writeFile(donePath, `${JSON.stringify(result, null, 2)}\n`);
      continue;
    }
    await writeFile(donePath, `${JSON.stringify(result, null, 2)}\n`);
    const newsText = { published: "掲載した", expired: "日付が過ぎていて掲載しなかった", none: "" }[result.news];
    const periodText2 = { none: "", unchanged: "期間は変わらない", saved: "期間を書いた", kept_human: "人が入れた期間があるので期間は書かなかった（管理画面 /admin/operating-status で直す）", stale: "判断のあとに期間が変わっていたので期間は書かなかった（管理画面 /admin/operating-status で確かめる）" }[result.periods];
    const mark = ["kept_human", "stale"].includes(result.periods) ? "?" : " ";
    console.log(`${mark} ${change.changeId}: ${label}${[newsText, periodText2].filter(Boolean).map(text => `・${text}`).join("")}`);
  }
  process.exitCode = bad ? 1 : 0;
}

const SOCIAL_LABELS = { instagram: "Instagram", facebook: "Facebook", threads: "Threads" };
const SOCIAL_ENV = {
  instagram: "INSTAGRAM_GRAPH_USER_ID と INSTAGRAM_GRAPH_TOKEN",
  facebook: "FACEBOOK_GRAPH_TOKEN",
  threads: "THREADS_GRAPH_TOKEN",
};

async function status() {
  const s = await api("news-watch?view=status");
  console.log(`判断待ち ${s.pending} 件（うち初めて見る ${s.pendingFirstLook} 件）・この24時間に判断 ${s.doneLastDay} 件（掲載 ${s.publishedLastDay} 件）`);
  console.log(`見ているスキー場の記録 ${s.watermarks} 件・最後に比べた時刻 ${s.lastDetectedAt ?? "まだ"}`);
  // 古い版のサーバーは socialPlatforms を返さないので、Instagram の設定の有無から作る
  const configured = s.socialPlatforms ?? (s.instagramConfigured ? ["instagram"] : []);
  const missing = Object.entries(SOCIAL_ENV).filter(([source]) => !configured.includes(source));
  console.log(`公式SNS: ${configured.length ? `設定あり（${configured.map(source => SOCIAL_LABELS[source] ?? source).join("・")}）` : "未設定"}${missing.length ? `・未設定 ${missing.map(([source, names]) => `${SOCIAL_LABELS[source]}（${names}）`).join("、")}` : ""}・アカウント ${s.social.accounts} 件（読めない ${s.social.accountsFailing} 件）・この24時間の投稿 ${s.social.postsLastDay} 件・最後の取得 ${s.social.lastFetchedAt ?? "まだ"}`);
}

const args = parseArgs(process.argv.slice(2));
const command = args._[0];
if (command === "sample") await sample(args);
else if (command === "read") await read(args);
else if (command === "check") check(args);
else if (command === "periods") await periods(args);
else if (command === "pull") await pull(args);
else if (command === "push") await push(args);
else if (command === "status") await status();
else {
  console.log("使い方: pull --run <dir> [--limit n] [--detect] | push --run <dir> [--dry] | status | sample --ids a,b --run <dir> [--local] | read --run <dir> --change <changeId> [--url <url>] | check --run <dir> | periods --run <dir> [--local]");
  process.exitCode = 1;
}
