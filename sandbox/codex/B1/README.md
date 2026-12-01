# 批次 B1：第一版主體

規格：`docs/SPEC.md`（必讀）。外觀：SPEC 4.8（六組墨線）。

| 任務 | 檔案 | 依賴 |
|---|---|---|
| A | scripts/build_data.py、tests/test_build_data.py、tests/fixtures/ | 無 |
| B | site/search.js、tests/search.test.mjs | 無 |
| C | site/index.html、site/ink.css、site/app.css、site/flags.js | 無 |
| E | site/data.js、site/store.js、site/sw.js、site/manifest.webmanifest、site/icon.svg | 無 |
| D | site/app.js | B、C、E 套用後才派 |

前端共通：ES module、不用框架與打包、不加 npm 依賴；所有本站檔案引用帶 `?v=1` 版本字尾（改版時 Claude 統一改）。
