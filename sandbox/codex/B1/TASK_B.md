# 任務 B：搜尋邏輯 site/search.js

只能新增：`site/search.js`、`tests/search.test.mjs`（`node --test`，Node 22，不加依賴）。純函式，不碰 DOM。規格見 SPEC 4.2。

## 匯出
- `normNo(s)`：「第 34-1 條」「34條之1」「34之1」「34-1」「第354條」「三五四」不處理國字（回 null）→ `"34-1"`、`"354"`。
- `resolveLaw(text, laws, aliases)`：laws＝`[{id,name}]`；先比對正式名稱完全相同，再比對 aliases（`{簡稱: 正式名稱}`）取最長，再比對「名稱以 text 開頭」且唯一。回 law 或 null。
- `parseQuery(q, laws, aliases)` → `{type:"article", law, no}`｜`{type:"law", law}`｜`{type:"keyword", terms}`｜`{type:"empty"}`。
  - 條號直跳：去掉空白後符合「法規文字＋可選『第』＋數字＋可選（-數字｜之數字）＋可選『條』」，且法規文字 resolveLaw 得到結果。例：`民法354`、`民 354`、`民法第354條`、`土地法34-1`、`土地法34條之1`、`經紀條例24-2`。
  - 只有法規名（resolveLaw 成功、沒有條號）→ law。
  - 其他：用空白切成 terms（去重、去空字串）。
- `expandTerms(terms, groups)`：groups＝`[["定金","訂金"],…]`；回 `[[term, ...同組其他詞], …]`。
- `search(laws, terms, groups, {offset=0, limit=50})`：laws＝`[{id,name,items}]`（items 格式同 SPEC 3.3）。逐條比對：每個 term 組至少一個詞出現在條文 text 中（AND of OR）。順序＝laws 順序→items 順序。回 `{total, results:[{lawId, lawName, no, text, chapter}]}`，chapter＝該條之前最近的 c 項文字（沒有就空字串）。
- `highlight(text, words)` → `[{t:"文字", hit:false|true}, …]`，words 取 expandTerms 攤平；長詞優先、不重疊。

## 驗收
`node --test tests/` 全綠，涵蓋上面每個例子、同義詞（打「訂金」找到含「定金」的條文）、AND 條件、limit／offset、highlight 不重疊。另加一個效能測試：造 5,000 條各 200 字的假條文，搜尋兩個詞在 300 毫秒內完成。
