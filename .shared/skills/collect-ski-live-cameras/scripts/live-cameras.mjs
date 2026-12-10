// ライブカメラ調査の道具。リポジトリのルートで実行する。
//   status                          全スキー場の進み具合（調査済み・カメラあり・無し・未確認・未着手）
//   prepare --ids a,b --run <dir>   調査の材料（公式サイト・既知のカメラのページ・公式YouTube・前回の結果）を
//                                   <dir>/brief/<id>.json に書く。--next <n> で未着手の先頭 n 件を選ぶ
//   audit   --ids a,b [--run <dir>] 収集ファイルの各カメラを実際に取りに行き、種類・埋め込みの可否・規定の引用を確かめる
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import dotenv from "dotenv";

if (!existsSync("package.json") || !existsSync("src/private")) {
  throw new Error("リポジトリのルート（rusutsu）で実行してください");
}
dotenv.config({ path: ".env.local", quiet: true });
dotenv.config({ quiet: true });

const FILES_DIR = "src/private/data/live-cameras";
const OFFICIAL_LINKS_DIR = "src/private/data/resort-links";
const LOCAL_LINKS_FILE = "src/private/data/SkiResortLinks.json";
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const IMAGE_TYPE = /^image\/(jpeg|png|gif|webp|avif)$/;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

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

const readJson = async (file, fallback = null) =>
  existsSync(file) ? JSON.parse(await readFile(file, "utf8")) : fallback;

