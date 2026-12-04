// 搜尋邏輯：純函式，不碰 DOM。規格見 docs/SPEC.md 4.2。

const NO_BODY = "\\d+(?:條之\\d+|[-－之]\\d+)?";
const NO_ONLY = new RegExp("^第?(\\d+)(?:條)?(?:[-－之](\\d+))?條?$");
const SPLIT = new RegExp("^(.*?)(第?" + NO_BODY + "條?)$");

/** 「第 34-1 條」「34條之1」「34之1」「34-1」→ "34-1"；不是條號回 null。 */
export function normNo(s) {
  const t = String(s ?? "").replace(/\s+/g, "");
  const m = NO_ONLY.exec(t);
  if (!m) return null;
  return m[2] ? `${Number(m[1])}-${Number(m[2])}` : String(Number(m[1]));
}

function squash(s) {
  return String(s ?? "").replace(/\s+/g, "");
}

/** 依正式名稱、簡稱、唯一前綴找法規。找不到或不唯一回 null。 */
export function resolveLaw(text, laws, aliases = {}) {
  const t = squash(text);
  if (!t) return null;
  const exact = laws.find((l) => l.name === t);
  if (exact) return exact;
  if (Object.prototype.hasOwnProperty.call(aliases, t)) {
    const hit = laws.find((l) => l.name === aliases[t]);
    if (hit) return hit;
  }
  const prefixed = laws.filter((l) => l.name.startsWith(t));
  return prefixed.length === 1 ? prefixed[0] : null;
}

/** 解析搜尋框輸入。 */
export function parseQuery(q, laws, aliases = {}, { scopeLaw = false } = {}) {
  const raw = String(q ?? "").trim();
  if (!raw) return { type: "empty" };
  const compact = squash(raw);

  const m = SPLIT.exec(compact);
  if (m && m[1]) {
    const law = resolveLaw(m[1], laws, aliases);
    const no = normNo(m[2]);
    if (law && no) return { type: "article", law, no };
  }

  const only = resolveLaw(compact, laws, aliases);
  if (only) {
    const exact = only.name === compact || Object.prototype.hasOwnProperty.call(aliases, compact);
    if (exact) return { type: "law", law: only };
  }

  const terms = [...new Set(raw.split(/\s+/).filter(Boolean))];
  if (scopeLaw && terms.length > 1) {
    // 「民法 定金」：其中一個詞剛好是法規正式名稱或簡稱，就限定在該法搜尋其餘關鍵字。
    for (const t of terms) {
      const law = laws.find((l) => l.name === t) || (Object.prototype.hasOwnProperty.call(aliases, t) ? laws.find((l) => l.name === aliases[t]) : null);
      if (law) return { type: "keyword", terms: terms.filter((x) => x !== t), scope: law };
    }
  }
  return { type: "keyword", terms };
}

/** 每個詞擴成「自己＋同組其他詞」。 */
export function expandTerms(terms, groups = []) {
  return terms.map((term) => {
    const set = [term];
    for (const g of groups) {
      if (g.includes(term)) for (const w of g) if (!set.includes(w)) set.push(w);
    }
    return set;
  });
}

function countOf(text, w) {
  let n = 0;
  for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + w.length)) n++;
  return n;
}

/** 單一條文的相關度分數（越高越前面）：原詞比同義詞重、出現次數、章名命中、短而集中的條文。 */
export function scoreArticle(text, chapter, sets) {
  let score = 0;
  let occ = 0;
  for (const set of sets) {
    let best = 0;
    set.forEach((w, i) => {
      const c = countOf(text, w);
      if (!c) return;
      occ += c;
      best = Math.max(best, (i === 0 ? 4 : 2) + Math.min(c, 3));
    });
    score += best;
    if (chapter && set.some((w) => chapter.includes(w))) score += 3;
  }
  const len = Math.max(text.length, 40);
  return score + Math.min(10, (occ / len) * 300);
}

/** 全文搜尋：每個詞組至少一個詞出現（AND of OR）。rank=true 依相關度排序（同分維持法規、條文順序）。 */
export function search(laws, terms, groups = [], { offset = 0, limit = 50, rank = false } = {}) {
  const sets = expandTerms(terms, groups);
  const hits = [];
  if (!sets.length) return { total: 0, results: [] };
  for (const law of laws) {
    let chapter = "";
    for (const it of law.items || []) {
      if (it.t === "c") {
        chapter = it.text || "";
        continue;
      }
      if (it.t !== "a") continue;
      const text = it.text || "";
      if (!sets.every((set) => set.some((w) => text.includes(w)))) continue;
      hits.push({ lawId: law.id, lawName: law.name, no: it.no, text, chapter, score: rank ? scoreArticle(text, chapter, sets) : 0 });
    }
  }
  if (rank) hits.sort((x, y) => y.score - x.score); // Array.sort 為穩定排序
  return { total: hits.length, results: hits.slice(offset, offset + limit) };
}

/** 把文字切成命中與非命中段；長詞優先、不重疊。 */
export function highlight(text, words) {
  const s = String(text ?? "");
  const ws = [...new Set((words || []).filter(Boolean))].sort((a, b) => b.length - a.length);
  const covered = new Array(s.length).fill(false);
  for (const w of ws) {
    let from = 0;
    for (;;) {
      const i = s.indexOf(w, from);
      if (i < 0) break;
      let free = true;
      for (let k = i; k < i + w.length; k++) {
        if (covered[k]) {
          free = false;
          break;
        }
      }
      if (free) for (let k = i; k < i + w.length; k++) covered[k] = true;
      from = free ? i + w.length : i + 1;
    }
  }
  const out = [];
  let start = 0;
  for (let k = 1; k <= s.length; k++) {
    if (k === s.length || covered[k] !== covered[start]) {
      out.push({ t: s.slice(start, k), hit: covered[start] });
      start = k;
    }
  }
  return s.length ? out : [];
}
