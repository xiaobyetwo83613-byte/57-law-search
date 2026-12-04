import test from "node:test";
import assert from "node:assert/strict";
import { normNo, resolveLaw, parseQuery, expandTerms, search, highlight } from "../site/search.js";

const laws = [
  { id: "B0000001", name: "民法", items: [] },
  { id: "D0060066", name: "不動產經紀業管理條例", items: [] },
  { id: "D0060001", name: "土地法", items: [] },
  { id: "D0060009", name: "平均地權條例", items: [] },
  { id: "D0060010", name: "平均地權條例施行細則", items: [] },
  { id: "G0340096", name: "土地稅法", items: [] },
];
const aliases = { 民: "民法", 經紀條例: "不動產經紀業管理條例", 土增稅: "土地稅法" };
const groups = [["定金", "訂金"], ["管委會", "管理委員會"]];

test("normNo 各種寫法", () => {
  assert.equal(normNo("第 34-1 條"), "34-1");
  assert.equal(normNo("34條之1"), "34-1");
  assert.equal(normNo("34之1"), "34-1");
  assert.equal(normNo("34-1"), "34-1");
  assert.equal(normNo("第354條"), "354");
  assert.equal(normNo("354"), "354");
  assert.equal(normNo("三五四"), null);
  assert.equal(normNo("民法"), null);
});

test("resolveLaw：正式名、簡稱、唯一前綴、不唯一", () => {
  assert.equal(resolveLaw("民法", laws, aliases).id, "B0000001");
  assert.equal(resolveLaw("經紀條例", laws, aliases).id, "D0060066");
  assert.equal(resolveLaw("不動產經紀", laws, aliases).id, "D0060066");
  assert.equal(resolveLaw("平均地權", laws, aliases), null); // 條例與施行細則都符合
  assert.equal(resolveLaw("土地", laws, aliases), null);
  assert.equal(resolveLaw("不存在", laws, aliases), null);
});

test("parseQuery 條號直跳", () => {
  const cases = [
    ["民法354", "B0000001", "354"],
    ["民 354", "B0000001", "354"],
    ["民法第354條", "B0000001", "354"],
    ["土地法34-1", "D0060001", "34-1"],
    ["土地法34條之1", "D0060001", "34-1"],
    ["經紀條例24-2", "D0060066", "24-2"],
    ["  民法  249  ", "B0000001", "249"],
  ];
  for (const [q, id, no] of cases) {
    const r = parseQuery(q, laws, aliases);
    assert.equal(r.type, "article", q);
    assert.equal(r.law.id, id, q);
    assert.equal(r.no, no, q);
  }
});

test("parseQuery 法規名、關鍵字、空白", () => {
  assert.equal(parseQuery("民法", laws, aliases).type, "law");
  assert.equal(parseQuery("土增稅", laws, aliases).law.id, "G0340096");
  assert.equal(parseQuery("", laws, aliases).type, "empty");
  assert.equal(parseQuery("   ", laws, aliases).type, "empty");
  const k = parseQuery("斡旋金  押金 斡旋金", laws, aliases);
  assert.equal(k.type, "keyword");
  assert.deepEqual(k.terms, ["斡旋金", "押金"]);
  assert.equal(parseQuery("不存在法354", laws, aliases).type, "keyword");
});

test("expandTerms", () => {
  assert.deepEqual(expandTerms(["訂金", "押金"], groups), [["訂金", "定金"], ["押金"]]);
});

const data = [
  {
    id: "L1",
    name: "甲法",
    items: [
      { t: "c", text: "第一章 通則" },
      { t: "a", no: "1", text: "買受人交付定金後，出賣人應加倍返還。" },
      { t: "a", no: "2", text: "押金不得逾二個月租金。" },
      { t: "c", text: "第二章 罰則" },
      { t: "a", no: "3", text: "定金與押金都要記載。" },
    ],
  },
  { id: "L2", name: "乙法", items: [{ t: "a", no: "9", text: "管理委員會得收取押金。" }] },
];

