"""The standard Tokyo pattern for a sentence: phones, morae and accent phrases."""

import re
from dataclasses import dataclass, field

import pyopenjtalk

VOWELS = set("aiueoAIUEO")
MORAIC = VOWELS | {"N", "cl"}
PHONE = re.compile(r"-(.+?)\+")
ACCENT = re.compile(r"/F:(\d+)_(\d+)#")
MORA = re.compile(r"/A:-?\d+\+(\d+)\+")
PLACE = re.compile(r"@(\d+)_\d+\|")
GROUP = re.compile(r"/I:(\d+)-\d+@(\d+)\+")


@dataclass
class Mora:
    phones: list[str]
    first: int
    phrase: int

    @property
    def nucleus(self) -> str:
        return self.phones[-1]

    @property
    def last(self) -> int:
        return self.first + len(self.phones)


@dataclass
class Phrase:
    accent: int
    group: int
    morae: list[int] = field(default_factory=list)


@dataclass
class Sentence:
    phones: list[str]
    morae: list[Mora]
    phrases: list[Phrase]


def parse(labels: list[str]) -> Sentence:
    """Read full-context labels. Pauses stay in `phones` so an aligner can place them."""
    phones, morae, phrases = [], [], []
    current = None
    for label in labels:
        phone = PHONE.search(label).group(1)
        phones.append(phone)
        if phone in ("sil", "pau"):
            continue
        accent = ACCENT.search(label)
        place = PLACE.search(label, accent.end())
        group = GROUP.search(label)
        phrase = (group.group(2), place.group(1))
        if not phrases or phrase != current[0]:
            phrases.append(Phrase(int(accent.group(2)) % int(accent.group(1)), int(group.group(2))))
        key = (phrase, MORA.search(label).group(1))
        if key != current:
            phrases[-1].morae.append(len(morae))
            morae.append(Mora([], len(phones) - 1, len(phrases) - 1))
            current = key
        morae[-1].phones.append(phone)
    return Sentence(phones, morae, phrases)


def expected(sentence: str) -> Sentence:
    return parse(pyopenjtalk.extract_fullcontext(sentence))
