# 法條速查 App 規格（第一版）

> 依據：規劃文件 https://claude.ai/artifact/CnwT69RR2ZzShHUNQfarUT（2026-12-02 定案）、情境卡片審閱 https://claude.ai/artifact/XwkS66V3uaeedNM8GdjbhP（12 張全採用）。
> 介面照六組設計系統「六組墨線」（57-RealEstate-AI 的 docs/DESIGN_SYSTEM.md），本 repo 的變數放 `site/ink.css`。
> 本檔由 Claude 維護，Codex 只讀。

## 1. 範圍

- 免登入、可離線的 PWA 靜態站，部署 Cloudflare Pages 免費方案。
- 收錄 `config/laws.json` 列的法規（比照不動產經紀人考科＋現場必備，約 29 部）。不收地方自治條例。
- 第一版不做 AI 問答、不做登入、沒有資料庫。收藏、最近查過、字級、免責已讀都存在手機本機（localStorage）。

## 2. 目錄

| 路徑 | 內容 | 誰改 |
|---|---|---|
| `config/` | 收錄清單、簡稱、同義詞、情境卡片、人工匯入的法規 | Claude／使用者 |
| `scripts/build_data.py` | 官方 JSON → 本站資料 | Codex |
| `site/` | 網站本體（Cloudflare Pages 的輸出目錄） | Codex |
| `site/data/` | 建置產物，排程自動產生並提交 | 排程 |
| `tests/` | 離線測試（Python unittest、node --test） | Codex |
| `tools/` | 實測、派工套用工具 | Claude |
| `.github/workflows/` | 排程、CI、派工套用 | Claude |

## 3. 資料

### 3.1 來源

全國法規資料庫 API：`https://law.moj.gov.tw/api/ch/law/json`（法律）、`/api/ch/order/json`（命令），各回一個 ZIP，內含一個 JSON。欄位名稱以 `tools/probe_moj.py` 實測結果為準（見 docs/STATE.md 的實測紀錄）。

API 沒有的法規（例如部分「應記載及不得記載事項」）放 `config/manual/<法規名>.json`，格式同 3.3 的單部法規檔，另加 `checkedAt`（人工核對日，ISO 8601）與 `sourceUrl`（官方公告頁）。

### 3.2 `site/data/version.json`

```json
{
  "generatedAt": "2026-12-05T19:00:12Z",
  "sourceUpdateDate": "官方整包 UpdateDate 原字串",
  "laws": [
    {"id": "B0000001", "name": "民法", "priority": 1, "tag": "buy", "source": "api",
     "modified": "20210120", "effective": "...", "abandoned": false,
     "articles": 1225, "hash": "sha1 前 10 碼", "file": "laws/B0000001.json"}
  ],
  "recent": [
    {"id": "...", "name": "...", "modified": "20261120", "detectedAt": "ISO 8601",
     "changed": ["24-2", "29"], "added": [], "removed": []}
  ]
}
```

- `laws` 順序＝`config/laws.json` 順序（也是搜尋排序的法規權重）。
- `recent` 保留最近 8 週偵測到的修法，新的在前。
- 時間一律存 UTC（結尾 Z），畫面才轉台灣時間。

### 3.3 `site/data/laws/<id>.json`

```json
{"id": "B0000001", "name": "民法", "modified": "20210120", "effective": "...",
 "source": "api", "url": "https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=B0000001",
 "items": [
   {"t": "c", "text": "第二編 債"},
   {"t": "a", "no": "354", "text": "條文原文，保留換行"}
 ]}
```

- `no` 規則：「第 34-1 條」→ `34-1`。
- 單條官方連結：`https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=<id>&flno=<no>`。人工匯入的用 `sourceUrl`。

### 3.4 每週同步與安全檢查

排程 `.github/workflows/sync-laws.yml`：每週六 03:00 台灣時間（UTC 週五 19:00）。下載 → `build_data.py` → 有變動才提交到 main → Cloudflare Pages 自動部署。

`build_data.py` 任一項不過就**整批不寫入**、結束碼非 0（Actions 失敗 → GitHub 寄信通知使用者），網站維持上週版本：

1. ZIP 或 JSON 無法解析。
2. 收錄清單的某部法規在新資料裡不見（人工匯入的除外）。
3. 任一部法規條文數比上週少超過 5%。
4. 官方 UpdateDate 比上週舊。

錯誤訊息寫白話中文，例如「土地法 條文數從 247 變成 120，少了 51%，本週不更新」。

## 4. 網站

### 4.1 網址（深層連結）

| 網址 | 畫面 |
|---|---|
| `/` | 首頁 |
| `/?q=民法354` | 搜尋（條號直跳或關鍵字） |
| `/law/<id 或法規名>` | 整部法規 |
| `/law/<id 或法規名>#24-2` | 整部法規並捲到該條 |

Cloudflare Pages 沒有 404.html 時會把未知路徑回 index.html，所以不需要 `_redirects`。

### 4.2 搜尋框

