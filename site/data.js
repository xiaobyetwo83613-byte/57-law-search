// 法規資料載入：先用手機裡的快取立刻顯示，背景檢查更新，只下載變動的法規。規格見 docs/SPEC.md 4.7。
const CACHE = "law-data-v1";
const VERSION_URL = "/data/version.json";
const CONFIG_URL = "/data/config.json";
const FIRST_LOAD_ERROR = "第一次使用需要連網下載法規資料，請連網後重新整理。";

async function openCache() {
  try { return globalThis.caches ? await caches.open(CACHE) : null; } catch { return null; }
}

async function fetchJson(url, { timeout = 8000, noStore = false } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: noStore ? "no-store" : "default" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  } finally { clearTimeout(timer); }
}

async function fromCache(cache, url) {
  if (!cache) return null;
  const res = await cache.match(url);
  return res ? res.json() : null;
}

function lawPath(entry) { return "/data/" + entry.file; }

async function readState(cache) {
  const version = await fromCache(cache, VERSION_URL);
  const config = await fromCache(cache, CONFIG_URL);
  if (!version || !config) return null;
  const laws = new Map();
  for (const e of version.laws) {
    const law = await fromCache(cache, lawPath(e));
    if (!law) return null; // 快取不完整就當沒有快取
    laws.set(e.id, law);
  }
  return { version, config, laws };
}

async function download(urls, cache, concurrency = 6) {
  const out = new Map();
  let i = 0;
  async function worker() {
    while (i < urls.length) {
      const { key, url, timeout } = urls[i++];
      out.set(key, await fetchJson(url, { timeout }));
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  return out;
}

async function put(cache, url, obj) {
  await cache.put(url, new Response(JSON.stringify(obj), { headers: { "Content-Type": "application/json" } }));
}

/** 全新下載：回傳 state，同時寫入快取（有的話）。 */
async function fresh(cache, version, oldState) {
  const config = oldState && oldState.version.configHash === version.configHash
    ? oldState.config
    : await fetchJson(CONFIG_URL + "?v=" + version.configHash, { timeout: 20000 });
  const need = [];
  const laws = new Map();
  for (const e of version.laws) {
    const old = oldState && oldState.version.laws.find((x) => x.id === e.id);
    if (old && old.hash === e.hash && oldState.laws.has(e.id)) laws.set(e.id, oldState.laws.get(e.id));
    else need.push({ key: e.id, url: lawPath(e) + "?v=" + e.hash, timeout: 30000 });
  }
  const got = await download(need, cache);
  for (const [k, v] of got) laws.set(k, v);
  const state = { version, config, laws };
  if (cache) { // 全部下載成功才一次寫回
    await put(cache, VERSION_URL, version);
    await put(cache, CONFIG_URL, config);
    const keep = new Set([VERSION_URL, CONFIG_URL]);
    for (const e of version.laws) { await put(cache, lawPath(e), laws.get(e.id)); keep.add(lawPath(e)); }
    for (const req of await cache.keys()) {
      const p = new URL(req.url).pathname;
      if (!keep.has(p)) await cache.delete(req);
    }
  }
  return state;
}

export async function openData({ onUpdate = () => {}, onStatus = () => {} } = {}) {
  const cache = await openCache();
  const cached = await readState(cache).catch(() => null);

  if (!cached) {
    let version;
    try { version = await fetchJson(VERSION_URL, { timeout: 20000, noStore: true }); }
    catch { throw new Error(FIRST_LOAD_ERROR); }
    try { return await fresh(cache, version, null); }
    catch { throw new Error(FIRST_LOAD_ERROR); }
  }

  (async () => {
    try {
      const latest = await fetchJson(VERSION_URL, { timeout: 8000, noStore: true });
      const same = latest.generatedAt === cached.version.generatedAt && latest.configHash === cached.version.configHash;
      if (same) return onStatus({ kind: "fresh", generatedAt: cached.version.generatedAt });
      const state = await fresh(cache, latest, cached);
      onUpdate(state);
      onStatus({ kind: "updated", generatedAt: latest.generatedAt });
    } catch {
      onStatus({ kind: "offline", generatedAt: cached.version.generatedAt });
    }
  })();
  return cached;
}
