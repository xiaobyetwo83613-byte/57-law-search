// 畫面行為：路由、首頁、搜尋、法規頁、收藏、複製、字級、免責、離線提示。規格見 docs/SPEC.md。
import { parseQuery, expandTerms, search, highlight } from "./search.js?v=3";
import { openData } from "./data.js?v=3";
import * as store from "./store.js?v=3";
import { FLAGS } from "./flags.js?v=3";
import { xrefSegments, splitParas, buildToc, scenarioCopyText } from "./features.js?v=3";

const $ = (id) => document.getElementById(id);
const view = $("view");
let data = null; // { version, config, laws }
let shown = 50;

// ---------- 小工具 ----------
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(kid));
  return e;
}
const pad = (n) => String(n).padStart(2, "0");

function twTime(iso) {
  const parts = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date(iso));
  const g = (t) => parts.find((p) => p.type === t)?.value ?? "";
  const hh = g("hour") === "24" ? "00" : g("hour");
  return `${g("year")}-${g("month")}-${g("day")} ${hh}:${g("minute")}`;
}

function rocDate(s) {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(s || "").replace(/[-/]/g, ""));
  if (!m) return s || "未提供";
  return `民國 ${Number(m[1]) - 1911} 年 ${m[2]} 月 ${m[3]} 日（${m[1]}-${m[2]}-${m[3]}）`;
}

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 2000);
}

function setStatus(msg, autoHideMs) {
  const s = $("status");
  clearTimeout(setStatus._t);
  if (!msg) { s.hidden = true; return; }
  s.textContent = msg;
  s.hidden = false;
  if (autoHideMs) setStatus._t = setTimeout(() => (s.hidden = true), autoHideMs);
}

// 日期標示：有官方修正日就寫修正日；人工匯入的沒有修正日，改寫公告生效日，不寫「未提供」。
function dateLabel(x, long = false) {
  if (x.modified) return long ? `官方最後修正：${rocDate(x.modified)}` : `修正 ${rocDate(x.modified)}`;
  if (x.effective) return long ? `官方公告生效：${rocDate(x.effective)}` : `生效 ${rocDate(x.effective)}`;
  return long ? "官方日期：未提供" : "日期未提供";
}

// ---------- 資料查找 ----------
const lawEntries = () => data.version.laws;
function findLaw(key) {
  const k = decodeURIComponent(key || "");
  const e = lawEntries().find((x) => x.id === k || x.name === k);
  return e ? data.laws.get(e.id) : null;
}
const lawByName = (name) => lawEntries().find((x) => x.name === name);
const articleUrl = (law, no) => law.source === "manual" || !/^[A-Z]\d+$/.test(law.id)
  ? law.sourceUrl || law.url || "https://law.moj.gov.tw/"
  : `https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=${law.id}&flno=${no}`;
const lawUrl = (law) => law.url || law.sourceUrl || "https://law.moj.gov.tw/";
// 條號顯示：一般法規「第 N 條」；人工匯入的應記載/不得記載事項「應記載事項 第 N 點」
const noLabel = (no) => {
  const m = /^([應不])(\d+)(?:-(\d+))?$/.exec(String(no ?? ""));
  return m ? `${m[1] === "應" ? "應記載事項" : "不得記載事項"} 第 ${m[2]} 點${m[3] ? "之 " + m[3] : ""}` : `第 ${no} 條`;
};
const lawPath = (id, no) => "/law/" + encodeURIComponent(id) + (no ? "#" + no : "");

function navigate(url, replace = false, state = null) {
  if (replace) history.replaceState(state, "", url);
  else history.pushState(state, "", url);
  render();
}
let pendingCard = null; // 從法條頁回到首頁時要捲到的情境卡

// ---------- 首頁 ----------
function lawRow(name, no, sub, cardId) {
  const e = lawByName(name);
  const label = no ? `${name} ${noLabel(no)}` : name;
  if (!e) return h("li", { class: "row" }, label, h("span", { class: "row-sub", text: "（原文整理中）" }));
  return h("li", {}, h("a", { class: "row", href: lawPath(e.id, no), "data-nav": "", "data-from": cardId || null }, label,
    sub ? h("span", { class: "row-sub", text: sub }) : null));
}

