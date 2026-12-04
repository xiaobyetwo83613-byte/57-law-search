#!/usr/bin/env python3
"""官方法規 JSON -> 本站資料（site/data）。安全檢查不過就整批不寫入、結束碼 1。"""
import argparse, hashlib, io, json, pathlib, re, shutil, sys, tempfile, zipfile
from datetime import datetime, timedelta, timezone

RECENT_DAYS = 56


class BuildError(Exception):
    pass


def sha1(s, n=10):
    return hashlib.sha1(s.encode("utf-8")).hexdigest()[:n]


def dumps(o):
    return json.dumps(o, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def norm_no(s):
    """「第 34-1 條」「第 34 條之 1」-> 34-1"""
    m = re.search(r"(\d+)(?:\s*條?\s*之\s*(\d+)|\s*-\s*(\d+))?", s or "")
    if not m:
        return None
    sub = m.group(2) or m.group(3)
    return f"{m.group(1)}-{sub}" if sub else m.group(1)


def read_official(path):
    p = pathlib.Path(path)
    try:
        raw = p.read_bytes()
        if zipfile.is_zipfile(io.BytesIO(raw)):
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                names = [n for n in z.namelist() if n.lower().endswith(".json")]
                if not names:
                    raise BuildError(f"{p.name} 的 ZIP 裡沒有 JSON 檔")
                raw = z.read(names[0])
        data = json.loads(raw.decode("utf-8-sig"))
    except BuildError:
        raise
    except Exception as e:
        raise BuildError(f"無法解析 {p.name}：{e}")
    if not isinstance(data, dict) or not isinstance(data.get("Laws"), list):
        raise BuildError(f"{p.name} 的格式不是預期的法規資料")
    return data


def parse_update(s):
    """'2026/11/20 上午 12:00:00' -> 可比較的 datetime（不含時區，僅供比大小）"""
    m = re.match(r"\s*(\d{4})/(\d{1,2})/(\d{1,2})(?:\s+(上午|下午)?\s*(\d{1,2}):(\d{2}):(\d{2}))?", s or "")
    if not m:
        return None
    y, mo, d, ap, h, mi, se = m.groups()
    h = int(h or 0)
    if ap == "下午" and h < 12:
        h += 12
    if ap == "上午" and h == 12:
        h = 0
    return datetime(int(y), int(mo), int(d), h, int(mi or 0), int(se or 0))


def pcode_of(url):
    m = re.search(r"pcode=([A-Za-z0-9]+)", url or "")
    return m.group(1) if m else None


def convert_law(raw, lid, name, source="api"):
    items = []
    for a in raw.get("LawArticles") or []:
        text = (a.get("ArticleContent") or "").replace("\r\n", "\n").replace("\r", "\n").strip("\n")
        if a.get("ArticleType") == "C":
            items.append({"t": "c", "text": text.strip()})
        else:
            no = norm_no(a.get("ArticleNo"))
            if no is None:
                continue
            items.append({"t": "a", "no": no, "text": text})
    pc = pcode_of(raw.get("LawURL")) or lid
    return {
        "id": lid, "name": name, "modified": raw.get("LawModifiedDate") or "",
        "effective": raw.get("LawEffectiveDate") or "", "source": source,
        "url": f"https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode={pc}", "items": items,
    }


def count_a(law):
    return sum(1 for i in law["items"] if i["t"] == "a")


def load_json(p, default=None):
    p = pathlib.Path(p)
    if not p.exists():
        return default
    return json.loads(p.read_text(encoding="utf-8"))


def strip_note(o):
    return {k: v for k, v in o.items() if k != "_note"}


def diff_articles(old, new):
    o = {i["no"]: i["text"] for i in old["items"] if i["t"] == "a"}
    n = {i["no"]: i["text"] for i in new["items"] if i["t"] == "a"}
    return ([k for k in n if k in o and o[k] != n[k]], [k for k in n if k not in o], [k for k in o if k not in n])


def build(args):
    cfg_dir = pathlib.Path(args.config).parent
    out = pathlib.Path(args.out)
    now = args.now or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    cfg = load_json(args.config)
    if not cfg:
        raise BuildError("找不到收錄清單 config/laws.json")
    law_data = read_official(args.law)
    order_data = read_official(args.order) if args.order else {"Laws": []}
    by_pcode = {}
    for src in (law_data, order_data):
        for l in src["Laws"]:
            pc = pcode_of(l.get("LawURL"))
            if pc:
                by_pcode[pc] = l
    upd = law_data.get("UpdateDate", "")
    old_ver = load_json(out / "version.json", {}) or {}

    # 安全檢查 4：官方資料日期不得比上週舊
    if old_ver.get("sourceUpdateDate"):
        a, b = parse_update(upd), parse_update(old_ver["sourceUpdateDate"])
        if a and b and a < b:
            raise BuildError(f"官方資料日期 {upd} 比本站目前的 {old_ver['sourceUpdateDate']} 還舊，本週不更新")

    laws, entries = {}, []
    for ent in cfg["laws"]:
        name = ent["name"]
        if ent["source"] == "api":
            raw = by_pcode.get(ent.get("pcode"))
            if raw is None:  # 安全檢查 2
                raise BuildError(f"官方資料裡找不到「{name}」（{ent.get('pcode')}），本週不更新")
            law = convert_law(raw, ent["pcode"], name)
            if raw.get("LawAbandonNote"):
                law["abandoned"] = True
        else:
            f = pathlib.Path(args.manual) / f"{name}.json"
            if not f.exists():
                print(f"警告：人工匯入的「{name}」尚未提供（{f.name}），暫不收錄")
                continue
            m = json.loads(f.read_text(encoding="utf-8"))
            law = {"id": "M" + hashlib.sha1(name.encode()).hexdigest()[:8].upper(), "name": name,
                   "modified": m.get("modified", ""), "effective": m.get("effective", ""), "source": "manual",
                   "url": m.get("sourceUrl", ""), "checkedAt": m.get("checkedAt", ""), "sourceUrl": m.get("sourceUrl", ""),
                   "partial": bool(m.get("partial")), "items": m.get("items", [])}
        laws[law["id"]] = law
        entries.append((ent, law))

    # 安全檢查 3：條文數不得比舊版少超過 5%
    old_laws = {}
    for ol in old_ver.get("laws", []):
        old_laws[ol["id"]] = load_json(out / ol["file"])
    for ent, law in entries:
        ol = old_laws.get(law["id"])
        if ol:
            o, n = count_a(ol), count_a(law)
            if o and n < o * 0.95:
                raise BuildError(f"{law['name']} 條文數從 {o} 變成 {n}，少了 {round((o - n) * 100 / o)}%，本週不更新")

    files, vlaws = {}, []
    for ent, law in entries:
        s = dumps(law)
        files[f"laws/{law['id']}.json"] = s
        vlaws.append({"id": law["id"], "name": law["name"], "priority": ent.get("priority", 2), "tag": ent.get("tag", ""),
                      "source": law["source"], "modified": law["modified"], "effective": law["effective"],
                      "abandoned": bool(law.get("abandoned")), "articles": count_a(law), "hash": sha1(s),
                      "file": f"laws/{law['id']}.json"})
    conf = {"aliases": strip_note(load_json(cfg_dir / "aliases.json", {})).get("aliases", {}),
            "synonyms": strip_note(load_json(cfg_dir / "synonyms.json", {})).get("groups", strip_note(load_json(cfg_dir / "synonyms.json", {}))),
            "scenarios": strip_note(load_json(cfg_dir / "scenarios.json", {})).get("cards", []),
            "officialNotes": strip_note(load_json(cfg_dir / "official_notes.json", {})).get("notes", {})}
    cs = dumps(conf)
    files["config.json"] = cs

    # recent
    old_hash = {ol["id"]: ol["hash"] for ol in old_ver.get("laws", [])}
    recent = list(old_ver.get("recent", []))
    changed_any = False
    for v in vlaws:
        if v["id"] in old_hash and old_hash[v["id"]] != v["hash"] and old_laws.get(v["id"]):
            ch, ad, rm = diff_articles(old_laws[v["id"]], laws[v["id"]])
            recent.insert(0, {"id": v["id"], "name": v["name"], "modified": v["modified"], "detectedAt": now,
                              "changed": ch, "added": ad, "removed": rm})
    cutoff = (datetime.strptime(now, "%Y-%m-%dT%H:%M:%SZ") - timedelta(days=RECENT_DAYS)).strftime("%Y-%m-%dT%H:%M:%SZ")
    recent = [r for r in recent if r["detectedAt"] >= cutoff]
    ver = {"generatedAt": now, "sourceUpdateDate": upd, "configHash": sha1(cs), "laws": vlaws, "recent": recent}
    # 內容完全沒變：沿用舊 generatedAt，檔案逐位元相同
    if old_ver:
        probe = dict(ver, generatedAt=old_ver.get("generatedAt"))
        if dumps(probe) == dumps(old_ver):
            ver["generatedAt"] = old_ver["generatedAt"]
    files["version.json"] = dumps(ver)
    return files


def write_all(files, out):
    out = pathlib.Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="build_", dir=out.parent))
    try:
        for rel, s in files.items():
            p = tmp / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(s, encoding="utf-8")
        (out / "laws").mkdir(parents=True, exist_ok=True)
        keep = {rel for rel in files}
        for old in (out / "laws").glob("*.json"):
            if f"laws/{old.name}" not in keep:
                old.unlink()
        for rel in files:
            dst = out / rel
            if dst.exists() and dst.read_text(encoding="utf-8") == files[rel]:
                continue
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(tmp / rel), str(dst))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--law", required=True)
    ap.add_argument("--order")
    ap.add_argument("--config", required=True)
    ap.add_argument("--manual", default="config/manual")
    ap.add_argument("--out", required=True)
    ap.add_argument("--now")
    args = ap.parse_args(argv)
    try:
        files = build(args)
        write_all(files, args.out)
    except BuildError as e:
        print(f"錯誤：{e}")
        return 1
    print(f"完成：{len(files) - 2} 個檔案")
    return 0


if __name__ == "__main__":
    sys.exit(main())