1. 條號直跳：`民法354`、`民 354`、`民法第354條`、`土地法34-1`、`土地法34條之1`、`經紀條例24-2`。法規部分用 `config/aliases.json`（取最長簡稱）或正式名稱比對。命中就直接開該條，並顯示前後條按鈕。
2. 關鍵字：其他輸入一律全文搜尋。空白分隔多個詞＝全部都要出現。每個詞依 `config/synonyms.json` 擴成同組任一詞。
3. 排序：法規順序（version.json 的 laws 順序）→ 條文順序。最多先顯示 50 筆，「顯示更多」再加 50。
4. 條文內命中的詞加底色標示（粉黃 `#F8EBB5`，深色字）。
5. 直接在記憶體逐條比對，不建索引。目標：手機上 1 次搜尋 100 毫秒內。

### 4.3 首頁

由上到下：搜尋框（固定在頂端）→ 情境卡片（`config/scenarios.json`，標籤用粉彩）→ 近期修法（version.json 的 recent）→ 收藏 → 最近查過（20 條）→ 頁尾。

### 4.4 條文

- 顯示：法規名、條號、所屬章節、條文原文（保留換行）。
- 動作：上一條／下一條、收藏、複製（格式見下）、到官方頁面核對。
- 複製格式：
  ```
  民法 第 354 條
  （條文原文）
  修正日期：民國 110 年 01 月 20 日
  資料來源：全國法規資料庫 https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=B0000001&flno=354
  ```
- 每條底部小字：「本站整理自全國法規資料庫，僅供參考，非法律意見；以官方公告為準。」

### 4.5 日期顯示

- 官方修正日：民國格式，旁加西元，例「民國 110 年 01 月 20 日（2021-01-20）」。
- 本站同步時間：台灣時間，例「2026-12-05 03:12（台灣時間）」。
- 每部法規頁顯示：官方最後修正日、本站同步時間；人工匯入的另標「人工匯入，最後核對日 …」。

### 4.6 免責與出處

- 第一次開啟跳一次說明，按「我知道了」後不再出現。文字：「本服務內容整理自法務部全國法規資料庫，僅供查詢參考，不構成法律意見。條文以主管機關公告為準，個案請洽律師、地政士或主管機關。」
- 頁尾固定：「資料來源：法務部全國法規資料庫，依政府資料開放授權條款第 1 版（https://data.gov.tw/license）利用。」
- 情境卡片的本站整理附註用灰色「本站整理」標籤，跟條文分開。

### 4.7 離線與更新

1. Service worker 快取網站本體（index.html、css、js、manifest、圖示），檔名帶版本字尾；改了前端檔要同時改字尾。
2. 法規資料存在 Cache Storage：開啟時先用手機裡的資料立刻顯示，背景抓 `version.json`（不快取），逐部比對 hash，只下載變動的法規檔。
3. 更新完成顯示一行提示「法規資料已更新到 …（台灣時間）」。抓不到就照用手機裡的資料，提示列顯示「離線中，使用 … 的資料」，不跳錯誤視窗。
4. 第一次開啟沒網路也沒快取：顯示白話錯誤「第一次使用需要連網下載法規資料」。
5. 可加到主畫面（manifest：名稱「法條速查」、直式、白底）。

### 4.8 外觀（六組墨線）

- 主色只有底色 `--bg`、字色 `--fg`、次要字 `--muted`、卡片底 `--card`，淺色與深色（`prefers-color-scheme: dark`）兩套；字色不寫死。
- 粉彩只用在小標籤：買賣 `#FAD7C0`、租賃 `#CDEBD3`、稅費 `#F8EBB5`、土地建物 `#CFE1F5`、公寓大廈 `#E2D6F3`、經紀業 `#F6D0D6`、本站整理 灰 `#E4E4E4`；標籤字色固定 `#2B2B2B`。不整張卡片上色。
- 標題與按鈕用宋體粗體（系統字：`"Noto Serif TC","Source Han Serif TC","Songti TC","PMingLiU",serif`，不下載網路字型）；數字與英文粗黑體。
- 字級只用六階（13、14、16、18、20、24）；條文本文 18。最小 13。
- 按鈕：預設黑框次要鈕；可點範圍至少 40 高；不是按鈕不加框與底線。
- 圓角：標籤 6、按鈕與輸入框 10、卡片 12。間距 4、8、12、16、24。左右留白 16。
- 電腦版斷點 900：內容置中、最大寬 760。規則寫在同一個 css 的 900 斷點裡。
- 不用表情符號，不用藍色。
- 字級鍵：三段（標準、大、特大），存本機。

### 4.9 試用開關

`site/flags.js` 一個物件，第一版只有 `scenarioCards: true`、`recentChanges: true`。關掉就不顯示該區塊。

## 5. 驗收

- `python3 -m unittest discover -s tests` 與 `node --test tests/` 全綠（CI）。
- Claude 在正式網址用 390、900、1280 寬度實開：條號直跳 5 例、關鍵字 5 例、12 張卡片的每個條文連結都能開、離線重開可用、複製內容正確。
