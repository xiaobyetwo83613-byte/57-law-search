import io, json, pathlib, shutil, sys, tempfile, unittest, zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_data as bd


def art(no, text, t="A"):
    return {"ArticleType": t, "ArticleNo": no, "ArticleContent": text}


def official(update, laws):
    return {"UpdateDate": update, "Laws": laws}


def law(pcode, name, arts, mod="20210120"):
    return {"LawName": name, "LawURL": f"https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode={pcode}",
            "LawModifiedDate": mod, "LawEffectiveDate": "", "LawArticles": arts}


class T(unittest.TestCase):
    def setUp(self):
        self.d = pathlib.Path(tempfile.mkdtemp())
        (self.d / "config" / "manual").mkdir(parents=True)
        cfg = {"laws": [
            {"name": "甲法", "priority": 1, "tag": "buy", "pcode": "A1", "source": "api"},
            {"name": "乙法", "priority": 2, "tag": "tax", "pcode": "A2", "source": "api"},
            {"name": "丙規", "priority": 2, "tag": "agent", "source": "manual"}]}
        (self.d / "config/laws.json").write_text(json.dumps(cfg), encoding="utf-8")
        (self.d / "config/aliases.json").write_text(json.dumps({"_note": "x", "aliases": {"甲": "甲法"}}), encoding="utf-8")
        (self.d / "config/synonyms.json").write_text(json.dumps({"_note": "x", "groups": [["定金", "訂金"]]}), encoding="utf-8")
        (self.d / "config/scenarios.json").write_text(json.dumps({"_note": "x", "cards": [{"id": "c1"}]}), encoding="utf-8")
        self.out = self.d / "site" / "data"
        self.base = [law("A1", "甲法", [art("", "第一章", "C"), art("第 1 條", "甲一\r\n第二行"), art("第 34 條之 1", "甲三十四之一"), art("第 3 條", "甲三")]),
                     law("A2", "乙法", [art("第 1 條", "乙一"), art("第 2 條", "乙二")])]

    def tearDown(self):
        shutil.rmtree(self.d, ignore_errors=True)

    def run_build(self, laws, update="2026/11/20 上午 12:00:00", now="2026-12-05T19:00:00Z", order=None):
        lp = self.d / "law.zip"
        with zipfile.ZipFile(lp, "w") as z:
            z.writestr("ChLaw.json", "﻿" + json.dumps(official(update, laws), ensure_ascii=False))
        args = ["--law", str(lp), "--config", str(self.d / "config/laws.json"), "--manual", str(self.d / "config/manual"),
                "--out", str(self.out), "--now", now]
        if order:
            op = self.d / "order.json"
            op.write_text(json.dumps(official(update, order)), encoding="utf-8")
            args += ["--order", str(op)]
        return bd.main(args)

    def ver(self):
        return json.loads((self.out / "version.json").read_text(encoding="utf-8"))

    def test_norm_no(self):
        self.assertEqual(bd.norm_no("第 34-1 條"), "34-1")
        self.assertEqual(bd.norm_no("第 34 條之 1"), "34-1")
        self.assertEqual(bd.norm_no("第 354 條"), "354")
        self.assertIsNone(bd.norm_no("前言"))

    def test_first_build(self):
        self.assertEqual(self.run_build(self.base), 0)
        v = self.ver()
        self.assertEqual([x["name"] for x in v["laws"]], ["甲法", "乙法"])
        self.assertEqual(v["laws"][0]["articles"], 3)
        self.assertIn("configHash", v)
        j = json.loads((self.out / "laws/A1.json").read_text(encoding="utf-8"))
        self.assertEqual([i.get("no") for i in j["items"] if i["t"] == "a"], ["1", "34-1", "3"])
        self.assertEqual(j["items"][1]["text"], "甲一\n第二行")
        c = json.loads((self.out / "config.json").read_text(encoding="utf-8"))
        self.assertEqual(c["synonyms"], [["定金", "訂金"]])
        self.assertNotIn("_note", json.dumps(c))

    def test_unchanged_is_identical(self):
        self.run_build(self.base)
        a = {p.name: p.read_bytes() for p in self.out.rglob("*.json")}
        self.run_build(self.base, now="2026-12-12T19:00:00Z")
        b = {p.name: p.read_bytes() for p in self.out.rglob("*.json")}
        self.assertEqual(a, b)

    def test_detect_change(self):
        self.run_build(self.base)
        new = json.loads(json.dumps(self.base))
        new[0]["LawArticles"][1]["ArticleContent"] = "甲一改"
        new[0]["LawArticles"].append(art("第 9 條", "甲九"))
        self.assertEqual(self.run_build(new, update="2026/11/27 上午 12:00:00", now="2026-12-12T19:00:00Z"), 0)
        r = self.ver()["recent"][0]
        self.assertEqual((r["name"], r["changed"], r["added"], r["removed"]), ("甲法", ["1"], ["9"], []))

    def test_check_unparseable(self):
        p = self.d / "bad.zip"
        p.write_bytes(b"not a zip")
        self.assertEqual(bd.main(["--law", str(p), "--config", str(self.d / "config/laws.json"), "--out", str(self.out)]), 1)
        self.assertFalse(self.out.exists())

    def test_check_missing_law(self):
        self.assertEqual(self.run_build(self.base[:1]), 1)
        self.assertFalse((self.out / "version.json").exists())

    def test_check_article_drop(self):
        self.run_build(self.base)
        new = json.loads(json.dumps(self.base))
        new[0]["LawArticles"] = new[0]["LawArticles"][:2]
        before = (self.out / "version.json").read_bytes()
        self.assertEqual(self.run_build(new, update="2026/11/27 上午 12:00:00"), 1)
        self.assertEqual(before, (self.out / "version.json").read_bytes())

    def test_check_older_update(self):
        self.run_build(self.base)
        self.assertEqual(self.run_build(self.base, update="2026/11/13 上午 12:00:00"), 1)

    def test_manual_read(self):
        (self.d / "config/manual/丙規.json").write_text(json.dumps({
            "checkedAt": "2026-12-03", "sourceUrl": "https://example.gov.tw/x", "modified": "20240101",
            "items": [{"t": "a", "no": "1", "text": "丙一"}]}, ensure_ascii=False), encoding="utf-8")
        self.assertEqual(self.run_build(self.base), 0)
        names = [x["name"] for x in self.ver()["laws"]]
        self.assertEqual(names, ["甲法", "乙法", "丙規"])
        m = self.ver()["laws"][2]
        self.assertTrue(m["id"].startswith("M"))
        self.assertEqual(m["source"], "manual")

    def test_parse_update_pm(self):
        self.assertGreater(bd.parse_update("2026/11/20 下午 1:00:00"), bd.parse_update("2026/11/20 上午 12:00:00"))


if __name__ == "__main__":
    unittest.main()