function snippet(lawId, no) {
  const law = data.laws.get(lawId);
  const it = law && law.items.find((x) => x.t === "a" && x.no === no);
  return it ? it.text.replace(/\s+/g, " ").slice(0, 40) + (it.text.length > 40 ? "…" : "") : "";
}

// 收藏的條文在收藏之後被偵測到修正，才算「近期修法」
function changedSince(x) {
  if (!FLAGS.favChangeAlert) return null;
  return (data.version.recent || []).find((r) => r.id === x.lawId && [...(r.changed || []), ...(r.added || [])].includes(x.no) && (!x.at || r.detectedAt > x.at)) || null;
}
function savedList(title, items) {
  const rows = items
    .map((x) => {
      const law = data.laws.get(x.lawId);
      if (!law) return null;
      const ch = title === "收藏" ? changedSince(x) : null;
      return h("li", {}, h("a", { class: "row", href: lawPath(x.lawId, x.no), "data-nav": "" },
        `${law.name} ${noLabel(x.no)}`,
        ch ? h("span", { class: "tag tag-tax chg-tag", text: "近期修法" }) : null,
        ch ? h("span", { class: "row-sub", text: `官方 ${rocDate(ch.modified)} 修正；本站 ${twTime(ch.detectedAt)} 偵測。請重新核對條文。` }) : null,
        h("span", { class: "row-sub", text: snippet(x.lawId, x.no) })));
    })
    .filter(Boolean);
  if (!rows.length) return null;
  return h("section", { class: "section" }, h("h2", { class: "section-title", text: title }), h("ul", { class: "list" }, rows));
}

function renderHome() {
  document.title = "房仲法條｜不動產法規與常用條文，免登入手機查詢";
  const frag = document.createDocumentFragment();
  const sc = data.config.scenarios;
  const cards = Array.isArray(sc) ? sc : (sc && sc.cards) || [];
  if (FLAGS.scenarioCards && cards.length) {
    frag.append(h("section", { class: "section" },
      h("h2", { class: "section-title", text: "常見情境" }),
      cards.map(scenarioCard)));
  }
  const recent = data.version.recent || [];
  if (FLAGS.recentChanges && recent.length) {
    frag.append(h("section", { class: "section" },
      h("h2", { class: "section-title", text: "近期修法" }),
      h("ul", { class: "list" }, recent.slice(0, 8).map((r) => {
        const e = data.version.laws.find((x) => x.id === r.id);
        const nos = [...(r.changed || []), ...(r.added || [])];
        return h("li", { class: "row" },
          e ? h("a", { href: lawPath(e.id), "data-nav": "", text: r.name }) : r.name,
          h("span", { class: "row-sub", text: `官方修正 ${rocDate(r.modified)}；本站偵測 ${twTime(r.detectedAt)}（台灣時間）` }),
          nos.length ? h("span", { class: "row-sub" }, "異動條號：", nos.slice(0, 12).map((n, i) =>
            [i ? "、" : "", e ? h("a", { href: lawPath(e.id, n), "data-nav": "", text: n }) : n])) : null);
      }))));
  }
  const fav = savedList("收藏", store.getFavorites());
  const rec = savedList("最近查過", store.getRecents());
  if (fav) frag.append(fav);
  if (rec) frag.append(rec);
  const lawsList = h("section", { class: "section" }, h("h2", { class: "section-title", text: "全部法規" }),
    h("ul", { class: "list" }, lawEntries().map((e) => h("li", {}, h("a", { class: "row", href: lawPath(e.id), "data-nav": "" },
      e.name, h("span", { class: "row-sub", text: `${e.articles} 條；${dateLabel(e)}` }))))));
  frag.append(lawsList);
  view.replaceChildren(frag);
  if (pendingCard) {
    const el = document.querySelector(`[data-card="${pendingCard}"]`);
    pendingCard = null;
    if (el) { el.scrollIntoView({ block: "start" }); window.scrollBy(0, -110); return true; }
  }
  return false;
}

