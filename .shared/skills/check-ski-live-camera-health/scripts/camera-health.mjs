#!/usr/bin/env node
// 登録してあるライブカメラ（resort_live_cameras）を1台ずつ機械的に確かめ、
// 「映る」「映らないと確かめた」「確かめられなかった」に分ける。リポジトリのルートで実行する。
//
//   node .claude/skills/check-ski-live-camera-health/scripts/camera-health.mjs check \
//     [--run <作業ディレクトリ>] [--ids <resortId,...>] [--kinds youtube,image,iframe,video,page] [--no-state]
//     本番は読むだけ。<run>/result.json・summary.md・health.json を書き、
//     手元の状態（src/private/data/maintenance/live-camera-health.json）を更新する
//
//   node .../camera-health.mjs apply --run <作業ディレクトリ> [--apply] [--force]
//     health.json を本番へ送る。既定は「外す・戻す」の差分を見せるだけ。--apply で書く。
//     新しく外す台数が多すぎる（点検した台数の25%超かつ6台以上）ときは止まる。確かめてから --force
//
// 判定（3つに分け、確かめられなかったものでは外さない）
//   ok         映る。外していれば戻す
//   gone       映らないと確かめた（動画が無い・配信が終わった・404・ドメイン失効・画像の更新が止まった）。画面から外す
//   idle       チャンネルのライブ・配信プレーヤーで、いまは配信していないだけ。外さない
//   unverified タイムアウト・拒否・5xx などで確かめられなかった。外さない
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import path from "node:path";
import {
  BROWSER_UA,
  PATHS,
  apiGet,
  hostOf,
  htmlTitle,
  httpProbe,
  listArg,
  loadKnown,
  mapByHost,
  markKnown,
  readJson,
  runCli,
  runDir,
  today,
  writeJson,
  writeResult,
} from "../../maintain-ski-data-weekly/scripts/lib.mjs";

const AREA = "cameras";
const TITLE = "ライブカメラ";
const STATE_FILE = path.join(PATHS.data, "live-camera-health.json");
const DAY = 86_400_000;
/** 画像がこれより長く変わらなければ「更新が止まった」 */
const STALE_DAYS = 14;
/** 確かめられない・配信していない状態がこれより続いたら報告で目立たせる（外しはしない） */
const LONG_UNVERIFIED_DAYS = 21;
const LONG_IDLE_DAYS = 28;
/** 1回で新しく外す台数の上限（点検した台数に対する割合と最低台数） */
const BRAKE_RATIO = 0.25;
const BRAKE_MIN = 5;
const COLLECT = "collect-ski-live-cameras";

const GONE_STATUS = new Set([404, 410]);
const GONE_ERRORS = new Set(["ENOTFOUND", "EAI_NONAME", "ERR_INVALID_URL"]);

const result = (status, reason, extra = {}) => ({ status, reason, ...extra });

/** つながらない・404 などの共通の判定。決められなければ null */
function httpVerdict(probe, what) {
  if (GONE_STATUS.has(probe.status)) return result("gone", `${what}が ${probe.status}（無くなった）`);
  if (probe.status === 0 && GONE_ERRORS.has(probe.error)) return result("gone", `${what}のドメインが引けない（${probe.error}）`);
  if (probe.status === 0) return result("unverified", `${what}につながらない（${probe.error}）`);
  if (probe.status >= 400) return result("unverified", `${what}が ${probe.status}`);
  return null;
}

// ---------- YouTube ----------

