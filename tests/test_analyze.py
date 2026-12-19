import unittest

from tools.analyze import analyze


class AnalysisTest(unittest.TestCase):
    def test_inflection(self):
        result = analyze({"id": "a", "sentence": "閉じ込められていた。"})
        self.assertEqual(result["tokens"][0][2], "閉じ込める")
        self.assertEqual(result["tokens"][0][5], "とじこめる")
        self.assertEqual([m[1] for m in result["grammar"]], ["られる", "ている"])

    def test_grammar(self):
        result = analyze({"id": "b", "sentence": "行[い;h]きたくないわけではない。"})
        self.assertIn("わけではない", [g[1] for g in result["grammar"]])
        self.assertEqual("".join(t[0] for t in result["tokens"]), "行きたくないわけではない。")