function refLabel(r) {
  return r.own ? r.label : `${r.law}${r.art ? " " + noLabel(r.art) : ""}　${r.label}`;
}
// 說明以「結論：」開頭時，當成這個常見問題的答案，用醒目的區塊顯示
function noteBlock(note) {
  if (!note) return null;
  const m = /^結論：([\s\S]*)$/.exec(note);
  if (!m) return h("p", { class: "note", text: note });
  return h("p", { class: "answer" }, h("strong", { class: "answer-label", text: "答案" }), m[1]);
}
function scenarioCard(c) {
  const ask = FLAGS.askCards && c.ask;
  const copyBtn = FLAGS.copyScenario ? h("button", { class: "btn btn-sm", type: "button", text: "複製整張卡",
    onclick: () => copy(scenarioCopyText(c, ask, refLabel, location.origin + "/")) }) : null;
  return h("div", { class: "card", "data-card": c.id },
    h("span", { class: `tag tag-${c.tag}`, text: tagName(c.tag) }),
    ask ? h("p", { class: "ask-label", text: "客人常這樣問" }) : null,
    h("h3", { class: "card-title", text: ask ? `「${c.ask}」` : c.title }),
    ask ? h("p", { class: "note", text: "主題：" + c.title }) : null,
    noteBlock(c.note),
    h("ul", { class: "list" }, c.refs.map((r) => {
      if (r.own) return h("li", { class: "row" }, h("span", { class: "tag tag-own", text: "本站整理" }), " ", r.label);
      return lawRow(r.law, r.art, r.label, c.id);
    })),
    c.verify ? h("p", { class: "note", text: "待核對：" + c.verify }) : null,
    copyBtn ? h("div", { class: "actions" }, copyBtn) : null);
}

function tagName(tag) {
  return { buy: "買賣", rent: "租賃", tax: "稅費", land: "土地建物", condo: "公寓大廈", agent: "經紀業" }[tag] || "";
}

// ---------- 搜尋結果 ----------
function lawsForSearch() {
  return lawEntries().map((e) => data.laws.get(e.id));
}

function renderSearch(q) {
  const aliases = (data.config.aliases) || {};
  const groups = (data.config.synonyms) || [];
  const refs = lawEntries();
  const p = parseQuery(q, refs, aliases, { scopeLaw: FLAGS.lawScopedSearch });
  if (p.type === "article") return navigate(lawPath(p.law.id, p.no), true);
  if (p.type === "law") return navigate(lawPath(p.law.id), true);
  if (p.type === "empty") return renderHome();
  document.title = `${q}｜房仲法條`;
  const pool = p.scope ? lawsForSearch().filter((l) => l.id === p.scope.id) : lawsForSearch();
  const { total, results } = search(pool, p.terms, groups, { offset: 0, limit: shown, rank: FLAGS.rankedSearch });
  const words = expandTerms(p.terms, groups).flat();
  const frag = document.createDocumentFragment();
  if (FLAGS.askCards) {
    const sc = data.config.scenarios; const cards = (Array.isArray(sc) ? sc : (sc && sc.cards) || []);
    const hit = cards.filter((c) => (c.kw || []).some((k) => q.includes(k))).slice(0, 2);
    if (hit.length) frag.append(h("section", { class: "section" }, h("h2", { class: "section-title", text: "相關情境" }), hit.map(scenarioCard)));
  }
  frag.append(h("p", { class: "note", text: p.scope ? `在「${p.scope.name}」找到 ${total} 條` : `找到 ${total} 條` }));
  if (!total) frag.append(h("p", { class: "empty", text: "找不到。可以換個說法，例如「定金」「押金」，或直接打條號「民法249」。" }));
  const ul = h("ul", { class: "list" });
  for (const r of results) {
    const body = r.text.replace(/\s+/g, " ");
    const first = Math.max(0, Math.min(...words.map((w) => { const i = body.indexOf(w); return i < 0 ? Infinity : i; })) - 20);
    const piece = (first > 0 ? "…" : "") + body.slice(first, first + 90) + (body.length > first + 90 ? "…" : "");
    ul.append(h("li", {}, h("a", { class: "row", href: lawPath(r.lawId, r.no), "data-nav": "" },
      `${r.lawName} ${noLabel(r.no)}`,
      r.chapter ? h("span", { class: "row-sub", text: r.chapter }) : null,
      h("span", { class: "row-sub" }, highlight(piece, words).map((s) => (s.hit ? h("span", { class: "hit", text: s.t }) : s.t))))));
  }
  frag.append(ul);
  if (total > results.length) {
    frag.append(h("div", { class: "actions" }, h("button", { class: "btn", type: "button", text: "顯示更多", onclick: () => { shown += 50; render(); } })));
  }
  view.replaceChildren(frag);
}

