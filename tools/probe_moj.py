#!/usr/bin/env python3
"""實測全國法規資料庫 API：下載、解析、比對收錄清單、印出待核對條文。

用法（GitHub Actions 的 probe-moj.yml 會呼叫）：
    python3 tools/probe_moj.py --out probe_out

輸出：
  probe_out/summary.md   給人看的報告（也寫進 Actions 的 Job Summary）
  probe_out/subset.json  收錄清單內法規的原始資料（上傳成 artifact，供核對欄位）
"""
import argparse
import io
import json
import os
import re
import sys
import time
import urllib.request
import zipfile

ENDPOINTS = {
    "law": "https://law.moj.gov.tw/api/ch/law/json",
    "order": "https://law.moj.gov.tw/api/ch/order/json",
}

# 情境卡片引用、開工前要核對的條文（法規名, 條號）
CHECK = [
    ("民法", ["248", "249", "354", "356", "359", "365", "429", "430"]),
    ("不動產經紀業管理條例", ["19", "23", "24", "24-2"]),
    ("消費者保護法", ["11-1"]),
    ("所得稅法", ["14-4"]),
    ("土地稅法", ["9", "28", "33", "34"]),
    ("平均地權條例", ["47", "47-3", "81-3"]),
    ("土地法", ["34-1"]),
    ("租賃住宅市場發展及管理條例", ["7", "8"]),
    ("公寓大廈管理條例", ["9", "10", "21", "22"]),
    ("地政士法", ["26-1"]),
]
# 只知道內容、不確定條號的：在該法規全文找關鍵字
GREP = [
    ("成屋買賣定型化契約應記載及不得記載事項", "百分之十五"),
    ("預售屋買賣定型化契約應記載及不得記載事項", "百分之十五"),
    ("不動產說明書應記載及不得記載事項", "非自然死亡"),
    ("不動產委託銷售定型化契約應記載及不得記載事項", "服務報酬"),
    ("平均地權條例", "第四十七條之三"),
]


def fetch(url):
    t = time.time()
    req = urllib.request.Request(url, headers={"User-Agent": "law-search-sync/1.0"})
    with urllib.request.urlopen(req, timeout=180) as r:
        data = r.read()
        info = {"status": r.status, "type": r.headers.get("Content-Type"), "bytes": len(data),
                "seconds": round(time.time() - t, 1)}
    return data, info


def load_json(data):
    if data[:2] == b"PK":
        z = zipfile.ZipFile(io.BytesIO(data))
        names = z.namelist()
        js = [n for n in names if n.lower().endswith(".json")]
        raw = z.read(js[0])
        return json.loads(raw.decode("utf-8-sig")), names
    return json.loads(data.decode("utf-8-sig")), []


