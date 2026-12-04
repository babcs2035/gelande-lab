import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { trailMapProxyUrl } from "../../resort-detail/utils/trailMapUrl";
import { MAPLIBRE_WORKER_URL } from "../maplibre/mapWorkerUrl";

const source = readFileSync("public/map-sw.js", "utf8");
const workerURL = (version: string) =>
  `https://example.com/rusutsu/maplibre/maplibre-gl-worker.mjs?v=${version}`;
function worker(
  fetcher: (request: Request) => Promise<Response>,
  storageBlocked = false,
) {
  // インメモリ保存は同じミリ秒で完了するため、閲覧順を確実に進める。
  let usedAt = Date.now();
  const handlers = new Map<string, (event: unknown) => void>();
  const stores = new Map<string, Map<string, Response>>();
  const clients = new Set<string>();
  const key = (request: Request | string) =>
    typeof request === "string" ? request : request.url;
  const caches = {
    open: async (name: string) => {
      if (storageBlocked) throw new Error("storage blocked");
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return {
        match: async (request: Request | string) =>
          store.get(key(request))?.clone(),
        put: async (request: Request | string, response: Response) => {
          store.set(key(request), response.clone());
        },
        keys: async () => [...store.keys()],
        delete: async (request: Request | string) => store.delete(key(request)),
      };
    },
  };
  runInNewContext(source, {
    self: {
      location: {
        origin: "https://example.com",
        pathname: "/rusutsu/map-sw.js",
      },
      addEventListener: (type: string, handler: (event: unknown) => void) =>
        handlers.set(type, handler),
      clients: {
        claim: async () => {},
        matchAll: async () =>
          [...clients].map(id => ({
            id,
            url: "https://example.com/rusutsu",
            postMessage: () => {},
          })),
      },
    },
    caches,
    fetch: fetcher,
    AbortSignal,
    Request,
    Response,
    Headers,
    URL,
    Date: class extends Date {
      static now() {
        return ++usedAt;
      }
    },
    setTimeout,
    clearTimeout,
  });
  const dispatch = (request: {
    url: string;
    method: string;
    mode: string;
    destination?: string;
  }) => {
    let response: Promise<Response> | undefined;
    handlers.get("fetch")?.({
      request,
      respondWith: (value: Promise<Response>) => {
        response = value;
      },
      waitUntil: (value: Promise<unknown>) => {
        void value.catch(() => {});
      },
    });
    return response;
  };
  const message = async (data: object, clientId = "client-a") => {
    const pending: Promise<unknown>[] = [];
    handlers.get("message")?.({
      source: { url: "https://example.com/rusutsu", id: clientId },
      data,
      waitUntil: (promise: Promise<unknown>) => pending.push(promise),
    });
    await Promise.all(pending);
  };
  return {
    caches,
    dispatch,
    message,
    clients,
    saveHome: () => message({ type: "SAVE_HOME" }),
  };
}
test("管理画面・認証・POST・RSC はキャッシュに介入しない", () => {
  const runtime = worker(async () => {
    throw new Error("must not fetch");
  });
  for (const [path, method, mode] of [
    ["/rusutsu/admin", "GET", "navigate"],
    ["/rusutsu/login", "GET", "navigate"],
    ["/rusutsu/a/b", "GET", "navigate"],
    ["/rusutsu/api/auth/session", "GET", "cors"],
    ["/rusutsu", "POST", "cors"],
    ["/rusutsu?_rsc=a", "GET", "cors"],
  ]) {
    assert.equal(
      runtime.dispatch({ url: `https://example.com${path}`, method, mode }),
      undefined,
    );
  }
});
test("圏外で末尾スラッシュの有無とスキー場クエリを問わず保存画面を開く", async () => {
  const runtime = worker(async () => {
    throw new TypeError("offline");
  });
  const cache = await runtime.caches.open("rusutsu-map-v1-home");
  await cache.put(
    "https://example.com/rusutsu",
    new Response("saved map", { headers: { "Content-Type": "text/html" } }),
  );
  for (const path of [
    "/rusutsu",
    "/rusutsu/?resort=rusutsu-resort",
    "/rusutsu/rusutsu-resort",
  ]) {
    const result = await runtime.dispatch({
      url: `https://example.com${path}`,
      method: "GET",
      mode: "navigate",
    });
    assert.equal(await result?.text(), "saved map");
  }
});
test("サーバー障害でも保存済み画面を残す", async () => {
  const runtime = worker(async () => new Response("error", { status: 503 }));
  const cache = await runtime.caches.open("rusutsu-map-v1-home");
  await cache.put("https://example.com/rusutsu", new Response("saved map"));
  const response = await runtime.dispatch({
    url: "https://example.com/rusutsu",
    method: "GET",
    mode: "navigate",
  });
  assert.equal(await response?.text(), "saved map");
});
test("保存した地理院タイルは圏外でも使える", async () => {
  const runtime = worker(async () => {
    throw new TypeError("offline");
  });
  const url = "https://cyberjapandata.gsi.go.jp/xyz/pale/14/1/2.png";
  await (await runtime.caches.open("rusutsu-map-v1-tiles")).put(
    url,
    new Response("tile"),
  );
  const response = await runtime.dispatch({ url, method: "GET", mode: "cors" });
  assert.equal(await response?.text(), "tile");
});

