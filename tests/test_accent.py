import json
import unittest

import numpy as np

from tools.accent import timing
from tools.accent.align import SilentRecording, Span, align
from tools.accent.check import HERE, check, kana, sinks
from tools.accent.text import expected


def spoken(text):
    import librosa
    import pyopenjtalk

    audio, rate = pyopenjtalk.tts(text)
    return librosa.resample(audio / 32768, orig_sr=rate, target_sr=16000)


class AccentTest(unittest.TestCase):
    def test_expected_pattern(self):
        accents = [p.accent for p in expected("橋の端で箸を使う。").phrases]
        self.assertEqual(accents, [2, 0, 1, 0])

    def test_sentences(self):
        for item in json.loads((HERE / "sentences.json").read_text()):
            sentence = expected(item["text"])
            for mora in sentence.morae:
                self.assertFalse(kana(mora.phones).isascii(), item["text"])
            for index, accents in item.get("accents", {}).items():
                count = len(sentence.phrases[int(index)].morae)
                self.assertTrue(all(0 <= a < count for a in accents), item["text"])

    def test_slow_speech_is_not_a_length_mistake(self):
        sentence = expected("その切手をここで見せてください。")

        def ratios(speed):
            spans, at = [], 0.0
            for phone in sentence.phones:
                spans.append(Span(phone, at, at + 0.08 * speed))
                at += 0.08 * speed
            return [round(i.ratio, 6) for i in timing.lengths(sentence, spans)]

        self.assertTrue(ratios(1))
        self.assertEqual(ratios(1), ratios(2))

    def test_short_vowel_where_a_long_one_belongs(self):
        def problems(said):
            return [i["kind"] for i in check(spoken(said), "ビールを飲みます。")["lengths"] if i["problem"]]

        self.assertIn("long", problems("ビルを飲みます。"))
        self.assertEqual(problems("ビールを飲みます。"), [])

    def test_silence(self):
        with self.assertRaises(SilentRecording):
            align(np.zeros(32000), expected("橋の端で箸を使う。"))

    def test_too_short_for_the_sentence(self):
        with self.assertRaises(SilentRecording):
            align(spoken("はい。")[:6400], expected("電車が遅れて、会議に間に合わなかった。"))

    def test_foreign_kw(self):
        text = "クイーンとクィーンを見た。"
        self.assertTrue(check(spoken(text), text)["phrases"])

    def test_flat_ending_may_sink(self):
        sentence = expected("箸を使う。")
        last = sentence.phrases[-1].morae[-1]
        self.assertTrue(sinks(sentence, last, 3, [0], 2))
        self.assertFalse(sinks(sentence, last, 5, [0], 1))
        self.assertFalse(sinks(sentence, sentence.phrases[0].morae[-1], 3, [0], 2))


if __name__ == "__main__":
    unittest.main()
