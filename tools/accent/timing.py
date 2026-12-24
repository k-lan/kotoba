"""Lengths that carry meaning in Japanese: long vowels, small っ and ん.

Every length is divided by the speaker's own short morae, so talking slowly is not a mistake.
The last mora of a phrase is left out because natives stretch it too, and so
is a short mora before っ.
A っ is measured from the vowel before it to the vowel after it, because the join between a silent っ
and k, t or p can't be heard. Before s it can, so there only the っ is measured.
"""

from dataclasses import dataclass

import numpy as np

from .align import Span
from .text import Sentence

NORMS = {"long": (1.35, 3.6), "small tsu": (0.85, 2.2), "small tsu before s": (0.27, 1.1), "n": (0.2, 1.5), "short": (0.0, 1.7)}


@dataclass
class Length:
    kind: str
    mora: int
    ratio: float
    low: float
    high: float

    @property
    def problem(self) -> str | None:
        return "too short" if self.ratio < self.low else "too long" if self.ratio > self.high else None


def lengths(sentence: Sentence, spans: list[Span], norms: dict = NORMS) -> list[Length]:
    def size(index: int) -> float:
        mora = sentence.morae[index]
        return spans[mora.last - 1].end - spans[mora.first].start

    def vowel(index: int) -> float:
        span = spans[sentence.morae[index].last - 1]
        return span.end - span.start

    edges, finals = set(), set()
    runs = []
    for phrase in sentence.phrases:
        last = phrase.morae[-1]
        finals.add(last)
        after = sentence.morae[last].last
        pause = sentence.phones[after] in ("pau", "sil") or spans[after].start - spans[after - 1].end > 0.15
        if pause:
            edges.update(phrase.morae[-2:])
        run = [phrase.morae[0]]
        for index in phrase.morae[1:]:
            here, before = sentence.morae[index], sentence.morae[index - 1]
            if len(here.phones) == 1 and here.nucleus == before.nucleus and here.nucleus in "aiueo":
                run.append(index)
            else:
                runs.append(run)
                run = [index]
        runs.append(run)

    plain = [r[0] for r in runs if len(r) == 1 and sentence.morae[r[0]].nucleus in "aiueo" and r[0] not in edges]
    if len(plain) < 3:
        return []
    beat, short = float(np.median([size(i) for i in plain])), float(np.median([vowel(i) for i in plain]))
    if min(beat, short) <= 0:
        return []
    found = []
    for run in runs:
        nucleus = sentence.morae[run[0]].nucleus
        before_tsu = run[-1] + 1 < len(sentence.morae) and sentence.morae[run[-1] + 1].nucleus == "cl"
        if any(i in edges for i in run):
            continue
        if len(run) == 2:
            found.append(("long", run[0], sum(vowel(i) for i in run) / short))
        elif len(run) == 1 and nucleus == "cl":
            place = sentence.morae[run[0]].first
            if place + 2 < len(spans) and spans[place + 1].phone in ("s", "sh"):
                found.append(("small tsu before s", run[0], size(run[0]) / beat))
            elif 0 < place and place + 2 < len(spans):
                found.append(("small tsu", run[0], (spans[place + 2].start - spans[place - 1].end) / beat))
        elif len(run) == 1 and nucleus == "N":
            found.append(("n", run[0], size(run[0]) / beat))
        elif len(run) == 1 and nucleus in "aiueo" and run[0] not in finals and not before_tsu:
            found.append(("short", run[0], size(run[0]) / beat))
    return [Length(kind, mora, ratio, *norms[kind]) for kind, mora, ratio in found]
