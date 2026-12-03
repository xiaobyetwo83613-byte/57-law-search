// 本機儲存（localStorage）。每次讀寫都 try/catch，壞資料當空的。
let storage = null;
try { storage = globalThis.localStorage ?? null; } catch { storage = null; }

/** 測試用：注入假 storage。 */
export function _setStorage(s) { storage = s; }

function read(key, fallback) {
  try {
    const raw = storage && storage.getItem(key);
    if (raw == null) return fallback;
    const v = JSON.parse(raw);
    return v ?? fallback;
  } catch { return fallback; }
}
function write(key, value) {
  try { storage && storage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

const KEY_FAV = "ls-fav", KEY_RECENT = "ls-recent", KEY_FONT = "ls-font", KEY_ACK = "ls-ack";

export function getFavorites() {
  const v = read(KEY_FAV, []);
  return Array.isArray(v) ? v.filter((x) => x && typeof x.lawId === "string" && typeof x.no === "string") : [];
}
export function isFavorite(lawId, no) {
  return getFavorites().some((x) => x.lawId === lawId && x.no === no);
}
/** 切換收藏，回傳切換後是否已收藏。 */
export function toggleFavorite(lawId, no) {
  const list = getFavorites();
  const i = list.findIndex((x) => x.lawId === lawId && x.no === no);
  if (i >= 0) { list.splice(i, 1); write(KEY_FAV, list); return false; }
  list.unshift({ lawId, no, at: new Date().toISOString() });
  write(KEY_FAV, list);
  return true;
}

export function getRecents() {
  const v = read(KEY_RECENT, []);
  return Array.isArray(v) ? v.filter((x) => x && typeof x.lawId === "string" && typeof x.no === "string") : [];
}
/** 新的在前、去重、最多 20 筆。 */
export function addRecent(lawId, no) {
  const list = getRecents().filter((x) => !(x.lawId === lawId && x.no === no));
  list.unshift({ lawId, no, at: new Date().toISOString() });
  write(KEY_RECENT, list.slice(0, 20));
}

export function getFontStep() {
  const n = Number(read(KEY_FONT, 0));
  return n === 1 || n === 2 ? n : 0;
}
export function setFontStep(n) { write(KEY_FONT, n === 1 || n === 2 ? n : 0); }

export function isDisclaimerAcked() { return read(KEY_ACK, false) === true; }
export function ackDisclaimer() { write(KEY_ACK, true); }
