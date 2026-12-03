# 任務 E：資料載入、本機儲存、離線

只能新增：`site/data.js`、`site/store.js`、`site/sw.js`、`site/manifest.webmanifest`、`site/icon.svg`、`tests/store.test.mjs`。ES module，不加依賴。規格見 SPEC 4.7。

## site/data.js
`export async function openData({ onUpdate, onStatus })` → `state`
- `state = { version, config, laws }`，`laws` 是 `Map<id, 法規檔物件>`，`version`／`config` 是 `/data/version.json`、`/data/config.json` 的內容（格式 SPEC 3.2、3.3；version 另有 `configHash`）。
- 用 Cache Storage，名稱 `law-data-v1`，鍵用不含查詢字串的路徑（`/data/version.json`、`/data/config.json`、`/data/laws/<id>.json`）。
- 有快取：立刻用快取組出 state 回傳；接著背景更新：`fetch('/data/version.json', {cache:'no-store'})`（8 秒逾時，用 AbortController）→ 比對每部 `hash` 與 `configHash`，只下載變動或新增的（網址加 `?v=<hash>`），刪掉已不存在的；全部成功才寫回快取（先下載完再一次寫），然後 `onUpdate(新 state)`、`onStatus({kind:"updated", generatedAt})`。沒有變動 → `onStatus({kind:"fresh", generatedAt})`。網路失敗 → `onStatus({kind:"offline", generatedAt: 快取的 generatedAt})`，不丟錯。
- 沒有快取：從網路抓 version、config、全部法規（同時最多 6 個請求），寫入快取後回傳；失敗就丟 `Error("第一次使用需要連網下載法規資料，請連網後重新整理。")`。
- 瀏覽器不支援 Cache Storage 時（例如私密模式）：直接用網路資料，不快取，不丟錯。

## site/store.js（localStorage，每次讀寫都 try/catch，壞資料當空的）
- `getFavorites()`／`toggleFavorite(lawId, no)` → 回傳是否已收藏／`isFavorite(lawId, no)`。陣列 `[{lawId,no,at}]`，鍵 `ls-fav`。
- `getRecents()`／`addRecent(lawId, no)`：新的在前、去重、最多 20，鍵 `ls-recent`。
- `getFontStep()`／`setFontStep(n)`：0～2，鍵 `ls-font`。
- `isDisclaimerAcked()`／`ackDisclaimer()`：鍵 `ls-ack`。
- 匯出 `_setStorage(obj)` 讓測試注入假 storage。

## site/sw.js
- `const VERSION = "v1";` 快取 `shell-v1`：預先快取 `/`、`/index.html`、`/ink.css?v=1`、`/app.css?v=1`、`/app.js?v=1`、`/search.js?v=1`、`/data.js?v=1`、`/store.js?v=1`、`/flags.js?v=1`、`/manifest.webmanifest`、`/icon.svg`。
- activate 時刪掉不是 `shell-<VERSION>` 也不是 `law-data-v1` 的快取，並 `clients.claim()`。
- fetch：同源的導覽請求（`request.mode==="navigate"`）→ 先網路（3 秒逾時），失敗回快取的 `/index.html`（所以 `/law/...` 離線也能開）；`/data/` 開頭的請求不攔（交給 data.js）；其他同源 GET → 快取優先，沒有再抓網路。

## site/manifest.webmanifest
名稱「法條速查」、short_name「法條速查」、`start_url: "/"`、`display: "standalone"`、`orientation: "portrait"`、`background_color` 與 `theme_color` 白色、圖示 `/icon.svg`（sizes any、purpose any）。

## site/icon.svg
簡單線條圖示：圓角方形黑框內一個「法」字（宋體粗體），白底黑字，不用藍色。

## 驗收
`node --test tests/` 全綠：store.js 的收藏切換、最近 20 筆上限與去重、壞 JSON 當空的、storage 丟錯時不崩潰。data.js 與 sw.js 由 Claude 在正式網址實測（含離線重開）。
