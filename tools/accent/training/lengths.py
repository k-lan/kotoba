"""Set the limits for long vowels and small っ, using real voices for the mistakes too.

python -m tools.accent.training.lengths natives.jsonl output_folder

A native saying ビル, checked as if the text were ビール, is a real recording of a vowel that is too
short. So each clip is also checked against a sentence with one length changed.
"""

import json
import sys
import warnings
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from pathlib import Path

import numpy as np

from .. import timing
from ..align import align
from ..check import load
from ..text import Mora, Phrase, Sentence, expected, parse

FALSE_FLAGS = 0.05
WIDE = {k: (0.0, np.inf) for k in timing.NORMS}
STOPS = {"k", "t", "p", "s", "sh", "ch", "ts", "ky"}


def change(sentence: Sentence, at: int, extra: str | None) -> Sentence:
    """Add a mora before `at`, or drop the one there when `extra` is None."""
    phones, morae, phrases = [], [], [Phrase(p.accent, p.group) for p in sentence.phrases]
    next_mora = {m.first: i for i, m in enumerate(sentence.morae)}
    place = 0
    while place < len(sentence.phones):
        index = next_mora.get(place)
        if index is None:
            phones.append(sentence.phones[place])
            place += 1
            continue
        mora = sentence.morae[index]
        said = [mora.phones]
        if index == at:
            said = [[extra], mora.phones] if extra else []
        for one in said:
            phrases[mora.phrase].morae.append(len(morae))
            morae.append(Mora(list(one), len(phones), mora.phrase))
            phones += one
        place = mora.last
    return Sentence(phones, morae, phrases)


def mistakes(sentence: Sentence, rng: np.random.Generator) -> dict[str, tuple[Sentence, int, str]]:
    long, tsu, short = [], [], []
    for phrase in sentence.phrases:
        inner = phrase.morae[1:-2]
        for i in inner:
            before, here = sentence.morae[i - 1], sentence.morae[i]
            after = sentence.morae[i + 1]
            single = before.nucleus in "aiueo" and len(before.phones) > 1
            if single and len(here.phones) > 1:
                long.append((i, before.nucleus))
                if here.phones[0] in STOPS:
                    tsu.append(i)
            if single and here.phones == [before.nucleus] and len(after.phones) > 1:
                short.append(i)
    found = {}
    if long:
        at, vowel = long[rng.integers(len(long))]
        found["long vowel said short"] = (change(sentence, at, vowel), at - 1, "long")
    if tsu:
        at = tsu[rng.integers(len(tsu))]
        before_s = sentence.morae[at].phones[0] in ("s", "sh")
        name, kind = ("っ left out before s", "small tsu before s") if before_s else ("っ left out", "small tsu")
        found[name] = (change(sentence, at, "cl"), at, kind)
    if short:
        at = short[rng.integers(len(short))]
        found["short vowel said long"] = (change(sentence, at, None), at - 1, "short")
    return found


def read(job: tuple[int, dict]) -> dict | None:
    warnings.filterwarnings("ignore")
    seed, clip = job
    try:
        labels = clip.get("labels")
        sentence = parse(Path(labels).read_text().splitlines()) if labels else expected(clip["text"])
        audio = load(clip["audio"])
        right = [(i.kind, i.ratio) for i in timing.lengths(sentence, align(audio, sentence), WIDE)]
        wrong = []
        for name, (changed, mora, kind) in mistakes(sentence, np.random.default_rng(seed)).items():
            for item in timing.lengths(changed, align(audio, changed), WIDE):
                if item.mora == mora and item.kind == kind:
                    wrong.append((name, item.ratio))
    except (ValueError, RuntimeError, IndexError, AttributeError, KeyError):
        return None
    return {"right": right, "wrong": wrong}


def main() -> None:
    clips = [json.loads(x) for x in Path(sys.argv[1]).read_text().splitlines() if x]
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(mp_context=get_context("spawn")) as pool:
        found = [f for f in pool.map(read, enumerate(clips), chunksize=8) if f]
    right: dict[str, list[float]] = {}
    wrong: dict[str, list[float]] = {}
    for one in found:
        for kind, ratio in one["right"]:
            right.setdefault(kind, []).append(ratio)
        for name, ratio in one["wrong"]:
            wrong.setdefault(name, []).append(ratio)
    norms = {k: [round(float(q), 2) for q in np.quantile(v, [FALSE_FLAGS, 0.99])] for k, v in right.items()}
    norms["short"][0] = 0.0

    def caught(limits: dict) -> dict:
        tests = {"long vowel said short": ("long", 0), "っ left out": ("small tsu", 0), "っ left out before s": ("small tsu before s", 0), "short vowel said long": ("short", 1)}
        rows = {}
        for name, (kind, side) in tests.items():
            low, high = limits[kind]
            bad, good = np.array(wrong.get(name, [np.nan])), np.array(right[kind])
            rows[name] = {
                "caught": round(float(np.mean(bad > high if side else bad < low)), 3),
                "tested": len(bad),
                "correct ones flagged": round(float(np.mean((good < low) | (good > high))), 3),
            }
        return rows

    summary = {
        "clips": len(found),
        "limits": norms,
        "with these limits": caught(norms),
        "with the limits in timing.py": caught(timing.NORMS),
        "middle and spread": {k: [round(float(q), 2) for q in np.quantile(v, [0.05, 0.25, 0.5, 0.75, 0.95])] for k, v in (right | wrong).items()},
    }
    print(json.dumps(summary, indent=1, ensure_ascii=False))
    (out / "norms.json").write_text(json.dumps(norms))
    (out / "lengths-report.json").write_text(json.dumps(summary, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