test("中継したゲレンデマップは同じ URL で圏外でも使え，PDF は画像として保存しない", async () => {
  const origin = "https://example.com";
  const image = new URL(trailMapProxyUrl("https://example.org/map.png"), origin)
    .href;
  const document = new URL(trailMapProxyUrl("https://example.org/map"), origin)
    .href;
  let online = true;
  const runtime = worker(async request => {
    assert.ok(online, "offline images must be read from the cache");
    assert.equal(request.credentials, "omit");
    return request.url === image
      ? new Response("image", { headers: { "content-type": "image/png" } })
      : new Response("pdf", { headers: { "content-type": "application/pdf" } });
  });
  await (await runtime.caches.open("rusutsu-map-v1-home")).put(
    `${origin}/rusutsu`,
    new Response("home"),
  );
  await runtime.message({
    type: "SAVE_DETAIL",
    id: "test",
    images: [image, document],
    tiles: [],
    complete: true,
  });
  online = false;
  const result = await runtime.dispatch({
    url: image,
    method: "GET",
    mode: "no-cors",
    destination: "image",
  });
  assert.equal(await result?.text(), "image");
  assert.equal(
    await (await runtime.caches.open("rusutsu-map-v1-images")).match(document),
    undefined,
  );
});

test("保存禁止でもオンラインの画面とスクリプトを読み込める", async () => {
  const runtime = worker(async () => new Response("online"), true);
  for (const [path, mode] of [
    ["/rusutsu", "navigate"],
    ["/rusutsu/_next/static/chunks/app.js", "cors"],
  ]) {
    const response = await runtime.dispatch({
      url: `https://example.com${path}`,
      method: "GET",
      mode,
    });
    assert.equal(await response?.text(), "online");
  }
});
test("保存 HTML に圧縮ヘッダーや RSC 用 Vary を持ち越さない", async () => {
  const runtime = worker(
    async () =>
      new Response("<html>map</html>", {
        headers: {
          "content-type": "text/html",
          "content-encoding": "gzip",
          "content-length": "100",
          vary: "RSC",
          "x-content-type-options": "nosniff",
        },
      }),
  );
  await runtime.saveHome();
  const response = await (
    await runtime.caches.open("rusutsu-map-v1-home")
  ).match("https://example.com/rusutsu");
  assert.equal(await response?.text(), "<html>map</html>");
  assert.equal(response?.headers.has("content-encoding"), false);
  assert.equal(response?.headers.has("content-length"), false);
  assert.equal(response?.headers.has("vary"), false);
  assert.equal(response?.headers.get("x-content-type-options"), "nosniff");
});

test("保存済みでも通信できれば最新の画面を開く", async () => {
  const runtime = worker(async () => new Response("latest"));
  await (await runtime.caches.open("rusutsu-map-v1-home")).put(
    "https://example.com/rusutsu",
    new Response("saved"),
  );
  const response = await runtime.dispatch({
    url: "https://example.com/rusutsu",
    method: "GET",
    mode: "navigate",
  });
  assert.equal(await response?.text(), "latest");
});

