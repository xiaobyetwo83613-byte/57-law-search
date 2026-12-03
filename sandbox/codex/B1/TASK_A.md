# 任務 A：資料轉換 scripts/build_data.py

只能新增：`scripts/build_data.py`、`tests/test_build_data.py`、`tests/fixtures/`（小型假資料）。Python 3.12 標準函式庫。

## 輸入
`python3 scripts/build_data.py --law LAW.zip --order ORDER.zip --config config/laws.json --manual config/manual --out site/data [--now 2026-12-05T19:00:00Z]`

- 兩個 ZIP 內各有一個 JSON（`ChLaw.json`、`ChOrder.json`，UTF-8 可能有 BOM），也要接受直接給 .json 檔。
- 官方結構（2026-12-02 實測）：`{"UpdateDate": "2026/11/20 上午 12:00:00", "Laws": [{"LawLevel","LawName","LawURL"(含 pcode=XXX),"LawCategory","LawModifiedDate":"20210127","LawEffectiveDate","LawEffectiveNote","LawAbandonNote","LawHasEngVersion","EngLawName","LawAttachements":[],"LawHistories","LawForeword","LawArticles":[{"ArticleType":"C"|"A","ArticleNo":"第 34-1 條","ArticleContent":"..."}]}]}`。ArticleType C＝章節標題（ArticleContent 是標題文字），A＝條文。
- `config/laws.json`：`laws[]` 有 name、priority、tag、source（api／manual）、pcode（api 才有）。用 pcode 比對官方資料（從 LawURL 取）。
- `config/manual/<法規名>.json`：格式同輸出的單部法規檔，另有 `checkedAt`、`sourceUrl`。source=manual 的法規讀這裡；檔案不存在就略過並在 stdout 印一行警告（不算失敗）。
- 也讀 `config/aliases.json`、`config/synonyms.json`、`config/scenarios.json`（與 laws.json 同目錄）。

## 輸出（格式見 SPEC 3.2、3.3）
- `site/data/laws/<id>.json`：api 的 id＝pcode；manual 的 id＝`M` + 法規名 sha1 前 8 碼大寫。`no` 用「第 34-1 條」→`34-1`。條文原文的 `\r\n` 換成 `\n`。
- `site/data/config.json`：`{"aliases":…, "synonyms":…, "scenarios":…}`（照搬三個 config 的內容，去掉 `_note`）。
- `site/data/version.json`：SPEC 3.2 的欄位，另加 `"configHash"`（config.json 內容 sha1 前 10 碼）。每部法規 `hash`＝該法規檔內容 sha1 前 10 碼。`generatedAt`＝`--now` 或現在時間（UTC，Z 結尾）。
- 輸出 JSON 用 `ensure_ascii=False`、`separators=(",",":")`、key 排序固定，讓內容沒變時檔案逐位元相同。
- `recent`：與 `--out` 目錄原有的 version.json 及法規檔比較；某法規 hash 變了，就逐條比對列出 changed／added／removed 條號，加一筆到最前面，`detectedAt`＝generatedAt；保留 detectedAt 在 56 天內的。官方內容完全沒變時，version.json 也不能變（generatedAt 沿用舊值），讓排程判斷「沒有變動」。

## 安全檢查（SPEC 3.4），任一不過：不寫任何檔、印白話中文原因、結束碼 1
1. ZIP／JSON 無法解析。
2. source=api 的法規在新資料找不到。
3. 任一部法規條文數（A 類）比舊版少超過 5%。
4. 新 UpdateDate 比舊 version.json 的 sourceUpdateDate 舊（解析「2026/11/20 上午 12:00:00」這種格式）。
寫檔要先寫到暫存目錄，全部成功再搬過去。

## 驗收
`python3 -m unittest discover -s tests` 全綠，至少涵蓋：條號正規化、第一次建置、內容沒變時輸出不變、修法偵測出 changed 條號、四種安全檢查各一例、manual 檔讀入。fixtures 用自己造的 2～3 部小法規 JSON，不要放官方全量資料。
