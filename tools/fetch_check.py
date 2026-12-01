#!/usr/bin/env python3
"""從 Actions 測試幾個官方網站連不連得到：印出狀態、大小、去標籤後的前段文字。"""
import re
import sys
import time
import urllib.request

for url in sys.argv[1:]:
    t = time.time()
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 law-search-check"})
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
            ct = r.headers.get("Content-Type")
        txt = data.decode("utf-8", "replace")
        txt = re.sub(r"(?is)<(script|style).*?</\1>", " ", txt)
        txt = re.sub(r"<[^>]+>", " ", txt)
        txt = re.sub(r"\s+", " ", txt)
        print(f"OK {url} {ct} {len(data)}B {time.time()-t:.1f}s :: {txt[:400]}")
    except Exception as e:
        print(f"FAIL {url} {type(e).__name__}: {e} {time.time()-t:.1f}s")