// ---------- 法規頁 ----------
function copyText(law, it) {
  return `${law.name} ${noLabel(it.no)}\n${it.text}\n${law.modified ? "修正日期：" + rocDate(law.modified) : "公告生效日：" + rocDate(law.effective)}${law.source === "manual" && law.checkedAt ? "（本站核對日 " + law.checkedAt + "）" : ""}\n資料來源：${law.source === "manual" ? "行政院網站（內政部公告）" : "全國法規資料庫"} ${articleUrl(law, it.no)}`;
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("已複製");
  } catch {
    const ta = h("textarea", { style: "position:fixed;opacity:0" });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    toast(ok ? "已複製" : "複製失敗，請長按條文手動複製");
  }
}

function changeBanner(law, it) {
  const ch = changedSince({ lawId: law.id, no: it.no });
  if (!ch || !store.isFavorite(law.id, it.no)) return null;
  return h("p", { class: "chg-banner" }, h("span", { class: "tag tag-tax", text: "近期修法" }),
    ` 官方 ${rocDate(ch.modified)} 修正這條，請重新核對內容。`);
}
// 一項一段；有兩項以上才標「第 N 項」。條文中的「第X條」連到同法規。
function articleText(law, it, artNos) {
  const paras = FLAGS.paraLabels ? splitParas(it.text) : [];
  const nodes = (text) => FLAGS.articleXref
    ? xrefSegments(text, artNos, law.name).map((s) => s.no ? h("a", { class: "xref", href: lawPath(law.id, s.no), "data-nav": "", text: s.t }) : s.t)
    : [text];
  if (paras.length < 2) return h("p", { class: "art-text" }, nodes(it.text));
  return h("div", { class: "art-paras" }, paras.map((p, i) => h("div", { class: "para" },
    h("span", { class: "para-n", text: `第 ${i + 1} 項` }),
    h("p", { class: "art-text" }, nodes(p.join("\n"))))));
}
function openShare(law, it) {
  const url = location.origin + lawPath(law.id, it.no);
  const msg = `${law.name} ${noLabel(it.no)}\n${it.text.replace(/\s+/g, " ").slice(0, 60)}${it.text.length > 60 ? "…" : ""}\n${url}`;
  const dlg2 = $("share");
  dlg2.replaceChildren(
    h("h2", { class: "section-title", text: `分享 ${law.name} ${noLabel(it.no)}` }),
    h("p", { class: "note", text: "對方打開連結會直接看到這一條。" }),
    h("pre", { class: "share-msg", text: msg }),
    h("div", { class: "actions" },
      h("a", { class: "btn btn-primary", href: "https://line.me/R/msg/text/?" + encodeURIComponent(msg), target: "_blank", rel: "noopener", text: "用 LINE 傳送" }),
      h("button", { class: "btn", type: "button", text: "複製網址", onclick: () => copy(url) }),
      navigator.share ? h("button", { class: "btn", type: "button", text: "其他方式", onclick: () => navigator.share({ title: law.name, text: msg, url }).catch(() => {}) }) : null,
      h("button", { class: "btn", type: "button", text: "關閉", onclick: () => dlg2.close() })));
  try { dlg2.showModal(); } catch { dlg2.setAttribute("open", ""); }
}