test("search：同義詞、AND、順序、章節", () => {
  const r = search(data, ["訂金"], groups);
  assert.equal(r.total, 2);
  assert.deepEqual(r.results.map((x) => x.no), ["1", "3"]);
  assert.equal(r.results[0].chapter, "第一章 通則");
  assert.equal(r.results[1].chapter, "第二章 罰則");
  assert.equal(r.results[0].lawName, "甲法");

  const both = search(data, ["訂金", "押金"], groups);
  assert.deepEqual(both.results.map((x) => x.no), ["3"]);

  const cross = search(data, ["押金"], groups);
  assert.deepEqual(cross.results.map((x) => x.lawId + ":" + x.no), ["L1:2", "L1:3", "L2:9"]);
  assert.equal(search(data, ["管委會"], groups).total, 1);
  assert.equal(search(data, [], groups).total, 0);
});

test("search：limit 與 offset", () => {
  const r = search(data, ["押金"], groups, { offset: 1, limit: 1 });
  assert.equal(r.total, 3);
  assert.equal(r.results.length, 1);
  assert.equal(r.results[0].no, "3");
});

test("highlight：長詞優先、不重疊、沒命中", () => {
  const segs = highlight("管理委員會與管委會", ["管理委員會", "管委會", "委員"]);
  assert.deepEqual(segs, [
    { t: "管理委員會", hit: true },
    { t: "與", hit: false },
    { t: "管委會", hit: true },
  ]);
  assert.deepEqual(highlight("沒有", ["押金"]), [{ t: "沒有", hit: false }]);
  assert.deepEqual(highlight("", ["押金"]), []);
  assert.equal(highlight("押金押金", ["押金"]).map((s) => s.t).join(""), "押金押金");
});

test("效能：5000 條各 200 字搜兩個詞在 300 毫秒內", () => {
  const filler = "甲乙丙丁戊己庚辛壬癸".repeat(20);
  const items = [];
  for (let i = 0; i < 5000; i++) items.push({ t: "a", no: String(i), text: filler + (i % 50 === 0 ? "定金押金" : "") });
  const big = [{ id: "X", name: "測試法", items }];
  const t0 = performance.now();
  const r = search(big, ["訂金", "押金"], groups);
  const ms = performance.now() - t0;
  assert.equal(r.total, 100);
  assert.ok(ms < 300, `耗時 ${ms.toFixed(1)} 毫秒`);
});

test("parseQuery：法規名＋關鍵字限定該法（旗標關閉時維持原行為）", () => {
  const p = parseQuery("民法 定金", laws, aliases, { scopeLaw: true });
  assert.equal(p.type, "keyword");
  assert.deepEqual(p.terms, ["定金"]);
  assert.equal(p.scope.id, "B0000001");
  const q = parseQuery("土增稅 申報", laws, aliases, { scopeLaw: true });
  assert.equal(q.scope.id, "G0340096");
  assert.deepEqual(q.terms, ["申報"]);
  const off = parseQuery("民法 定金", laws, aliases);
  assert.deepEqual(off.terms, ["民法", "定金"]);
  assert.equal(off.scope, undefined);
  // 前綴不唯一或不是法規名的詞，不當成限定
  assert.equal(parseQuery("平均地權 定金", laws, aliases, { scopeLaw: true }).scope, undefined);
  assert.equal(parseQuery("定金 押金", laws, aliases, { scopeLaw: true }).scope, undefined);
});

test("search rank：原詞多次且集中的條文排前面，同分維持原順序", () => {
  const d = [{ id: "L", name: "測試法", items: [
    { t: "a", no: "1", text: "其他事項" + "甲".repeat(200) + "定金" },
    { t: "c", text: "定金" },
    { t: "a", no: "2", text: "定金應於期滿返還，定金不得超過二個月租金。" },
    { t: "a", no: "3", text: "訂金之返還。" },
  ] }];
  const off = search(d, ["定金"], groups);
  assert.deepEqual(off.results.map((r) => r.no), ["1", "2", "3"]);
  const on = search(d, ["定金"], groups, { rank: true });
  assert.equal(on.total, 3);
  assert.deepEqual(on.results.map((r) => r.no), ["2", "3", "1"]);
});