test("旧い未バージョンのworkerキャッシュは現行URLに一致しない", async () => {
  const runtime = worker(async () => {
    throw new TypeError("offline");
  });
  const assets = await runtime.caches.open("rusutsu-map-v1-assets");
  await assets.put(
    "https://example.com/rusutsu/maplibre/maplibre-gl-worker.mjs",
    new Response("old worker"),
  );
  const request = {
    url: `https://example.com${MAPLIBRE_WORKER_URL}`,
    method: "GET",
    mode: "cors",
  };
  const response = runtime.dispatch(request);
  assert.ok(response);
  await assert.rejects(response);
});

test("応答しない通信でも待ち時間後に保存画面を開く", async () => {
  const runtime = worker(() => new Promise(() => {}));
  await (await runtime.caches.open("rusutsu-map-v1-home")).put(
    "https://example.com/rusutsu",
    new Response("saved"),
  );
  const response = await runtime.dispatch({
    url: "https://example.com/rusutsu",
    method: "GET",
    mode: "navigate",
  });
  assert.equal(await response?.text(), "saved");
});

test("詳細保存の途中失敗を記録し、取得済みタイルを残して不足分を再試行する", async () => {
  let fail = true;
  const urls = [1, 2, 3].map(
    x => `https://cyberjapandata.gsi.go.jp/xyz/pale/14/${x}/2.png`,
  );
  const requests: string[] = [];
  const runtime = worker(async request => {
    requests.push(request.url);
    if (request.url === urls[2] && fail) throw new Error("offline");
    return new Response("tile");
  });
  await (await runtime.caches.open("rusutsu-map-v1-home")).put(
    "https://example.com/rusutsu",
    new Response("saved"),
  );
  const data = {
    type: "SAVE_DETAIL",
    id: "test",
    tiles: urls,
    assets: [],
    images: [],
    complete: true,
    minZoom: 14,
    maxZoom: 14,
  };
  await runtime.message(data);
  const meta = await runtime.caches.open("rusutsu-map-v1-meta");
  assert.equal(
    (
      await (
        await meta.match("https://example.com/rusutsu/offline-detail/test")
      )?.json()
    )?.state,
    "failed",
  );
  const tiles = await runtime.caches.open("rusutsu-map-v1-tiles");
  assert.ok(await tiles.match(urls[0]));
  fail = false;
  await runtime.message(data);
  assert.equal(
    (
      await (
        await meta.match("https://example.com/rusutsu/offline-detail/test")
      )?.json()
    )?.state,
    "complete",
  );
  assert.equal(requests.filter(url => url === urls[0]).length, 1);
  await runtime.message({ ...data, complete: false });
  assert.equal(
    (
      await (
        await meta.match("https://example.com/rusutsu/offline-detail/test")
      )?.json()
    )?.state,
    "partial",
  );
});

for (const missing of ["missing.js", "maplibre-gl-worker.mjs"]) {
  test(`新版の起動資産 ${missing} を取得できなければ既存HTMLを置き換えない`, async () => {
    const runtime = worker(async request => {
      if (request.url?.includes(missing))
        return new Response("missing", { status: 404 });
      return new Response(
        `<html><script src="/rusutsu/_next/static/missing.js"></script><meta name="rusutsu-map-worker" content="${MAPLIBRE_WORKER_URL}"></html>`,
        { headers: { "content-type": "text/html" } },
      );
    });
    const cache = await runtime.caches.open("rusutsu-map-v1-home");
    await cache.put(
      "https://example.com/rusutsu",
      new Response("old complete home"),
    );
    await runtime.saveHome();
    assert.equal(
      await (await cache.match("https://example.com/rusutsu"))?.text(),
      "old complete home",
    );
  });
}

