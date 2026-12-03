# 任務 C：頁面骨架與樣式

只能新增：`site/index.html`、`site/ink.css`、`site/app.css`、`site/flags.js`。不寫行為程式（行為在任務 D 的 app.js）。外觀照 SPEC 4.8（六組墨線），不用藍色、不用表情符號。

## site/index.html
- `lang="zh-Hant-TW"`、viewport、`theme-color`、`<link rel="manifest" href="/manifest.webmanifest">`、`<link rel="icon" href="/icon.svg">`。
- 樣式：`/ink.css?v=1`、`/app.css?v=1`。程式：`<script type="module" src="/app.js?v=1"></script>`。路徑一律從根目錄 `/` 開始（因為有 `/law/...` 深層網址）。
- 固定的 DOM（app.js 依這些 id 取用，不可改名）：
  - `header#top`：`a#home`（文字「法條速查」，連到 `/`）、`form#searchForm`（`input#q` type=search，placeholder「條號或關鍵字，例：民法354、斡旋金」，`aria-label="搜尋法條"`；`button#searchBtn` 文字「查」）、`button#fontBtn`（文字「字級」）。
  - `div#status`（role=status，提示列，預設 hidden）。
  - `main#view`（內容區，預設放一行「載入中…」）。
  - `footer#foot`：`p#dataDates`（空，app.js 填）、固定文字「資料來源：法務部全國法規資料庫，依政府資料開放授權條款第 1 版（https://data.gov.tw/license）利用。本服務僅供查詢參考，不構成法律意見；條文以主管機關公告為準。」、`button#aboutBtn`「使用說明與免責」。
  - `dialog#disclaimer`：標題「使用前請先閱讀」、SPEC 4.6 的免責全文、`button#ackBtn`「我知道了」。
  - `div#toast`（role=status，預設 hidden）。
  - `<noscript>` 一行白話說明。

## site/ink.css
六組墨線變數（只放 `:root`）：`--bg --fg --muted --card --line-color`，淺色預設 `--bg:#FFFFFF; --fg:#1F1F1F; --muted:#666666; --card:#FAFAF7`；`@media (prefers-color-scheme: dark)` 改 `--bg:#161616; --fg:#EDEDED; --muted:#A8A8A8; --card:#202020`。另放尺寸變數（照抄）：字級 `--ink-fs-note:13px --ink-fs-sub:14px --ink-fs-body:16px --ink-fs-head:18px --ink-fs-title:20px --ink-fs-figure:24px`；圓角 `--ink-r-tag:6px --ink-r-ctl:10px --ink-r-card:12px --ink-r-pill:999px`；間距 `--ink-sp-1:4px … --ink-sp-5:24px`（4、8、12、16、24）；`--ink-btn-lg:52px --ink-btn-md:44px --ink-btn-sm:32px --ink-tap:40px --ink-gutter:16px`；`--ink-line:1px solid var(--fg); --ink-line-soft:1px solid var(--muted)`。標籤粉彩：`--t-buy:#FAD7C0 --t-rent:#CDEBD3 --t-tax:#F8EBB5 --t-land:#CFE1F5 --t-condo:#E2D6F3 --t-agent:#F6D0D6 --t-own:#E4E4E4 --tag-fg:#2B2B2B --hit:#F8EBB5`。字體：`--font-serif:"Noto Serif TC","Source Han Serif TC","Songti TC","PMingLiU",serif; --font-sans:"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif`。

## site/app.css（只讀 ink.css 的變數，字色不寫死）
- `body`：底色 `--bg`、字色 `--fg`、`--font-sans`、16px；`html[data-font="1"]` 整體放大一階、`html[data-font="2"]` 再一階（條文本文 18→20→24）。
- `header#top` sticky 在頂端、底色 `--bg`、下緣 `--ink-line-soft`；搜尋框高 44、圓角 10、黑框；左右留白 16。
- 類別（app.js 會用，全部要定義）：`.section`（區塊）、`.section-title`（宋體粗體 18）、`.card`（卡片，底 `--card`、黑框、圓角 12、間距 12）、`.card-title`（宋體粗體 18）、`.tag`（小標籤：實心粉彩、字色 `--tag-fg`、13px、圓角 6、粗體）與 `.tag-buy .tag-rent .tag-tax .tag-land .tag-condo .tag-agent .tag-own`、`.btn`（次要鈕：底 `--bg`、字 `--fg`、黑框、圓角 10、高 44、宋體粗體）、`.btn-sm`（高 32，可點範圍用 ::before 延伸到 40）、`.btn-primary`（實心：底 `--fg`、字 `--bg`）、`.actions`（按鈕列，換行、間距 8）、`.list`（無框清單）、`.row`（清單列：可點整列、下緣細線、最小高 44，不是按鈕所以無框）、`.row-sub`（第二行，14px `--muted`）、`.art`（一條條文區塊）、`.art-head`（法規名＋條號，宋體粗體 20）、`.chapter`（章節，14px `--muted`）、`.art-text`（條文本文 18、行高 1.8、`white-space:pre-wrap`）、`.hit`（命中標示：底 `--hit`、字 `--tag-fg`）、`.note`（13～14px `--muted` 小字）、`.dates`（日期列 14px `--muted`）、`.empty`（無結果說明）。
- `#status`：提示列，14px，下緣細線；`#toast`：畫面底部置中、實心 `--fg` 底 `--bg` 字、圓角 10。
- `dialog#disclaimer`：最大寬 520、圓角 12、黑框，`::backdrop` 半透明。
- 電腦版（同一檔 `@media (min-width:900px)`）：`main#view`、header 內容、footer 置中、最大寬 760。
- 字級只用六階；最小 13；不加藍色；連結（a）不加底線與框，用粗體表示可點。

## site/flags.js
`export const FLAGS = { scenarioCards: true, recentChanges: true };`

## 驗收
CI 的 JSON／測試照跑即可（本任務無單元測試）。Claude 會用真實頁面在 390、900、1280 寬度截圖檢查。
