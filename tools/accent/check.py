"""Compare a recording of a known Japanese sentence with the standard Tokyo pattern.

python -m tools.accent.check recording.wav "橋の端で箸を使う。"
"""

import argparse
import json
from pathlib import Path

import numpy as np

from . import melody, pitch, timing
from .align import RATE, align
from .text import Sentence, expected

HERE = Path(__file__).parent
_judge = None

KANA = {}
for consonant, row in {
    "": "アイウエオ", "k": "カキクケコ", "s": "サスィスセソ", "t": "タティトゥテト", "n": "ナニヌネノ", "h": "ハヒフヘホ",
    "m": "マミムメモ", "r": "ラリルレロ", "g": "ガギグゲゴ", "z": "ザズィズゼゾ", "d": "ダディドゥデド", "b": "バビブベボ",
    "p": "パピプペポ",
}.items():
    pieces = []
    for char in row:
        if char in "ァィゥェォ" and pieces:
            pieces[-1] += char
        else:
            pieces.append(char)
    KANA |= {(consonant, v): k for v, k in zip("aiueo", pieces, strict=True)}
for consonant, stem in {
    "ky": "キ", "gy": "ギ", "ny": "ニ", "hy": "ヒ", "by": "ビ", "py": "ピ", "my": "ミ", "ry": "リ", "sh": "シ", "ch": "チ", "j": "ジ",
    "ty": "テ", "dy": "デ",
}.items():
    KANA |= {(consonant, v): stem + s for v, s in {"a": "ャ", "u": "ュ", "o": "ョ", "e": "ェ"}.items()}
KANA |= {("sh", "i"): "シ", ("ch", "i"): "チ", ("j", "i"): "ジ", ("ts", "u"): "ツ", ("w", "a"): "ワ", ("w", "o"): "ウォ"}
KANA |= {("w", "i"): "ウィ", ("w", "e"): "ウェ", ("y", "a"): "ヤ", ("y", "u"): "ユ", ("y", "o"): "ヨ", ("y", "e"): "イェ"}
KANA |= {("f", v): "フ" + s for v, s in zip("aiueo", ["ァ", "ィ", "", "ェ", "ォ"], strict=True)}
KANA |= {("ts", v): "ツ" + s for v, s in {"a": "ァ", "i": "ィ", "e": "ェ", "o": "ォ"}.items()}
KANA |= {("kw", v): "ク" + s for v, s in {"a": "ァ", "i": "ィ", "e": "ェ", "o": "ォ"}.items()}
KANA |= {("v", v): "ヴ" + s for v, s in zip("aiueo", ["ァ", "ィ", "", "ェ", "ォ"], strict=True)}


def kana(phones: list[str]) -> str:
    if phones == ["cl"]:
        return "ッ"
    if phones == ["N"]:
        return "ン"
    consonant = phones[0] if len(phones) > 1 else ""
    return KANA.get((consonant, phones[-1].lower()), "".join(phones))


def load(path: Path) -> np.ndarray:
    import librosa

    return librosa.load(path, sr=RATE, mono=True)[0]


def judge() -> melody.Judge:
    global _judge
    if _judge is None:
        _judge = melody.Judge(HERE / "melody.onnx")
    return _judge


def norms() -> dict:
    path = HERE / "norms.json"
    return {k: tuple(v) for k, v in json.loads(path.read_text()).items()} if path.exists() else timing.NORMS


def sinks(sentence: Sentence, last: int, count: int, accepted: list[int], heard: int) -> bool:
    """Natives let a flat phrase sink before a pause, and the judge often takes that for a fall."""
    pause = sentence.phones[sentence.morae[last].last] in ("sil", "pau")
    return pause and 0 in accepted and heard >= count - 2


def check(audio: np.ndarray, text: str, accents: dict[str, list[int]] | None = None) -> dict:
    sentence: Sentence = expected(text)
    spans = align(audio, sentence)
    track = pitch.track(audio)
    limit = json.loads((HERE / "judge.json").read_text())["limit"]
    phrases = []
    for index, (phrase, heard) in enumerate(zip(sentence.phrases, judge()(audio, track, sentence, spans), strict=True)):
        count = len(phrase.morae)
        accepted = [a % count for a in (accents or {}).get(str(index), [phrase.accent])]
        morae = [sentence.morae[i] for i in phrase.morae]
        times = [(spans[m.first].start, spans[m.last - 1].end) for m in morae]
        levels = melody.contour(track, times)
        verdict, support = "unclear", None
        if heard:
            support = float(sum(heard.probabilities[a] for a in set(accepted)))
            doubt = min(melody.doubt(np.array(heard.probabilities), a) for a in accepted)
            if heard.accent in accepted:
                verdict = "match"
            elif sinks(sentence, phrase.morae[-1], count, accepted, heard.accent):
                verdict = "unclear"
            elif doubt > limit:
                verdict = "differs"
        phrases.append(
            {
                "kana": [kana(m.phones) for m in morae],
                "times": times,
                "levels": [None if np.isnan(row).all() else [round(float(v), 2) for v in row] for row in levels],
                "expected": accepted,
                "heard": heard.accent if heard else None,
                "confidence": heard.confidence if heard else None,
                "support": support,
                "verdict": verdict,
            }
        )
    lengths = [
        {
            "kind": item.kind,
            "phrase": sentence.morae[item.mora].phrase,
            "mora": item.mora - sentence.phrases[sentence.morae[item.mora].phrase].morae[0],
            "ratio": round(item.ratio, 2),
            "usual": [item.low, item.high],
            "problem": item.problem,
        }
        for item in timing.lengths(sentence, spans, norms())
    ]
    judged = [p for p in phrases if p["verdict"] != "unclear"]
    return {
        "text": text,
        "phrases": phrases,
        "lengths": lengths,
        "pitch": {"matched": sum(p["verdict"] == "match" for p in judged), "judged": len(judged), "phrases": len(phrases)},
        "timing": {"right": sum(not i["problem"] for i in lengths), "judged": len(lengths)},
    }


def drawn(kanas: list[str], accent: int) -> str:
    """ハ＼シ style: the mark sits where the pitch falls. ￣ at the end means it stays flat."""
    return "".join(kanas[:accent]) + "＼" + "".join(kanas[accent:]) if accent else "".join(kanas) + "￣"


def describe(result: dict) -> str:
    lines = [result["text"]]
    for phrase in result["phrases"]:
        want = " or ".join(drawn(phrase["kana"], a) for a in phrase["expected"])
        said = drawn(phrase["kana"], phrase["heard"]) if phrase["verdict"] == "differs" else ""
        lines.append(f"  {phrase['verdict']:8} {want}" + (f"   you said {said}" if said else ""))
    for item in result["lengths"]:
        if item["problem"]:
            kanas = result["phrases"][item["phrase"]]["kana"]
            lines.append(f"  {item['problem']:9} {item['kind'].removesuffix(' before s')} at {kanas[item['mora']]} in {''.join(kanas)}")
    score = result["pitch"]
    lines.append(f"  pitch {score['matched']} of {score['judged']} judged phrases, timing {result['timing']['right']} of {result['timing']['judged']}")
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("recording", type=Path)
    parser.add_argument("text")
    parser.add_argument("--json", action="store_true")
    options = parser.parse_args()
    known = {s["text"]: s for s in json.loads((HERE / "sentences.json").read_text())}
    result = check(load(options.recording), options.text, known.get(options.text, {}).get("accents"))
    print(json.dumps(result, ensure_ascii=False) if options.json else describe(result))


if __name__ == "__main__":
    main()