def norm_no(s):
    """'第 34-1 條' -> '34-1'"""
    s = re.sub(r"\s", "", s or "")
    m = re.match(r"第(.+?)條", s)
    return m.group(1) if m else s


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="probe_out")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    cfg = json.load(open("config/laws.json", encoding="utf-8"))
    wanted = [l["name"] for l in cfg["laws"]]
    md = ["# 全國法規資料庫 API 實測", ""]
    all_laws = {}
    for key, url in ENDPOINTS.items():
        try:
            data, info = fetch(url)
        except Exception as e:  # 白話錯誤：連不上就照實寫
            md.append(f"- {key}：下載失敗：{type(e).__name__}：{e}")
            continue
        md.append(f"- {key}：HTTP {info['status']}，{info['type']}，{info['bytes']:,} bytes，{info['seconds']} 秒")
        try:
            doc, names = load_json(data)
        except Exception as e:
            md.append(f"  - 解析失敗：{type(e).__name__}：{e}；前 200 bytes：{data[:200]!r}")
            continue
        md.append(f"  - ZIP 內檔案：{names}")
        md.append(f"  - 頂層欄位：{list(doc.keys()) if isinstance(doc, dict) else type(doc).__name__}")
        laws = doc.get("Laws") or doc.get("laws") or []
        md.append(f"  - UpdateDate：{doc.get('UpdateDate')}；法規數：{len(laws)}")
        if laws:
            sample = {k: (v if not isinstance(v, list) else f'list[{len(v)}]') for k, v in laws[0].items()}
            md.append(f"  - 單筆欄位：{json.dumps(sample, ensure_ascii=False)[:600]}")
            arts = laws[0].get("LawArticles") or []
            if arts:
                md.append(f"  - 條文欄位：{list(arts[0].keys())}")
        for l in laws:
            all_laws.setdefault(l.get("LawName"), (key, l))

    md += ["", "## 收錄清單比對", "", "| 法規 | 來源 | pcode | 最後修正 | 條文數 | 廢止註記 |", "|---|---|---|---|---|---|"]
    subset = {}
    for n in wanted:
        if n not in all_laws:
            near = [x for x in all_laws if x and (n[:6] in x)][:3]
            md.append(f"| {n} | 找不到 | | | | 相近：{'、'.join(near) or '無'} |")
            continue
        src, l = all_laws[n]
        pc = re.search(r"pcode=([A-Z0-9]+)", l.get("LawURL", "") or "")
        arts = [x for x in (l.get("LawArticles") or []) if x.get("ArticleType") == "A"]
        md.append(f"| {n} | {src} | {pc.group(1) if pc else ''} | {l.get('LawModifiedDate')} | {len(arts)} | {l.get('LawAbandonNote') or ''} |")
        subset[n] = l
    # 名稱含「應記載」的全部列出，方便對名稱
    hits = sorted(x for x in all_laws if x and "應記載" in x)
    md += ["", f"API 內名稱含「應記載」的共 {len(hits)} 部：" + "、".join(hits[:40])]

    md += ["", "## 待核對條文原文", ""]
    for name, nos in CHECK:
        l = subset.get(name)
        if not l:
            md.append(f"### {name}：不在 API 內")
            continue
        idx = {norm_no(x.get("ArticleNo")): x.get("ArticleContent", "") for x in l.get("LawArticles", []) if x.get("ArticleType") == "A"}
        for no in nos:
            txt = idx.get(no)
            md.append(f"**{name} 第 {no} 條**：" + (txt.replace("\r\n", " ").replace("\n", " ") if txt else "（找不到此條號）"))
            md.append("")
    for name, kw in GREP:
        l = subset.get(name)
        if not l:
            md.append(f"**{name}**：不在 API 內，關鍵字「{kw}」無法查")
            continue
        found = 0
        for x in l.get("LawArticles", []):
            c = x.get("ArticleContent", "") or ""
            if kw in c:
                found += 1
                md.append(f"**{name} {x.get('ArticleNo')}**（含「{kw}」）：" + c.replace("\r\n", " ").replace("\n", " ")[:900])
                md.append("")
        if not found:
            md.append(f"**{name}**：全文沒有「{kw}」")

    # 服務費上限函釋：內政部主管法規共用系統（不在全國法規資料庫 API 內）
    md += ["", "## 不動產仲介經紀業報酬計收標準規定（內政部主管法規共用系統）", ""]
    try:
        data, info = fetch("https://glrs.moi.gov.tw/LawContent.aspx?id=FL053366")
        page = data.decode("utf-8", "replace")
        page = re.sub(r"(?is)<(script|style).*?</\1>", " ", page)
        page = re.sub(r"<[^>]+>", " ", page)
        page = re.sub(r"&nbsp;", " ", page)
        page = re.sub(r"\s+", " ", page)
        i = page.find("報酬計收標準")
        md.append(f"HTTP {info['status']}：" + page[max(0, i - 200): i + 1500])
    except Exception as e:
        md.append(f"讀取失敗：{type(e).__name__}：{e}")

    text = "\n".join(md)
    open(os.path.join(a.out, "summary.md"), "w", encoding="utf-8").write(text)
    json.dump(subset, open(os.path.join(a.out, "subset.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(text)
    return 0 if subset else 1


if __name__ == "__main__":
    sys.exit(main())
