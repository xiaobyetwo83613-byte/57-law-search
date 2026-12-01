"""config/ 互相一致：卡片與簡稱指到的法規都在收錄清單內。"""
import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


def load(name):
    return json.loads((ROOT / "config" / name).read_text(encoding="utf-8"))


class ConfigTest(unittest.TestCase):
    def setUp(self):
        self.names = [l["name"] for l in load("laws.json")["laws"]]

    def test_law_names_unique(self):
        self.assertEqual(len(self.names), len(set(self.names)))

    def test_aliases_point_to_laws(self):
        for k, v in load("aliases.json")["aliases"].items():
            self.assertIn(v, self.names, f"簡稱 {k} 指到不在清單的 {v}")

    def test_cards_point_to_laws(self):
        tags = {"buy", "rent", "tax", "land", "condo", "agent"}
        for c in load("scenarios.json")["cards"]:
            self.assertIn(c["tag"], tags)
            for r in c["refs"]:
                if not r.get("own"):
                    self.assertIn(r["law"], self.names, f"{c['id']} 指到不在清單的 {r['law']}")


if __name__ == "__main__":
    unittest.main()