const youtubeId = url => {
  try {
    const u = new URL(url);
    if (u.hostname === "youtu.be") return u.pathname.slice(1, 12) || null;
    if (u.searchParams.get("v")) return u.searchParams.get("v");
    return /^\/(?:embed|live|shorts)\/([\w-]{11})/u.exec(u.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
};

/** 続けて開きすぎて YouTube に止められた（google.com/sorry へ転送・429） */
const youtubeBlocked = probe => probe.status === 429 || /google\.com\/sorry/u.test(probe.finalUrl ?? "");
const BLOCKED = () => result("unverified", "YouTube に連続アクセスを止められた（時間を空けて再点検）");

async function checkYoutubeVideo(camera) {
  const id = youtubeId(camera.url);
  if (!id) return result("unverified", "動画IDを読めない");
  const watch = `https://www.youtube.com/watch?v=${id}`;
  const oembed = await httpProbe(`https://www.youtube.com/oembed?url=${encodeURIComponent(watch)}&format=json`);
  if (youtubeBlocked(oembed)) return BLOCKED();
  if (oembed.status === 404 || oembed.status === 400) return result("gone", "動画が無い（削除・非公開）");
  if (oembed.status !== 200 && oembed.status !== 401) return result("unverified", `YouTube の確認が ${oembed.status || oembed.error}`);
  const page = await httpProbe(watch, { maxBytes: 4_000_000 });
  if (youtubeBlocked(page)) return BLOCKED();
  if (page.status !== 200 || !page.html) return result("unverified", `動画のページが ${page.status || page.error}`);
  const html = page.html;
  const embedOff = /"playableInEmbed":false/u.test(html) || oembed.status === 401;
  if (/"isLiveNow":true/u.test(html)) return result("ok", "配信中", { embedOff });
  if (/"isUpcoming":true/u.test(html)) return result("idle", "配信の予定だけ（まだ始まっていない）", { embedOff });
  if (/"isLiveContent":true/u.test(html) || /"liveBroadcastDetails"/u.test(html)) return result("gone", "配信が終わった（配信ごとに動画IDが変わる。チャンネルのライブURLへ）");
  if (/"videoDetails"/u.test(html)) return result("gone", "ライブ配信ではない動画");
  if (/"status":"(?:ERROR|UNPLAYABLE|LOGIN_REQUIRED)"/u.test(html)) return result("gone", "動画を再生できない（削除・非公開・年齢制限）");
  return result("unverified", "動画のページを読めない");
}

async function checkYoutubeChannel(camera) {
  const page = await httpProbe(camera.url, { maxBytes: 4_000_000 });
  if (youtubeBlocked(page)) return BLOCKED();
  const http = httpVerdict(page, "チャンネル");
  if (http) return http;
  if (/"isLiveNow":true/u.test(page.html ?? "")) return result("ok", "配信中");
  if (!/ytInitialData/u.test(page.html ?? "")) return result("unverified", "チャンネルのページを読めない");
  return result("idle", "いまは配信していない");
}

const isYoutube = url => /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//u.test(url);
const isChannelLive = url => /youtube\.com\/(?:channel\/UC[\w-]+|@[^/]+|c\/[^/]+|user\/[^/]+)\/live\/?$/u.test(url);

// ---------- 静止画 ----------

/** 画像を取る。referer を付けると、配信元のページから読んだのと同じ形になる */
async function fetchImage(url, referer) {
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": BROWSER_UA, Accept: "image/avif,image/webp,image/*,*/*;q=0.8", ...(referer ? { Referer: referer } : {}) },
      signal: AbortSignal.timeout(25_000),
    });
    const type = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const buf = r.ok ? Buffer.from(await r.arrayBuffer()) : Buffer.alloc(0);
    if (!r.ok) await r.body?.cancel().catch(() => {});
    return { status: r.status, type, bytes: buf.length, sha256: createHash("sha256").update(buf).digest("hex"), lastModified: r.headers.get("last-modified") };
  } catch (error) {
    const code = error?.name === "TimeoutError" ? "timeout" : (error?.cause?.code ?? String(error?.message ?? "error").slice(0, 60));
    return { status: 0, error: code };
  }
}

const isImage = probe => probe.status === 200 && /^image\//u.test(probe.type) && probe.bytes > 0;