test("直近2件の詳細だけ残し、残す詳細と共有するタイルは消さない", async () => {
  const runtime = worker(async () => new Response("saved"));
  await (await runtime.caches.open("rusutsu-map-v1-home")).put(
    "https://example.com/rusutsu",
    new Response("home"),
  );
  const tile = (id: number) =>
    `https://cyberjapandata.gsi.go.jp/xyz/pale/14/${id}/2.png`;
  const shared = tile(0);
  const image = "https://example.org/trail.png";
  const save = async (id: string, tiles: string[], images: string[] = []) => {
    await runtime.message({ type: "SET_VIEW", id });
    await runtime.message({
      type: "SAVE_DETAIL",
      id,
      tiles,
      images,
      complete: true,
    });
  };
  const tiles = await runtime.caches.open("rusutsu-map-v1-tiles");
  const images = await runtime.caches.open("rusutsu-map-v1-images");
  const meta = await runtime.caches.open("rusutsu-map-v1-meta");
  await save("A", [tile(1), shared], [image]);
  await save("B", [tile(2), shared]);
  assert.ok(await tiles.match(tile(1)));
  await save("C", [tile(3)]);
  assert.equal(await tiles.match(tile(1)), undefined);
  assert.equal(await images.match(image), undefined);
  assert.equal(
    await meta.match("https://example.com/rusutsu/offline-detail/A"),
    undefined,
  );
  for (const url of [shared, tile(2), tile(3)])
    assert.ok(await tiles.match(url));
  // 開き直した B は新しくなり、次に消えるのは C。
  await save("B", [tile(2), shared]);
  await save("D", [tile(4)]);
  assert.equal(await tiles.match(tile(3)), undefined);
  for (const url of [shared, tile(2), tile(4)])
    assert.ok(await tiles.match(url));
});

test("25件巡回しても直近2件だけを保存する", async () => {
  const runtime = worker(async () => new Response("saved"));
  await (await runtime.caches.open("rusutsu-map-v1-home")).put(
    "https://example.com/rusutsu",
    new Response("home"),
  );
  for (let i = 0; i < 25; i++) {
    await runtime.message({ type: "SET_VIEW", id: String(i) });
    await runtime.message({
      type: "SAVE_DETAIL",
      id: String(i),
      tiles: [`https://cyberjapandata.gsi.go.jp/xyz/pale/14/${i}/2.png`],
      complete: true,
    });
  }
  assert.equal(
    (await (await runtime.caches.open("rusutsu-map-v1-tiles")).keys()).length,
    2,
  );
});

test("比較などで表示しただけのタイルも圏外で再表示できる", async () => {
  let online = true;
  const runtime = worker(async () => {
    if (!online) throw new TypeError("offline");
    return new Response("tile");
  });
  const url = "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/15/1/2.jpg";
  const request = { url, method: "GET", mode: "cors" };
  assert.equal(await (await runtime.dispatch(request))?.text(), "tile");
  online = false;
  assert.equal(await (await runtime.dispatch(request))?.text(), "tile");
});

test("配備と切り戻しを挟んでも開いている画面の遅延 JS を返す", async () => {
  let version = "a";
  let online = true;
  const runtime = worker(async request => {
    if (!online) throw new TypeError("offline");
    if (String(request.url ?? request).endsWith("/rusutsu"))
      return new Response(
        `<html><script src="/rusutsu/_next/static/chunks/${version}.js"></script><meta name="rusutsu-map-worker" content="/rusutsu/maplibre/maplibre-gl-worker.mjs?v=${version}"></html>`,
        { headers: { "content-type": "text/html" } },
      );
    const url = String(request.url ?? request);
    if (version === "b" && url.endsWith("/lazy.js"))
      return new Response("missing", { status: 404 });
    return new Response(`worker-${version}`);
  });
  const assets = await runtime.caches.open("rusutsu-map-v1-assets");
  const asset = (name: string) =>
    `https://example.com/rusutsu/_next/static/chunks/${name}.js`;
  const workerAsset = (name: string) => workerURL(name);
  await runtime.saveHome();
  // 同じ版の遅延 chunk は残る。
  await runtime.message({ type: "WARM_MAP", assets: [asset("lazy")] });
  await runtime.saveHome();
  assert.ok(await assets.match(asset("a")));
  assert.ok(await assets.match(asset("lazy")));
  assert.equal(
    await (await assets.match(workerAsset("a")))?.text(),
    "worker-a",
  );
  version = "b";
  await runtime.saveHome();
  assert.ok(await assets.match(asset("b")));
  const lazy = await runtime.dispatch({
    url: asset("lazy"),
    method: "GET",
    mode: "cors",
  });
  assert.equal(await lazy?.text(), "worker-a");
  version = "a";
  await runtime.saveHome();
  assert.ok(await assets.match(asset("b")));
  assert.ok(await assets.match(workerAsset("b")));
  online = false;
  const response = await runtime.dispatch({
    url: workerAsset("b"),
    method: "GET",
    mode: "cors",
  });
  assert.equal(await response?.text(), "worker-b");
});