function renderLaw(key, no) {
  const law = findLaw(key);
  if (!law) {
    view.replaceChildren(h("p", { class: "empty", text: "找不到這部法規。" }), h("a", { href: "/", "data-nav": "", text: "回首頁" }));
    return;
  }
  document.title = `${law.name}｜房仲法條`;
  const frag = document.createDocumentFragment();
  let backBtn = null; // 從情境卡點進來才有，固定在畫面左下角，捲到哪都看得到
  const from = FLAGS.scenarioBack && history.state && history.state.from;
  const fromCard = from && (data.config.scenarios || []).find((c) => c.id === from);
  if (fromCard) {
    backBtn = h("a", { class: "btn back-fab", href: "/", "data-nav": "", "data-back": fromCard.id, text: "返回常見情境" });
  }
  frag.append(h("h1", { class: "art-head", text: law.name }));
  const gen = data.version.generatedAt;
  frag.append(h("p", { class: "dates", text: dateLabel(law, true) }));
  frag.append(h("p", { class: "dates", text: `本站同步：${twTime(gen)}（台灣時間）` }));
  if (law.source === "manual") frag.append(h("p", { class: "dates", text: `人工匯入，最後核對日 ${law.checkedAt || "未提供"}` }));
  if (law.partial) frag.append(h("p", { class: "note", text: "這部只收錄部分點次（見下方），其餘請看官方全文。" }));
  frag.append(h("div", { class: "actions" }, h("a", { class: "btn btn-sm", href: lawUrl(law), target: "_blank", rel: "noopener", text: "到官方頁面核對" })));

  const toc = FLAGS.lawToc ? buildToc(law.items) : [];
  const tocBox = toc.length >= 3 ? h("details", { class: "toc", id: "toc" },
    h("summary", { class: "btn btn-sm", text: `章節目錄（${toc.length} 項）` }),
    h("ul", { class: "list toc-list" }, toc.map((t) => h("li", {},
      h("a", { class: `row toc-r${t.rank}`, href: "#", "data-toc": "c-" + t.i }, t.label, t.range ? h("span", { class: "row-sub", text: t.range }) : null))))) : null;
  if (tocBox) {
    tocBox.addEventListener("click", (e) => {
      const a2 = e.target.closest("a[data-toc]"); if (!a2) return;
      e.preventDefault(); tocBox.open = false;
      const el = document.getElementById(a2.dataset.toc); if (el) el.scrollIntoView({ block: "start" });
    });
    frag.append(tocBox);
  }
  const arts = law.items.filter((x) => x.t === "a");
  const artNos = new Set(arts.map((x) => x.no));
  const idx = no ? arts.findIndex((x) => x.no === no) : -1;
  if (no && idx >= 0) {
    const prev = arts[idx - 1], next = arts[idx + 1];
    frag.append(h("div", { class: "actions" },
      prev ? h("a", { class: "btn btn-sm", href: lawPath(law.id, prev.no), "data-nav": "", text: `上一${law.source === "manual" ? "點" : "條"}（${prev.no.replace(/^[應不]/, "")}）` }) : null,
      next ? h("a", { class: "btn btn-sm", href: lawPath(law.id, next.no), "data-nav": "", text: `下一${law.source === "manual" ? "點" : "條"}（${next.no.replace(/^[應不]/, "")}）` }) : null));
  } else if (no) {
    frag.append(h("p", { class: "note", text: `這部法規找不到${noLabel(no)}，以下顯示全文。` }));
  }

  const body = document.createDocumentFragment();
  const notes = FLAGS.officialNotes ? ((data.config.officialNotes || {})[law.name] || {}) : {};
  law.items.forEach((it, itemIdx) => {
    if (it.t === "c") { body.append(h("p", { class: "chapter", id: "c-" + itemIdx, text: it.text })); return; }
    if (it.t !== "a") return;
    const fav = store.isFavorite(law.id, it.no);
    const favBtn = h("button", { class: "btn btn-sm", type: "button", text: fav ? "取消收藏" : "收藏" });
    favBtn.addEventListener("click", () => {
      const now = store.toggleFavorite(law.id, it.no);
      favBtn.textContent = now ? "取消收藏" : "收藏";
      toast(now ? "已收藏" : "已取消收藏");
    });
    body.append(h("section", { class: "art", id: "a-" + it.no },
      h("h2", { class: "art-head", text: `${noLabel(it.no)}` }),
      changeBanner(law, it),
      articleText(law, it, artNos),
      h("div", { class: "actions" },
        favBtn,
        h("button", { class: "btn btn-sm", type: "button", text: "複製", onclick: () => copy(copyText(law, it)) }),
        FLAGS.shareArticle ? h("button", { class: "btn btn-sm", type: "button", text: "分享", onclick: () => openShare(law, it) }) : null,
        h("a", { class: "btn btn-sm", href: articleUrl(law, it.no), target: "_blank", rel: "noopener", text: "官方單條" })),
      notes[it.no] ? h("div", { class: "official" }, h("span", { class: "tag tag-land", text: "官方說明（非條文）" }),
        notes[it.no].map((n) => h("a", { class: "row", href: n.url, target: "_blank", rel: "noopener" }, n.title,
          h("span", { class: "row-sub", text: `${n.org}；頁面標示更新 ${n.updated}；僅供參考，以條文為準` })))) : null,
      h("p", { class: "note", text: "本站整理自全國法規資料庫，僅供參考，非法律意見；以官方公告為準。" })));
  });
  frag.append(body);
  if (backBtn) frag.append(backBtn);
  if (tocBox) frag.append(h("button", { class: "btn toc-fab", type: "button", text: "目錄", onclick: () => { tocBox.open = true; tocBox.scrollIntoView({ block: "start" }); } }));
  view.replaceChildren(frag);

  if (no && idx >= 0) {
    store.addRecent(law.id, no);
    const target = document.getElementById("a-" + no);
    if (target) {
      // 條文用 content-visibility 延後排版，高度會在捲動後才確定；再對齊幾次才不會偏掉
      const align = () => target.scrollIntoView({ block: "start" });
      align();
      [60, 200, 500].forEach((ms) => setTimeout(align, ms));
      const text = target.querySelector(".art-text");
      text.classList.add("hit");
      setTimeout(() => text.classList.remove("hit"), 1800);
    }
  } else {
    window.scrollTo(0, 0);
  }
}

