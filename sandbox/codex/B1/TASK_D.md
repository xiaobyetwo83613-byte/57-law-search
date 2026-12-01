# 任務 D：畫面行為 site/app.js

只能新增：`site/app.js`。前提：任務 B、C、E 已套用到分支上，直接讀那些檔案的匯出與 DOM id／class，不要重寫它們。規格見 SPEC 4.1～4.9。

## 匯入
`./search.js?v=1`（normNo、parseQuery、expandTerms、search、highlight）、`./data.js?v=1`（openData）、`./store.js?v=1`、`./flags.js?v=1`。註冊 `/sw.js`（失敗不影響使用）。

## 路由（History API，pushState；popstate 重畫；站內連結攔截不整頁重載）
- `/`：首頁；有 `?q=` 就當搜尋。
- `/law/<id 或法規名（URL 編碼）>`：整部法規；有 `#<條號>` 就捲到該條並短暫加 `.hit` 底色。
- 未知路徑當首頁。

## 畫面
- 首頁：情境卡片（FLAGS.scenarioCards；每張 `.card`：`.tag-<tag>` 標籤、`.card-title`、note、refs 清單——有 law+art 的是可點列連到 `/law/<id>#<art>`，art 空的連到整部法規，own=true 的前面加 `.tag-own`「本站整理」灰標籤、不可點；refs 指到的法規不在 version.laws 裡（人工匯入尚未完成）時，該列不可點、後面加 `.note`「（原文整理中）」；有 verify 的卡片底部 `.note` 顯示「待核對：…」）→ 近期修法（FLAGS.recentChanges；version.recent，每筆列法規名、修正日（民國＋西元）、變動條號連結）→ 收藏 → 最近查過 → 都沒有時不顯示該區塊。
- 搜尋：parseQuery。article／law 直接導向法規頁；keyword 顯示「找到 N 條」＋結果列（法規名＋條號、chapter、條文前 80 字用 highlight 標 `.hit`），每列連到該條；「顯示更多」每次加 50。0 筆顯示 `.empty`「找不到。可以換個說法，例如『定金』『押金』，或直接打條號『民法249』。」搜尋字串同步到網址 `?q=`（replaceState）。
- 法規頁：`.art-head` 法規名、`.dates`（官方最後修正日：民國 X 年 MM 月 DD 日（YYYY-MM-DD）；本站同步：YYYY-MM-DD HH:mm（台灣時間）；manual 的另標「人工匯入，最後核對日 …」）、官方全文連結（`.btn.btn-sm`「到官方頁面核對」，api 用 law.url，manual 用 sourceUrl）、章節 `.chapter` 與每條 `.art`（id=`a-<no>`；`.art-text` 原文；`.actions`：收藏／取消收藏、複製、該條官方連結；底部 `.note` 免責一行）。條數多（民法 1,439 條）時要順：用 `content-visibility:auto` 或分段插入，首屏 300 毫秒內出現。
- 條號直跳時：捲到該條，畫面頂部顯示「上一條／下一條」按鈕列。每次開到某條就 `addRecent`。
- 複製：SPEC 4.4 格式，`navigator.clipboard.writeText`，失敗改用隱藏 textarea＋execCommand；完成顯示 toast「已複製」。
- 字級鍵：0→1→2→0 循環，設在 `document.documentElement.dataset.font`，存 store。
- 免責：第一次（未 ack）開 `dialog#disclaimer`，按「我知道了」ack；`#aboutBtn` 可再打開。
- `#status`：openData 的 onStatus——updated：「法規資料已更新到 YYYY-MM-DD HH:mm（台灣時間）」顯示 5 秒後隱藏；offline：「離線中，使用 YYYY-MM-DD HH:mm（台灣時間）的資料」持續顯示；fresh：不顯示。onUpdate 時重畫目前頁面。openData 丟錯：`#view` 顯示錯誤訊息原文與「重新整理」按鈕。
- `#dataDates`：「官方資料截至 …；本站同步 …（台灣時間）」。
- 時間轉台灣時間用 `Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',…})` 自組 YYYY-MM-DD HH:mm。
- 所有動態文字用 textContent，不用 innerHTML 塞資料。

## 驗收
CI 全綠；Claude 在正式網址 390／900／1280 寬度實測條號直跳 5 例、關鍵字 5 例、12 張卡片每個連結、收藏、複製、字級、離線重開。