async function checkImage(camera, state) {
  let probe = await fetchImage(camera.url);
  const http = httpVerdict(probe, "画像");
  if (http) return http;
  // 他のサイトからの表示を断る配信元（空や別のページが返る）。配信元のページから読めば映るなら、カメラは生きている
  let hotlinkBlocked = false;
  if (!isImage(probe) && camera.pageUrl) {
    const viaPage = await fetchImage(camera.url, `${new URL(camera.pageUrl).origin}/`);
    if (isImage(viaPage)) {
      probe = viaPage;
      // 空の応答がときどき混じるだけの配信元（webaccel の show.php など）を、断られたと取り違えない。
      // 参照元なしでもう一度取り、それでも画像にならないときだけ「断る」とする
      hotlinkBlocked = !isImage(await fetchImage(camera.url));
    }
  }
  if (probe.type === "image/svg+xml") return result("gone", "画像の代わりに図（SVG）が返る");
  if (!isImage(probe)) return result("unverified", `画像ではなく ${probe.type || "不明な種類"}（${probe.bytes}バイト）が返る`);
  const prev = state?.sha === probe.sha256 ? state : null;
  const shaSince = prev?.shaSince ?? today();
  const extra = { sha: probe.sha256, shaSince, hotlinkBlocked };
  if (prev && Date.now() - Date.parse(shaSince) > STALE_DAYS * DAY) return result("gone", `画像が ${shaSince} から変わっていない（更新が止まった）`, extra);
  const modified = Date.parse(probe.lastModified ?? "");
  if (modified && Date.now() - modified > STALE_DAYS * DAY) return result("gone", `画像の更新日時が ${new Date(modified + 9 * 3_600_000).toISOString().slice(0, 10)}（更新が止まった）`, extra);
  return result("ok", "画像が届く", extra);
}

// ---------- 配信プレーヤー ----------

