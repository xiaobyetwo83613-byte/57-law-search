import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../site/store.js";

function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m };
}

test("收藏切換", () => {
  S._setStorage(fakeStorage());
  assert.equal(S.isFavorite("L1", "5"), false);
  assert.equal(S.toggleFavorite("L1", "5"), true);
  assert.equal(S.isFavorite("L1", "5"), true);
  assert.equal(S.getFavorites().length, 1);
  assert.equal(S.toggleFavorite("L1", "5"), false);
  assert.equal(S.getFavorites().length, 0);
});

test("最近查過：新的在前、去重、最多 20 筆", () => {
  S._setStorage(fakeStorage());
  for (let i = 0; i < 25; i++) S.addRecent("L1", String(i));
  S.addRecent("L1", "10");
  const r = S.getRecents();
  assert.equal(r.length, 20);
  assert.equal(r[0].no, "10");
  assert.equal(r.filter((x) => x.no === "10").length, 1);
});

test("壞 JSON 當空的", () => {
  const st = fakeStorage();
  st.setItem("ls-fav", "{壞掉");
  st.setItem("ls-recent", '"字串"');
  st.setItem("ls-font", "abc");
  S._setStorage(st);
  assert.deepEqual(S.getFavorites(), []);
  assert.deepEqual(S.getRecents(), []);
  assert.equal(S.getFontStep(), 0);
  assert.equal(S.isDisclaimerAcked(), false);
});

test("storage 丟錯時不崩潰", () => {
  S._setStorage({ getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } });
  assert.deepEqual(S.getFavorites(), []);
  assert.doesNotThrow(() => S.addRecent("L1", "1"));
  assert.doesNotThrow(() => S.toggleFavorite("L1", "1"));
  assert.doesNotThrow(() => S.setFontStep(2));
  S._setStorage(null);
  assert.doesNotThrow(() => S.ackDisclaimer());
});

test("字級與免責已讀", () => {
  S._setStorage(fakeStorage());
  assert.equal(S.getFontStep(), 0);
  S.setFontStep(2);
  assert.equal(S.getFontStep(), 2);
  S.setFontStep(9);
  assert.equal(S.getFontStep(), 0);
  assert.equal(S.isDisclaimerAcked(), false);
  S.ackDisclaimer();
  assert.equal(S.isDisclaimerAcked(), true);
});
