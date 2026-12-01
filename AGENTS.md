# 給 Codex 的規則

- 規格在 `docs/SPEC.md`，流程在 `docs/WORKFLOW.md` 第 6 節。任務單在 `sandbox/codex/<批次>/TASK_*.md`，只改任務單列的檔案。
- 不得改：`.github/`、`config/`、`site/data/`、`tools/`、`docs/WORKFLOW.md`、`docs/SPEC.md`、本檔（`tools/codex_apply.py` 會擋）。
- 純 HTML、CSS、JavaScript（ES2020，不用框架、不用打包工具、不加 npm 依賴）；Python 只用標準函式庫。
- 介面文字繁體中文（台灣用語），不用表情符號。時間存 UTC，顯示轉台灣時間。
- 錯誤要顯示白話中文，不得悄悄改用舊資料而不提示。
- 回覆格式：先 ```text 區塊（最多 6 行：完成狀態、改了哪些檔、測試結果、尚未解決、風險），再 ```diff 區塊貼 `git format-patch -1 --stdout` 完整 patch。只改一個小檔時改貼「修改後完整檔案內容」。中文不可變成亂碼。
