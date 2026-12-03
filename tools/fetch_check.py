#!/usr/bin/env python3
"""從 Actions 測試官方網站連不連得到，並印出文字（HTML 去標籤、PDF 用 pdftotext）。
用法：fetch_check.py [--max N] URL...   N＝每個網址最多印幾個字（預設 400）"""
import re
import subprocess
import sys
import tempfile
import time
import urllib.request

args = sys.argv[1:]
maxc = 400
if args[:1] == ["--max"]:
    maxc, args = int(args[1]), args[2:]
for url in args:
    t = time.time()
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 law-search-check"})
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
            ct = r.headers.get("Content-Type") or ""
        if data[:4] == b"%PDF":
            with tempfile.NamedTemporaryFile(suffix=".pdf") as f:
                f.write(data)
                f.flush()
                txt = subprocess.run(["pdftotext", "-layout", f.name, "-"], capture_output=True, text=True).stdout
        else:
            txt = data.decode("utf-8", "replace")
            links = sorted(set(re.findall(r'href="([^"]*(?:File|DFB720D019CCCB0A|\.pdf|\.odt|\.doc)[^"]*)"', txt, re.I)))
            print("LINKS", url, links[:30])
            txt = re.sub(r"(?is)<(script|style).*?</\1>", " ", txt)
            txt = re.sub(r"<[^>]+>", " ", txt)
        txt = re.sub(r"[ \t　]+", " ", txt)
        txt = re.sub(r"\n\s*\n+", "\n", txt)
        print(f"OK {url} {ct} {len(data)}B {time.time()-t:.1f}s ::\n{txt[:maxc]}\n=====END {url}")
    except Exception as e:
        print(f"FAIL {url} {type(e).__name__}: {e} {time.time()-t:.1f}s")