// ---------- 路由 ----------
function render() {
  if (!data) return;
  const { pathname, search: qs, hash } = location;
  const params = new URLSearchParams(qs);
  const m = /^\/law\/([^/]+)\/?$/.exec(pathname);
  if (m) return renderLaw(m[1], decodeURIComponent(hash.replace(/^#/, "")) || null);
  const q = (params.get("q") || "").trim();
  $("q").value = q;
  if (q) return renderSearch(q);
  if (!renderHome()) window.scrollTo(0, 0);
}

function renderDates() {
  if (!data) return;
  $("dataDates").textContent = `官方資料截至 ${rocDate((data.version.sourceUpdateDate || "").slice(0, 10).replace(/\//g, "").replace(/^(\d{4})(\d{2})(\d{2}).*/, "$1$2$3"))}；本站同步 ${twTime(data.version.generatedAt)}（台灣時間）`;
}

// ---------- 啟動 ----------
function showError(msg) {
  view.replaceChildren(h("p", { class: "empty", text: msg }),
    h("div", { class: "actions" }, h("button", { class: "btn", type: "button", text: "重新整理", onclick: () => location.reload() })));
}

document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("a[data-nav]");
  if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  shown = 50;
  if (a.dataset.back) pendingCard = a.dataset.back;
  const href = a.getAttribute("href");
  const carry = history.state && history.state.from;
  const keep = a.dataset.from || (carry && /^\/law\//.test(href) ? carry : null);
  navigate(href, false, keep ? { from: keep } : null);
});
window.addEventListener("popstate", render);
$("home").addEventListener("click", (e) => { e.preventDefault(); shown = 50; navigate("/"); });

$("searchForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!data) return;
  const q = $("q").value.trim();
  shown = 50;
  if (!q) return navigate("/");
  const p = parseQuery(q, lawEntries(), data.config.aliases || {});
  if (p.type === "article") return navigate(lawPath(p.law.id, p.no));
  if (p.type === "law") return navigate(lawPath(p.law.id));
  navigate("/?q=" + encodeURIComponent(q));
});

function applyFont() { document.documentElement.dataset.font = String(store.getFontStep()); }
applyFont();
$("fontBtn").addEventListener("click", () => { store.setFontStep((store.getFontStep() + 1) % 3); applyFont(); });

const dlg = $("disclaimer");
function openDisclaimer() { try { dlg.showModal(); } catch { dlg.setAttribute("open", ""); } }
$("aboutBtn").addEventListener("click", openDisclaimer);
$("ackBtn").addEventListener("click", () => { store.ackDisclaimer(); try { dlg.close(); } catch { dlg.removeAttribute("open"); } });
if (!store.isDisclaimerAcked()) openDisclaimer();

function onStatus(s) {
  if (s.kind === "updated") setStatus(`法規資料已更新到 ${twTime(s.generatedAt)}（台灣時間）`, 5000);
  else if (s.kind === "offline") setStatus(`離線中，使用 ${twTime(s.generatedAt)}（台灣時間）的資料`);
  else setStatus("");
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

openData({
  onStatus,
  onUpdate: (state) => { data = state; renderDates(); render(); },
}).then((state) => { data = state; renderDates(); render(); }).catch((err) => showError(err.message));

