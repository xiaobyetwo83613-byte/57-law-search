import test from "node:test";
import assert from "node:assert/strict";
import { cnToNum, xrefSegments, splitParas, buildToc, scenarioCopyText } from "../site/features.js";

test("cnToNum 國字與阿拉伯數字", () => {
  const cases = { 一: 1, 十: 10, 十六: 16, 二十: 20, 二十二: 22, 一百: 100, 一百零一: 101, 三百五十四: 354, 一千四百三十九: 1439, 34: 34 };
  for (const [s, n] of Object.entries(cases)) assert.equal(cnToNum(String(s)), n, s);
  assert.ok(Number.isNaN(cnToNum("甲")));
});

test("xrefSegments 連同法規、不連他法", () => {
  const nos = new Set(["16", "22", "34-1", "249"]);
  const link = (t) => xrefSegments(t, nos, "不動產經紀業管理條例").filter((s) => s.no).map((s) => s.no);
  assert.deepEqual(link("違反第十六條、第二十二條第一項規定"), ["16", "22"]);
  assert.deepEqual(link("依第三十四條之一規定"), ["34-1"]);
  assert.deepEqual(link("依本條例第二十二條辦理"), ["22"]);
  assert.deepEqual(xrefSegments("依本條例第十六條", nos, "平均地權條例施行細則").filter((s) => s.no), []); // 細則的「本條例」指母法
  assert.deepEqual(xrefSegments("依本細則第十六條", nos, "平均地權條例施行細則").filter((s) => s.no).map((s) => s.no), ["16"]);
  assert.deepEqual(link("準用民法第二百四十九條"), []);
  assert.deepEqual(link("第九十九條"), []); // 本法沒有這條就不連
  const segs = xrefSegments("見第十六條。", nos);
  assert.equal(segs.map((s) => s.t).join(""), "見第十六條。");
});

test("splitParas 項、款", () => {
  const t = "定金，適用左列規定：\n一、甲。\n二、乙。\n前項所稱丙。";
  const p = splitParas(t);
  assert.equal(p.length, 2);
  assert.equal(p[0].length, 3);
  assert.equal(splitParas("只有一項").length, 1);
  assert.equal(splitParas("（一）目歸前項\n").length, 1);
});

test("buildToc 編章與條號範圍", () => {
  const items = [
    { t: "c", text: "第 一 編 總則" }, { t: "c", text: "第 一 章 法例" },
    { t: "a", no: "1", text: "x" }, { t: "a", no: "2", text: "x" },
    { t: "c", text: "第 二 章 人" }, { t: "c", text: "第 一 節 自然人" },
    { t: "a", no: "3", text: "x" },
  ];
  const toc = buildToc(items);
  assert.equal(toc.length, 3); // 節不列
  assert.equal(toc[0].range, "第 1–3 條");
  assert.equal(toc[1].range, "第 1–2 條");
  assert.equal(toc[2].range, "第 3 條");
});

test("scenarioCopyText 內容與來源", () => {
  const card = { title: "主題", note: "說明", refs: [{ law: "民法", art: "249", label: "定金" }, { own: true, label: "本站整理" }] };
  const out = scenarioCopyText(card, "客人問？", (r) => `${r.law} 第 ${r.art} 條　${r.label}`, "https://x/");
  assert.match(out, /^問：客人問？\n主題：主題\n說明/);
  assert.match(out, /・民法 第 249 條　定金/);
  assert.match(out, /・本站整理/);
  assert.match(out, /來源：房仲法條 https:\/\/x\//);
});