async function api(pathAndQuery) {
  const base = process.env.API_BASE_URL?.trim().replace(/\/+$/, "");
  const token = process.env.API_BEARER_TOKEN?.trim();
  if (!base || !token)
    throw new Error(".env.local に API_BASE_URL と API_BEARER_TOKEN が必要です");
  const res = await fetch(`${base}/api/admin/${pathAndQuery}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`データAPI ${pathAndQuery}: HTTP ${res.status}`);
  return res.json();
}

/** 公開の単位のスキー場（結合元は除く）と、リンク文書。本番のデータAPIから読む */
async function loadResorts() {
  const [{ resorts }, { document }] = await Promise.all([
    api("resorts?view=admin"),
    api("documents?key=SkiResortLinks.json"),
  ]);
  return {
    resorts: resorts
      .filter(resort => resort.isActive && !resort.mergedIntoId)
      .map(resort => ({ id: resort.id, nameJa: resort.nameJa, prefecture: resort.prefecture })),
    linksDoc: JSON.parse(document.content),
  };
}

/** 公式リンクの収集で、カメラのページが見つかっているスキー場か（先に調べる） */
const hasKnownCameraPage = id => {
  const file = path.join(OFFICIAL_LINKS_DIR, `${id}.json`);
  if (!existsSync(file)) return false;
  try {
    return (JSON.parse(readFileSync(file, "utf8")).items ?? []).some(
      item => item.type === "liveCamera" && item.status === "found",
    );
  } catch {
    return false;
  }
};

/** まだ調べ終えていないスキー場。カメラのページが分かっているものを先にする */
const pendingIds = resorts => {
  const pending = resorts
    .map(resort => resort.id)
    .filter(id => ["todo", "unchecked", "broken"].includes(statusOfFile(id)));
  return [...pending.filter(hasKnownCameraPage), ...pending.filter(id => !hasKnownCameraPage(id))];
};

const statusOfFile = id => {
  const file = path.join(FILES_DIR, `${id}.json`);
  if (!existsSync(file)) return "todo";
  try {
    return JSON.parse(readFileSync(file, "utf8")).status ?? "todo";
  } catch {
    return "broken";
  }
};

// ---------------------------------------------------------------- status
async function status() {
  const { resorts } = await loadResorts();
  const counts = { found: 0, none: 0, unchecked: 0, todo: 0, broken: 0 };
  const todo = pendingIds(resorts);
  let cameras = 0;
  for (const resort of resorts) {
    const state = statusOfFile(resort.id);
    counts[state] = (counts[state] ?? 0) + 1;
    if (state === "found")
      cameras += JSON.parse(readFileSync(path.join(FILES_DIR, `${resort.id}.json`), "utf8")).cameras.length;
  }
  const known = todo.filter(hasKnownCameraPage).length;
  console.log(
    `全 ${resorts.length} スキー場: カメラあり ${counts.found}（${cameras}台）・無し ${counts.none}・未確認 ${counts.unchecked}・未着手 ${counts.todo}${counts.broken ? `・壊れたファイル ${counts.broken}` : ""}`,
  );
  if (todo.length) console.log(`残り ${todo.length} 件のうち、カメラのページが分かっているもの ${known} 件（先に調べる）`);
  if (todo.length) console.log(`次に調べる: ${todo.slice(0, 12).join(",")}${todo.length > 12 ? ` ほか${todo.length - 12}件` : ""}`);
}

// ---------------------------------------------------------------- prepare
async function prepare(args) {
  const run = args.run;
  if (!run) throw new Error("--run <dir> が必要です");
  const { resorts, linksDoc } = await loadResorts();
  let ids = args.ids ? String(args.ids).split(",").filter(Boolean) : [];
  if (args.next) {
    ids = pendingIds(resorts).slice(0, Number(args.next));
  }
  if (ids.length === 0) throw new Error("--ids a,b か --next <n> が必要です");
  await mkdir(path.join(run, "brief"), { recursive: true });
  await mkdir(FILES_DIR, { recursive: true });
  for (const id of ids) {
    const resort = resorts.find(r => r.id === id);
    if (!resort) {
      console.log(`${id}: 公開中のスキー場にこのIDがありません（結合元・非公開は対象外）`);
      continue;
    }
    const legacy = linksDoc[id] ?? {};
    const official = await readJson(path.join(OFFICIAL_LINKS_DIR, `${id}.json`));
    const knownPages = (official?.items ?? []).filter(item => item.type === "liveCamera");
    const brief = {
      resortId: id,
      nameJa: resort.nameJa,
      prefecture: resort.prefecture,
      officialSites: (legacy.officialSiteUrls ?? []).map(l => l.url),
      // 公式リンクの収集（collect-ski-resort-official-links）が見つけた、カメラのページ。ここから始める
      knownLiveCameraPages: knownPages
        .filter(item => item.status === "found")
        .map(item => ({ url: item.url, label: item.label ?? null, note: item.note ?? null })),
      // 公式リンクの収集で「無い」「調べきれていない」とされていたときの理由
      knownLiveCameraNotes: knownPages
        .filter(item => item.status !== "found")
        .map(item => `${item.status}: ${item.note ?? ""}`),
      officialYoutube: (legacy.youtubeUrls ?? []).map(l => l.url),
      previous: await readJson(path.join(FILES_DIR, `${id}.json`)),
      output: path.join(FILES_DIR, `${id}.json`),
    };
    await writeFile(path.join(run, "brief", `${id}.json`), `${JSON.stringify(brief, null, 2)}\n`);
    console.log(
      `${id}: ${brief.nameJa} 公式 ${brief.officialSites.join(" ") || "（未登録）"} ／ 既知のカメラのページ ${brief.knownLiveCameraPages.length}件${brief.previous ? " ／前回の結果あり" : ""}`,
    );
  }
}

// ---------------------------------------------------------------- audit
/** ページとして読めた応答か（200 のほか、201 などを返すサイトがある） */
const opened = result => result.status >= 200 && result.status < 300;

const normalizeText = text =>
  text
    .normalize("NFKC")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/[\s　]+/g, "");

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, "Accept-Language": "ja" },
    redirect: "follow",
    signal: AbortSignal.timeout(30_000),
  });
  const type = res.headers.get("content-type") ?? "";
  const buffer = Buffer.from(await res.arrayBuffer());
  const charset = /charset=([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(buffer.toString("latin1"))?.[1] ?? "utf-8";
  let text;
  try {
    text = new TextDecoder(charset.toLowerCase()).decode(buffer);
  } catch {
    text = buffer.toString("utf8");
  }
  return { status: res.status, type, text };
}

const youtubeTarget = value => {
  const url = new URL(value);
  const host = url.hostname.replace(/^(www\.|m\.)/, "");
  const parts = url.pathname.split("/").filter(Boolean);
  if (host === "youtu.be") return { video: parts[0] };
  if (url.pathname === "/watch") return { video: url.searchParams.get("v") };
  if (parts[0] === "embed" && parts[1] === "live_stream") return { channel: url.searchParams.get("channel") };
  if (parts[0] === "channel" && parts[2] === "live") return { channel: parts[1] };
  if (["embed", "live", "shorts"].includes(parts[0])) return { video: parts[1] };
  return {};
};

/** YouTube: 動画があり、配信者が埋め込みを許しているか（oEmbed は埋め込み無効の動画に 401 を返す） */
async function checkYoutube(camera, problems, notes) {
  const target = youtubeTarget(camera.url);
  if (target.video && /^[a-zA-Z0-9_-]{11}$/.test(target.video)) {
    const res = await fetch(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${target.video}`)}`,
      { signal: AbortSignal.timeout(30_000) },
    );
    if (res.status === 200) {
      const { title, author_name: author } = await res.json();
      notes.push(`YouTube「${title}」（${author}）`);
      if (camera.embedPolicy === "unavailable")
        problems.push("YouTube は埋め込みを許しています。unavailable の理由を確かめる");
    } else if (res.status === 401 || res.status === 403) {
      if (camera.embedPolicy === "allowed")
        problems.push(`配信者が埋め込みを無効にしています（oEmbed ${res.status}）。unavailable にする`);
    } else problems.push(`動画が見つかりません（oEmbed ${res.status}）。配信が終わってIDが変わった可能性`);
    return;
  }
  if (target.channel && /^UC[a-zA-Z0-9_-]{22}$/.test(target.channel)) {
    notes.push("チャンネルのライブ（その時点の配信が出る）。配信中かは人の目で確かめる");
    return;
  }
  problems.push("埋め込めるURLの形ではありません。動画のURL（watch?v= / live/）か、チャンネルのライブ（/channel/UC…/live）にする");
}

/** 静止画: 画面で出せる形か（参照元なしで取れる・8MB以下）。https は配信元から直接、http はこのアプリの中継で出す */
async function checkImage(camera, problems, notes) {
  const url = new URL(camera.url);
  const blockers = [];
  if (url.protocol !== "https:") notes.push("http なので、画面ではこのアプリの中継を通して出す");
  let res;
  try {
    res = await fetch(camera.url, {
      // Referer を付けずに取れることを確かめる（画面は参照元を送らずに読む）
      headers: { "User-Agent": "Mozilla/5.0" },
      redirect: "follow",
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    blockers.push(`取得できません（${error.message}）`);
  }
  if (res) {
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const bytes = (await res.arrayBuffer()).byteLength;
    if (res.status !== 200) blockers.push(`HTTP ${res.status}`);
    // 標準外の image/jpg は、ブラウザーが直接読む https なら表示できる（http の中継は通さない）
    else if (!IMAGE_TYPE.test(type) && !(type === "image/jpg" && url.protocol === "https:"))
      blockers.push(`画像ではありません（${type || "種類なし"}）`);
    else if (bytes > MAX_IMAGE_BYTES) blockers.push(`大きすぎます（${Math.round(bytes / 1024 / 1024)}MB）`);
    else {
      const modified = res.headers.get("last-modified");
      notes.push(`画像 ${type} ${Math.round(bytes / 1024)}KB${modified ? ` 更新 ${modified}` : ""}`);
      if (modified && Date.now() - new Date(modified).getTime() > 3 * 24 * 3600 * 1000)
        notes.push("3日以上更新されていません（オフシーズンか、止まったカメラ）");
    }
  }
  if (blockers.length && camera.embedPolicy === "allowed")
    problems.push(`${blockers.join("・")}。unavailable にするか、URLを直す`);
  if (!blockers.length && camera.embedPolicy === "unavailable")
    problems.push("画像は取れています。unavailable の理由を確かめる");
}

async function auditFile(id) {
  const file = path.join(FILES_DIR, `${id}.json`);
  const data = await readJson(file);
  if (!data) return { id, lines: [`! 収集ファイルがありません: ${file}`], problems: 1 };
  const lines = [];
  let problemCount = 0;
  const pageCache = new Map();
  const page = async url => {
    if (!pageCache.has(url)) pageCache.set(url, fetchText(url).catch(error => ({ status: 0, type: "", text: "", error: error.message })));
    return pageCache.get(url);
  };
  const quoteFound = async (url, quote) => {
    const result = await page(url);
    if (!opened(result)) return `ページを開けません（${result.error ?? `HTTP ${result.status}`}）`;
    return normalizeText(result.text).includes(normalizeText(quote)) ? null : "引用の文がページにありません（画像・PDF・JSで出る文なら notes に書く）";
  };

  // 規定の調査
  if (data.status === "found") {
    for (const url of data.policy?.checkedUrls ?? []) {
      const result = await page(url);
      if (!opened(result)) {
        problemCount++;
        lines.push(`! 規定のページを開けません: ${url}（${result.error ?? `HTTP ${result.status}`}）`);
      }
    }
    for (const [label, clause] of [
      ["禁止の規定", data.policy?.embed === "prohibited" ? data.policy : null],
      ["一般の文", data.policy?.generalClause],
    ]) {
      if (!clause?.url || !clause?.quote) continue;
      const problem = await quoteFound(clause.url, clause.quote);
      if (problem) {
        problemCount++;
        lines.push(`! ${label}: ${problem} ${clause.url}`);
      } else lines.push(`  ${label}を確認: 「${clause.quote.slice(0, 40)}」 ${clause.url}`);
    }
  }

  for (const camera of data.cameras ?? []) {
    const problems = [];
    const notes = [];
    try {
      if (camera.kind === "youtube") await checkYoutube(camera, problems, notes);
      else if (camera.kind === "image") await checkImage(camera, problems, notes);
      else if (camera.embedPolicy === "allowed")
        notes.push("この種類は画面ではリンクで開きます（プレーヤー未対応）");
      const source = await page(camera.pageUrl);
      if (!opened(source))
        problems.push(`掲載ページを開けません（${source.error ?? `HTTP ${source.status}`}） ${camera.pageUrl}`);
      // 画面の「公式」は、地点名のテキストフラグメントでページの中のカメラの所へ進む
      else if (
        !String(camera.pageUrl).includes("#") &&
        !/youtu/.test(String(camera.pageUrl)) &&
        !normalizeText(source.text).includes(normalizeText(camera.name))
      )
        notes.push("地点名がページの文にありません（「公式」で開いてもカメラの所まで進まない。ページの語に合わせるか、pageUrl に #id を付ける）");
      if (camera.embedPolicy === "prohibited" && camera.policyUrl && camera.policyQuote) {
        const problem = await quoteFound(camera.policyUrl, camera.policyQuote);
        if (problem) problems.push(`禁止の根拠: ${problem} ${camera.policyUrl}`);
      }
      if (camera.lat !== undefined && !(camera.lat > 20 && camera.lat < 46 && camera.lng > 122 && camera.lng < 154))
        problems.push("座標が日本の範囲にありません（緯度と経度の入れ違い？）");
    } catch (error) {
      problems.push(`確認中にエラー: ${error.message}`);
    }
    problemCount += problems.length;
    lines.push(
      `${problems.length ? "!" : " "} ${camera.name} [${camera.kind}/${camera.embedPolicy}${camera.lat !== undefined ? "/座標あり" : ""}] ${camera.url}`,
      ...problems.map(problem => `    ! ${problem}`),
      ...notes.map(note => `      ${note}`),
    );
  }
  if (data.status === "none") lines.push(`  カメラなし（開いたページ ${data.searchedPages?.length ?? 0}件）`);
  if (data.status === "unchecked") lines.push(`  未確認: ${(data.notes ?? []).join(" / ")}`);
  return { id, lines, problems: problemCount };
}

async function audit(args) {
  const ids = String(args.ids ?? "").split(",").filter(Boolean);
  if (ids.length === 0) throw new Error("--ids a,b が必要です");
  let total = 0;
  const report = [];
  for (const id of ids) {
    const result = await auditFile(id);
    total += result.problems;
    const block = [`${id}: 問題 ${result.problems}件`, ...result.lines].join("\n");
    console.log(block);
    report.push(block);
  }
  if (args.run) {
    await mkdir(path.join(args.run, "audit"), { recursive: true });
    await writeFile(path.join(args.run, "audit", `audit-${Date.now()}.txt`), `${report.join("\n\n")}\n`);
  }
  console.log(`\n問題 合計 ${total}件（! の行）`);
  if (total > 0) process.exitCode = 1;
}

const [command, ...rest] = process.argv.slice(2);
const args = parseArgs(rest);
if (command === "status") await status();
else if (command === "prepare") await prepare(args);
else if (command === "audit") await audit(args);
else {
  console.error("使い方: live-cameras.mjs status | prepare (--ids a,b | --next <n>) --run <dir> | audit --ids a,b [--run <dir>]");
  process.exit(1);
}
