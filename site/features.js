// 畫面功能的純函式（預覽版）。每個功能在 flags.js 有獨立開關。
const DIG = { "〇": 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
export function cnToNum(s) {
  if (/^\d+$/.test(s)) return Number(s);
  let total = 0, cur = 0, seen = false;
  for (const ch of s) {
    if (ch === "千") { total += (cur || 1) * 1000; cur = 0; seen = true; }
    else if (ch === "百") { total += (cur || 1) * 100; cur = 0; seen = true; }
    else if (ch === "十") { total += (cur || 1) * 10; cur = 0; seen = true; }
    else if (ch in DIG) cur = cur * (seen ? 1 : 10) + DIG[ch];
    else return NaN;
  }
  return total + cur;
}
// 「本法／本條例／本細則…」指的是這部法規自己；施行細則裡的「本條例」指母法，所以不連。
const SELF = [["施行細則", "本細則"], ["細則", "本細則"], ["條例", "本條例"], ["辦法", "本辦法"], ["規則", "本規則"], ["標準", "本標準"], ["準則", "本準則"], ["法", "本法"]];
function selfWord(lawName) {
  const hit = SELF.find(([suffix]) => String(lawName || "").endsWith(suffix));
  return hit ? hit[1] : "本法";
}
// 同一部法規內「第X條」「第X條之Y」。前面接別部法規名（如「民法第249條」）不連。
const RE = /第([〇零一二三四五六七八九十百千\d]+)條(?:之([〇零一二三四五六七八九十\d]+))?/g;
export function xrefSegments(text, artNos, lawName = "") {
  const out = []; let last = 0, m;
  const self = selfWord(lawName);
  RE.lastIndex = 0;
  while ((m = RE.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 6), m.index);
    const foreign = /(法|條例|辦法|細則|規則|標準|準則)$/.test(before) && !before.endsWith(self);
    const n = cnToNum(m[1]); const sub = m[2] ? cnToNum(m[2]) : 0;
    const no = sub ? `${n}-${sub}` : String(n);
    if (foreign || !artNos.has(no)) continue;
    if (m.index > last) out.push({ t: text.slice(last, m.index) });
    out.push({ t: m[0], no });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: text.slice(last) });
  return out;
}
// 項：不是以「一、」「（一）」開頭的行就是新的一項；款、目歸前一項。
export function splitParas(text) {
  const paras = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    if (paras.length && /^([一二三四五六七八九十]+、|[（(][一二三四五六七八九十]+[）)]|[\d]+[、.])/.test(line)) paras[paras.length - 1].push(line);
    else paras.push([line]);
  }
  return paras;
}
const RANK = { 編: 1, 章: 2, 節: 3 };
export function buildToc(items) {
  const heads = [];
  items.forEach((it, i) => {
    if (it.t !== "c") return;
    const m = /^第\s*(\S+)\s*(編|章|節)\s*(.*)$/.exec(it.text);
    if (m && RANK[m[2]] <= 2) heads.push({ i, rank: RANK[m[2]], label: it.text.replace(/\s+/g, " ") });
  });
  const arts = (from, to) => items.slice(from, to).filter((x) => x.t === "a").map((x) => x.no);
  heads.forEach((hd, k) => {
    let end = items.length;
    for (let j = k + 1; j < heads.length; j++) if (heads[j].rank <= hd.rank) { end = heads[j].i; break; }
    const a = arts(hd.i, end);
    hd.range = a.length ? (a.length === 1 ? `第 ${a[0]} 條` : `第 ${a[0]}–${a[a.length - 1]} 條`) : "";
  });
  return heads;
}
export function scenarioCopyText(card, ask, lookup, origin) {
  const lines = [ask ? `問：${ask}` : card.title];
  if (ask) lines.push(`主題：${card.title}`);
  if (card.note) lines.push(card.note);
  lines.push("", "相關條文：");
  for (const r of card.refs) lines.push("・" + (r.own ? r.label : lookup(r)));
  lines.push("", `來源：房仲法條 ${origin}（條文以官方公告為準，僅供參考）`);
  return lines.join("\n");
}