/** SKIDAY のプレーヤー（https://skiday.app/<id>/<imei>/embed）。プレーヤーが読む公開のJSONで、最後に撮った時刻を見る */
async function checkSkiday(camera) {
  const imei = /\/(\d{10,})\/embed\/?$/u.exec(new URL(camera.url).pathname)?.[1];
  if (!imei) return null;
  let body;
  try {
    const r = await fetch(`https://api.skiday.app/api/camera_detail?imei=${imei}`, { headers: { Origin: "https://skiday.app", Referer: "https://skiday.app/" }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return result("unverified", `SKIDAY が ${r.status}`);
    body = await r.json();
  } catch (error) {
    return result("unverified", `SKIDAY の応答を読めない（${error?.name ?? "error"}）`);
  }
  if (!body.camera) return result("gone", `SKIDAY にカメラが無い（${body.error ?? "camera null"}）`);
  const captured = Math.max(0, ...(body.camera.cameraImage?.images ?? []).map(i => Number(i.capturedAt) || 0)) * 1000;
  // プレーヤーには「表示できる画像がありません」と出る（シーズン前・停止中）。画像が出たら次の点検で戻す
  if (!captured) return result("gone", "SKIDAY に表示できる画像が無い（シーズン前・停止中）");
  const last = new Date(captured + 9 * 3_600_000).toISOString().slice(0, 10);
  if (Date.now() - captured > STALE_DAYS * DAY) return result("gone", `SKIDAY の最後の画像が ${last}（更新が止まった）`);
  return result("ok", `最後の画像 ${last}`);
}

async function checkPlayer(camera) {
  if (hostOf(camera.url) === "skiday.app") {
    const skiday = await checkSkiday(camera);
    if (skiday) return skiday;
  }
  const probe = await httpProbe(camera.url);
  const http = httpVerdict(probe, "プレーヤー");
  if (http) return http;
  // CamStreamer は配信が止まると題が「Stream isn’t live now.」になる
  if (/isn.t live now/iu.test(htmlTitle(probe.html))) return result("idle", "いまは配信していない（プレーヤーの表示）");
  return result("ok", "プレーヤーが開ける");
}

async function checkPage(url, what) {
  const probe = await httpProbe(url);
  return httpVerdict(probe, what) ?? result("ok", `${what}が開ける`);
}

/** 1台ぶん。映像そのものを確かめ、ページだけのカメラはそのページを確かめる */
async function checkCamera(camera, state) {
  if (camera.kind === "youtube" || isYoutube(camera.url)) return isChannelLive(camera.url) ? checkYoutubeChannel(camera) : checkYoutubeVideo(camera);
  if (camera.kind === "image") return checkImage(camera, state);
  if (camera.kind === "iframe") return checkPlayer(camera);
  if (camera.kind === "video") return checkPage(camera.url, "映像");
  return checkPage(camera.url, "カメラのページ");
}

// ---------- check ----------

async function check(args) {
  const dir = runDir(args, "camera-health");
  const ids = listArg(args.ids);
  const kinds = listArg(args.kinds);
  const { cameras: all } = await apiGet("live-cameras");
  const cameras = all.filter(c => c.isPublished && (!ids || ids.includes(c.resortId)) && (!kinds || kinds.includes(c.kind)));
  assert(cameras.length, "点検するカメラがありません（--ids を確かめてください）");
  const saved = await readJson(STATE_FILE, { cameras: {} });
  const checkedAt = new Date().toISOString();
  console.error(`ライブカメラ ${cameras.length}台を点検 → ${dir}`);

  // 映像そのもの（同じホストへは2本ずつ）
  const byKey = new Map(cameras.map(c => [`${c.url}#${c.id}`, c]));
  // YouTube は続けて開くと止められるので、1台に2回（確認と動画のページ）開く分、間を広く空ける
  const verdicts = await mapByHost(
    [...byKey.keys()],
    key => {
      const camera = byKey.get(key);
      return checkCamera(camera, saved.cameras[camera.id]).catch(error => result("unverified", `点検の失敗（${String(error?.message ?? error).slice(0, 80)}）`));
    },
    { hosts: 20, perHost: 2, gapMs: 800 },
  );
  // 公式ページ（リンク先）。映像が見られても、リンクが切れていれば集め直しへ回す
  const pageUrls = [...new Set(cameras.map(c => c.pageUrl).filter(Boolean))];
  const pages = await mapByHost(pageUrls, url => httpProbe(url));

  const findings = [];
  const results = [];
  const nextState = { updatedAt: checkedAt, cameras: {} };
  const counts = { ok: 0, gone: 0, idle: 0, unverified: 0 };
  for (const camera of cameras) {
    const v = verdicts.get(`${camera.url}#${camera.id}`);
    counts[v.status]++;
    const prev = saved.cameras[camera.id];
    const since = prev?.status === v.status && prev?.url === camera.url ? prev.since : today();
    nextState.cameras[camera.id] = { resortId: camera.resortId, url: camera.url, status: v.status, since, ...(v.sha ? { sha: v.sha, shaSince: v.shaSince } : {}) };
    results.push({ id: camera.id, status: v.status, reason: v.status === "ok" ? null : v.reason.slice(0, 300) });

    const base = { id: camera.resortId, name: camera.name, url: camera.url };
    const hidden = Boolean(camera.hiddenAt);
    const days = Math.floor((Date.parse(today()) - Date.parse(since)) / DAY);
    if (v.status === "gone") findings.push({ ...base, severity: hidden ? "low" : "medium", code: hidden ? "still-hidden" : "gone", message: `${hidden ? "外したまま: " : "画面から外す: "}${v.reason}` });
    else if (v.status === "ok" && hidden) findings.push({ ...base, severity: "info", code: "restored", message: "映るようになった（戻す）" });
    else if (v.status === "idle") findings.push({ ...base, severity: days >= LONG_IDLE_DAYS ? "medium" : "info", code: days >= LONG_IDLE_DAYS ? "idle-long" : "idle", message: `${v.reason}${days ? `（${since} から）` : ""}` });
    else if (v.status === "unverified") findings.push({ ...base, severity: days >= LONG_UNVERIFIED_DAYS ? "medium" : "low", code: days >= LONG_UNVERIFIED_DAYS ? "unverified-long" : "unverified", message: `${v.reason}${days ? `（${since} から）` : ""}` });
    if (v.hotlinkBlocked && camera.embedPolicy === "allowed") findings.push({ ...base, severity: "medium", code: "hotlink-blocked", message: "配信元が他のサイトからの画像の表示を断る（このアプリでは映らない。embedPolicy を unavailable へ）" });
    if (v.embedOff && camera.embedPolicy === "allowed") findings.push({ ...base, severity: "medium", code: "embed-off", message: "YouTube 側で埋め込みが無効（embedPolicy を unavailable へ）" });
    const page = camera.pageUrl ? pages.get(camera.pageUrl) : null;
    const pageVerdict = page && httpVerdict(page, "公式ページ");
    if (pageVerdict?.status === "gone") findings.push({ ...base, severity: "medium", code: "page-gone", message: pageVerdict.reason, url: camera.pageUrl });
  }

  markKnown(findings, await loadKnown(AREA));
  const recollect = [...new Set(findings.filter(f => !f.known && ["gone", "idle-long", "embed-off", "hotlink-blocked", "page-gone"].includes(f.code)).map(f => f.id))];
  const changes = results.filter(r => {
    const camera = cameras.find(c => c.id === r.id);
    return (r.status === "gone" && !camera.hiddenAt) || (r.status === "ok" && camera.hiddenAt);
  }).length;
  const handoff = [];
  if (changes) handoff.push({ skill: "check-ski-live-camera-health", what: `見られないカメラを画面から外す・戻す（apply --run ${dir} --apply）`, ids: [...new Set(findings.filter(f => ["gone", "restored"].includes(f.code)).map(f => f.id))] });
  if (recollect.length) handoff.push({ skill: COLLECT, what: "映らない・配信していない・埋め込めない・公式ページ切れのカメラのURLを集め直す", ids: recollect });

  await writeJson(path.join(dir, "health.json"), { checkedAt, results });
  if (!args["no-state"]) await writeJson(STATE_FILE, nextState);
  await writeResult(dir, {
    area: AREA,
    title: TITLE,
    checked: cameras.length,
    findings,
    handoff,
    notes: [`映る ${counts.ok}・映らない ${counts.gone}・配信していない ${counts.idle}・確かめられない ${counts.unverified}（公開中のカメラだけ。非公開は見ない）`, `画面の変化: 外す・戻す ${changes}台（apply で反映）`],
  });
}

// ---------- apply ----------

async function apiPost(p, body) {
  const base = process.env.API_BASE_URL?.trim().replace(/\/+$/u, "");
  const token = process.env.API_BEARER_TOKEN?.trim();
  assert(base && token, "API_BASE_URL と API_BEARER_TOKEN が必要です（.env.local）");
  const r = await fetch(`${base}/api/admin/${p}`, { method: "POST", body: JSON.stringify(body), headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, redirect: "error", signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`データAPI HTTP ${r.status} ${(await r.text().catch(() => "")).slice(0, 300)}`);
  return r.json();
}

async function apply(args) {
  assert(args.run && args.run !== true, "--run <作業ディレクトリ>（check の出力先）を指定してください");
  const { checkedAt, results } = await readJson(path.join(args.run, "health.json"));
  const { cameras } = await apiGet("live-cameras");
  const byId = new Map(cameras.map(c => [c.id, c]));
  assert(cameras.every(c => "hiddenAt" in c), "本番がまだ点検の列（hiddenAt）を持っていません。アプリをデプロイしてから反映してください");
  const toHide = results.filter(r => r.status === "gone" && byId.has(r.id) && !byId.get(r.id).hiddenAt);
  const toRestore = results.filter(r => r.status === "ok" && byId.get(r.id)?.hiddenAt);
  const missing = results.filter(r => !byId.has(r.id));
  const label = r => {
    const c = byId.get(r.id);
    return `${c.resortId} ${c.name}${r.reason ? ` — ${r.reason}` : ""}`;
  };
  console.log(`点検 ${checkedAt}（${results.length}台）`);
  console.log(`外す ${toHide.length}台`);
  for (const r of toHide) console.log(`  - ${label(r)}`);
  console.log(`戻す ${toRestore.length}台`);
  for (const r of toRestore) console.log(`  + ${label(r)}`);
  if (missing.length) console.log(`本番に無いカメラ ${missing.length}台（点検後に入れ替わった。送っても無視される）`);
  const limit = Math.max(BRAKE_MIN, Math.floor(results.length * BRAKE_RATIO));
  if (toHide.length > limit && !args.force) {
    console.log(`\n新しく外す台数が多すぎます（${toHide.length}台 > ${limit}台）。点検側の不具合や配信元の一時的な障害でないか確かめ、問題なければ --force を付けてください`);
    process.exitCode = 1;
    return;
  }
  if (!args.apply) {
    console.log("\n差分の確認だけです。本番へ書くには --apply を付けてください");
    return;
  }
  const { result: written } = await apiPost("live-cameras", { checkedAt, results });
  console.log(JSON.stringify(written));
}

runCli(import.meta.url, { check, apply });
