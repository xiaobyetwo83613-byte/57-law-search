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
export function parseQuery(q, laws, aliases = {}) {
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

/** 全文搜尋：每個詞組至少一個詞出現（AND of OR）。法規順序、條文順序。 */
export function search(laws, terms, groups = [], { offset = 0, limit = 50 } = {}) {
  const sets = expandTerms(terms, groups);
  const results = [];
  let total = 0;
  if (!sets.length) return { total, results };
  for (const law of laws) {
    let chapter = "";
    for (const it of law.items || []) {
      if (it.t === "c") {
        chapter = it.text || "";
        continue;
      }
      if (it.t !== "a") continue;
      const text = it.text || "";
      let ok = true;
      for (const set of sets) {
        let any = false;
        for (const w of set) {
          if (text.includes(w)) {
            any = true;
            break;
          }
        }
        if (!any) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      total++;
      if (total > offset && results.length < limit) {
        results.push({ lawId: law.id, lawName: law.name, no: it.no, text, chapter });
      }
    }
  }
  return { total, results };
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