test("容量整理は開いている画面と起動 HTML の資産を残す", async () => {
  const origin = "https://example.com";
  const asset = (name: string): string =>
    `${origin}/rusutsu/_next/static/chunks/${name}.js`;
  const runtime = worker(async request => {
    if (String(request.url ?? request) === `${origin}/rusutsu`)
      return new Response(`<script src="${asset("new-start")}"></script>`, {
        headers: { "content-type": "text/html" },
      });
    return new Response("available");
  });
  const assets = await runtime.caches.open("rusutsu-map-v1-assets");
  const home = await runtime.caches.open("rusutsu-map-v1-home");
  await home.put(
    `${origin}/rusutsu`,
    new Response(`<script src="${asset("old-start")}"></script>`),
  );
  for (const name of [
    "old-start",
    "active-lazy",
    ...Array.from({ length: 598 }, (_, i) => `unused-${i}`),
  ])
    await assets.put(asset(name), new Response(name));
  runtime.clients.add("client-a");

  // 再起動直後や旧クライアントのように，完全な一覧が届く前は削除しない．
  await runtime.message({ type: "WARM_MAP", assets: [asset("active-lazy")] });
  await runtime.saveHome();
  assert.equal(await assets.match(asset("new-start")), undefined);
  assert.ok(await assets.match(asset("unused-0")));

  await runtime.message({
    type: "WARM_MAP",
    assets: [asset("active-lazy")],
    snapshot: true,
  });
  await runtime.saveHome();
  assert.ok(await assets.match(asset("new-start")));
  assert.ok(await assets.match(asset("old-start")));
  assert.ok(await assets.match(asset("active-lazy")));
  assert.equal(await assets.match(asset("unused-0")), undefined);
  runtime.clients.delete("client-a");
  await runtime.dispatch({
    url: asset("extra"),
    method: "GET",
    mode: "cors",
  });
  assert.equal(await assets.match(asset("old-start")), undefined);
  assert.ok(await assets.match(asset("new-start")));
  assert.equal((await assets.keys()).length, 600);
});

test("容量整理が旧 HTML を読んでいる間に起動資産を失う HTML を保存しない", async t => {
  const homeURL = "https://example.com/rusutsu";
  const asset = (name: string): string =>
    `${homeURL}/_next/static/chunks/${name}.js`;
  const html = (name: string): Response =>
    new Response(`<script src="${asset(name)}"></script>`, {
      headers: { "content-type": "text/html" },
    });
  let candidateFetches = 0;
  const runtime = worker(async request => {
    const url = String(request.url ?? request);
    if (url === homeURL) return html("candidate");
    if (url === asset("candidate")) {
      candidateFetches++;
      return new Response("missing", { status: 404 });
    }
    return new Response("extra");
  });
  const home = await runtime.caches.open("rusutsu-map-v1-home");
  const assets = await runtime.caches.open("rusutsu-map-v1-assets");
  await home.put(homeURL, html("old"));
  for (const name of [
    "candidate",
    "old",
    ...Array.from({ length: 598 }, (_, i) => `unused-${i}`),
  ])
    await assets.put(asset(name), new Response(name));

  const reading = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const open = runtime.caches.open;
  let pause = true;
  t.mock.method(runtime.caches, "open", async (name: string) => {
    const cache = await open(name);
    if (name !== "rusutsu-map-v1-home" || !pause) return cache;
    pause = false;
    return {
      ...cache,
      async match(request: string | Request) {
        const saved = await cache.match(request);
        if (saved) {
          const text = saved.text.bind(saved);
          t.mock.method(saved, "text", async () => {
            reading.resolve();
            await resume.promise;
            return text();
          });
        }
        return saved;
      },
    };
  });
  const eviction = runtime.dispatch({
    url: asset("extra"),
    method: "GET",
    mode: "cors",
  });
  await reading.promise;
  const replacement = runtime.saveHome();
  await setImmediate();
  resume.resolve();
  await Promise.all([eviction, replacement]);

  assert.equal(
    await (await home.match(homeURL))?.text(),
    await html("old").text(),
  );
  assert.ok(await assets.match(asset("old")));
  assert.equal(candidateFetches, 1);
});
